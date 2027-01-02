// Booking engine: real server-side availability + an atomic double-book lock.
//
// Backs both the buyer tour calendar (Gilbert, Oak Hill) and the Go West
// investor call picker. Availability is computed from a per-property config
// (code defaults, overridable by a `booking_settings` row). The actual lock is
// the `bookings` table's no-overlap exclusion constraint, enforced by Postgres,
// so two people can never hold overlapping times no matter how they race.
//
// Degrades safe: if the `bookings` table does not exist yet (migration not run),
// listOpenSlots falls back to showing every valid slot and reserveSlot returns
// { ok:true, unlocked:true } instead of throwing, so the live forms keep working
// during rollout and simply aren't double-book-guarded until the table is there.

const CENTRAL = 'America/Chicago';

// Per-property defaults. A booking_settings row (jsonb `config`) overrides these.
export const DEFAULT_CONFIG = {
  'gilbert-ranch': {
    kind: 'tour', tz: CENTRAL,
    daysOfWeek: [6, 0],                               // Sat, Sun
    times: ['09:00', '11:00', '13:00', '15:00'],
    blockMin: 120,                                    // each tour blocks 2 hours
    window: { type: 'weekends', count: 2 },           // next 2 weekends
    minLeadHours: 24,                                 // at least 1 day out, no same-day
    blockedDates: [],                                 // ['2026-12-25', ...] (CT wall dates)
    incentive: null,                                  // e.g. { time:'09:00', label:'$1,000 off', amount:1000 }
  },
  'oak-hill-reserve': {
    kind: 'tour', tz: CENTRAL,
    daysOfWeek: [6, 0],
    times: ['09:00', '11:00', '13:00', '15:00'],
    blockMin: 120,
    window: { type: 'weekends', count: 2 },
    minLeadHours: 24,
    blockedDates: [],
    incentive: null,
  },
  'spokane-ranchettes': {
    kind: 'tour', tz: 'America/Los_Angeles',           // Spokane, WA is Pacific
    daysOfWeek: [6, 0],                                // Sat, Sun
    times: ['10:00', '12:00', '14:00'],                // 10a / 12p / 2p Pacific
    blockMin: 120,
    window: { type: 'weekends', count: 2 },
    minLeadHours: 24,
    blockedDates: [],
    incentive: null,
  },
  'go-west': {
    kind: 'call', tz: CENTRAL,
    daysOfWeek: [1, 2, 3, 4, 5],                      // Mon-Fri
    times: halfHours(9, 16),                          // 9:00 AM - 3:30 PM starts
    blockMin: 60,                                     // each call blocks 1 hour
    window: { type: 'businessDays', count: 5 },       // next 5 business days
    minLeadHours: 2,
    blockedDates: [],
    incentive: null,
  },
};

function halfHours(startH, endH) {
  const out = [];
  for (let h = startH; h < endH; h++) {
    out.push(`${String(h).padStart(2, '0')}:00`);
    out.push(`${String(h).padStart(2, '0')}:30`);
  }
  return out;
}

export function normalizePropertyKey(k) {
  const s = String(k || '').toLowerCase().trim();
  if (s === 'gilbert' || s === 'gilbert-ranch' || s === 'gilbert_ranch') return 'gilbert-ranch';
  if (s === 'oak-hill' || s === 'oak-hill-reserve' || s === 'oakhill' || s === 'oak_hill_reserve') return 'oak-hill-reserve';
  if (s === 'go-west' || s === 'gowest' || s === 'go-west-lands' || s === 'go_west') return 'go-west';
  if (s === 'spokane' || s === 'spokane-ranchettes' || s === 'spokane_ranchettes' || s === 'spokaneranchettes') return 'spokane-ranchettes';
  return s;
}

// --- time zone helpers (DST-correct, no dependencies) ------------------------

function wallParts(date, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
  });
  const p = {};
  for (const part of dtf.formatToParts(date)) p[part.type] = part.value;
  const dowMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    y: +p.year, m: +p.month, d: +p.day,
    hh: +p.hour, mm: +p.minute, ss: +p.second,
    dow: dowMap[p.weekday],
  };
}

// Offset (ms) of a zone at a given instant: zoneWallTime - UTC.
function tzOffsetMs(date, tz) {
  const p = wallParts(date, tz);
  const asUTC = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return asUTC - date.getTime();
}

// A wall-clock time in `tz` -> the exact UTC instant it refers to (DST-correct).
function zonedWallToUtc(y, m, d, hh, mm, tz) {
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0);
  const offset = tzOffsetMs(new Date(guess), tz);
  // Correct once; a second pass handles the rare DST-boundary minute.
  const first = new Date(guess - offset);
  const offset2 = tzOffsetMs(first, tz);
  return offset2 === offset ? first : new Date(guess - offset2);
}

function pad2(n) { return String(n).padStart(2, '0'); }

// "Sat, Dec 6 at 11:00 AM CT"
function slotLabel(date, tz) {
  const d = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' }).format(date);
  const t = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
  const abbr = tz === CENTRAL ? 'CT'
    : (new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(date).find((p) => p.type === 'timeZoneName')?.value || '');
  return `${d} at ${t}${abbr ? ' ' + abbr : ''}`;
}

// ISO-week key for a wall date; Saturday and Sunday of one weekend share it.
function isoWeekKey(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;              // Mon=1..Sun=7
  dt.setUTCDate(dt.getUTCDate() + 4 - day);     // nearest Thursday
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${pad2(week)}`;
}

// --- config ------------------------------------------------------------------

export async function getBookingConfig(sb, propertyKey) {
  const key = normalizePropertyKey(propertyKey);
  const base = DEFAULT_CONFIG[key];
  if (!base) return null;
  let override = null;
  try {
    const { data } = await sb.from('booking_settings').select('config').eq('property_key', key).maybeSingle();
    override = data?.config || null;
  } catch { /* table may not exist yet; defaults are fine */ }
  return override ? { ...base, ...override } : { ...base };
}

// --- availability ------------------------------------------------------------

// Build every candidate slot the config allows inside its window (before
// subtracting booked ones). Returns [{ start: Date, end: Date, time, label, incentive }].
function generateCandidates(config, now = new Date()) {
  const { tz, daysOfWeek, times, blockMin, window, minLeadHours, blockedDates, incentive } = config;
  const minInstant = now.getTime() + (minLeadHours || 0) * 3600000;
  const blocked = new Set(blockedDates || []);
  const base = wallParts(now, tz);
  // notBefore: a floor date (CT wall YYYY-MM-DD) with no availability before it.
  // It is a floor, not a cage: once it has passed it stops mattering, so the
  // calendar keeps rolling forward on its own (February opens automatically
  // after a January floor) instead of getting stranded empty.
  const notBefore = config.notBefore || null;
  let extraDays = 0;
  if (notBefore) {
    const [ny, nm, nd] = String(notBefore).split('-').map(Number);
    extraDays = Math.max(0, Math.round((Date.UTC(ny, nm - 1, nd, 12) - Date.UTC(base.y, base.m - 1, base.d, 12)) / 86400000));
  }
  const horizon = (window.type === 'weekends' ? window.count * 7 + 10 : window.count * 2 + 10) + extraDays;

  // Explicit available dates (CT wall YYYY-MM-DD) override the rolling window:
  // offer ONLY these days, e.g. to funnel every new tour to one specific weekend.
  let dayList;
  if (Array.isArray(config.onlyDates) && config.onlyDates.length) {
    dayList = config.onlyDates
      .filter((ymd) => !blocked.has(ymd))
      .map((ymd) => { const [y, m, d] = String(ymd).split('-').map(Number); return { y, m, d }; })
      .filter((p) => p.y && p.m && p.d);
  } else {
    const days = [];
    const weekKeys = new Set();
    for (let i = 0; i < horizon; i++) {
      // Probe noon of each successive wall day to read its date + weekday safely.
      const probe = new Date(Date.UTC(base.y, base.m - 1, base.d, 12, 0, 0) + i * 86400000);
      const p = wallParts(probe, tz);
      if (!daysOfWeek.includes(p.dow)) continue;
      const ymd = `${p.y}-${pad2(p.m)}-${pad2(p.d)}`;
      if (blocked.has(ymd)) continue;
      if (notBefore && ymd < notBefore) continue;
      if (window.type === 'weekends') {
        const wk = isoWeekKey(p.y, p.m, p.d);
        if (!weekKeys.has(wk)) {
          if (weekKeys.size >= window.count) break;
          weekKeys.add(wk);
        }
      } else {
        if (days.length >= window.count) break;
      }
      days.push(p);
    }
    // businessDays cap is by distinct days, not slots, so trim after the fact too.
    dayList = window.type === 'businessDays' ? days.slice(0, window.count) : days;
  }

  const out = [];
  for (const day of dayList) {
    for (const t of times) {
      const [hh, mm] = t.split(':').map(Number);
      const start = zonedWallToUtc(day.y, day.m, day.d, hh, mm, tz);
      if (start.getTime() < minInstant) continue;
      const end = new Date(start.getTime() + blockMin * 60000);
      const inc = incentive && incentive.time === t ? incentive : null;
      out.push({ start, end, time: t, label: slotLabel(start, tz), incentive: inc });
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

// True when an error means the bookings table simply isn't there yet. Raw
// Postgres uses 42P01; Supabase/PostgREST reports it as a schema-cache miss
// (PGRST205) with a "Could not find the table" message. Treat all as "no table
// yet" so the engine degrades to unlocked instead of 500-ing.
function isMissingTable(err) {
  const code = err?.code || '';
  const msg = String(err?.message || '');
  return code === '42P01' || code === 'PGRST205' || code === 'PGRST202'
    || /could not find the table|schema cache|relation .* does not exist|does not exist/i.test(msg);
}
function isConflict(err) {
  const code = err?.code || '';
  return code === '23P01' || code === '23505'; // exclusion / unique violation
}

// Open slots for a property: candidates minus anything already booked.
// Returns { ok, slots:[{ start_at, end_at, label, incentive }], kind, tz }.
export async function listOpenSlots(sb, propertyKey, now = new Date()) {
  const config = await getBookingConfig(sb, propertyKey);
  if (!config) return { ok: false, error: 'unknown property', slots: [] };
  const key = normalizePropertyKey(propertyKey);
  const candidates = generateCandidates(config, now);
  if (!candidates.length) return { ok: true, slots: [], kind: config.kind, tz: config.tz };

  let booked = [];
  try {
    const first = candidates[0].start.toISOString();
    const last = candidates[candidates.length - 1].end.toISOString();
    const { data, error } = await sb.from('bookings')
      .select('start_at, end_at')
      .eq('property_key', key)
      .eq('status', 'booked')
      .lt('start_at', last)
      .gt('end_at', first);
    if (error) throw error;
    booked = data || [];
  } catch {
    // Table missing or query failed: show all candidates (degraded, unguarded).
    booked = null;
  }

  const takenRanges = (booked || []).map((b) => [new Date(b.start_at).getTime(), new Date(b.end_at).getTime()]);
  const slots = candidates
    .filter((c) => !takenRanges.some(([s, e]) => overlaps(c.start.getTime(), c.end.getTime(), s, e)))
    .map((c) => ({ start_at: c.start.toISOString(), end_at: c.end.toISOString(), label: c.label, incentive: c.incentive }));

  return { ok: true, slots, kind: config.kind, tz: config.tz, degraded: booked === null };
}

// Atomically reserve a slot. The no-overlap exclusion constraint is the lock.
// Returns one of:
//   { ok:true, bookingId, startAt, endAt, label }      -> reserved
//   { ok:true, unlocked:true, startAt, endAt, label }   -> table missing; not guarded
//   { ok:false, taken:true }                            -> slot just taken (race)
//   { ok:false, invalid:true }                          -> not a real offered slot
export async function reserveSlot(sb, { propertyKey, startAt, leadId = null, createdBy = null, allowCustom = false, now = new Date() }) {
  const config = await getBookingConfig(sb, propertyKey);
  if (!config) return { ok: false, invalid: true };
  const key = normalizePropertyKey(propertyKey);
  const startMs = new Date(startAt).getTime();
  if (!Number.isFinite(startMs)) return { ok: false, invalid: true };

  // Normally the start must be a slot this config offers, so arbitrary times
  // can't be injected from the public form. A manual CRM booking (allowCustom)
  // may pick ANY time (e.g. a buyer who wants noon); still overlap-guarded by
  // the exclusion constraint.
  const candidates = generateCandidates(config, now);
  const match = candidates.find((c) => c.start.getTime() === startMs);
  let startIso, endIso, label;
  if (match) {
    startIso = match.start.toISOString(); endIso = match.end.toISOString(); label = label;
  } else if (allowCustom) {
    const start = new Date(startMs);
    startIso = start.toISOString();
    endIso = new Date(startMs + config.blockMin * 60000).toISOString();
    label = slotLabel(start, config.tz);
  } else {
    return { ok: false, invalid: true };
  }
  try {
    const { data, error } = await sb.from('bookings').insert([{
      property_key: key, kind: config.kind, lead_id: leadId,
      start_at: startIso, end_at: endIso, status: 'booked', created_by: createdBy,
    }]).select('id').single();
    if (error) {
      if (isMissingTable(error)) return { ok: true, unlocked: true, startAt: startIso, endAt: endIso, label: label };
      if (isConflict(error)) return { ok: false, taken: true };
      throw error;
    }
    return { ok: true, bookingId: data.id, startAt: startIso, endAt: endIso, label: label };
  } catch (err) {
    if (isMissingTable(err)) return { ok: true, unlocked: true, startAt: startIso, endAt: endIso, label: label };
    if (isConflict(err)) return { ok: false, taken: true };
    throw err;
  }
}

// Release a slot (cancel). Best-effort; never throws.
export async function releaseSlot(sb, bookingId) {
  if (!bookingId) return;
  try { await sb.from('bookings').update({ status: 'cancelled' }).eq('id', bookingId); } catch { /* ignore */ }
}
