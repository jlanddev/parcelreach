'use client';
import { useState, useEffect } from 'react';

const TZ = 'America/Chicago';
function centralParts(date) { const o = {}; new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(date).forEach((x) => { o[x.type] = x.value; }); return o; }
function centralWallToUTC(y, mo, d, h, mi) { const guess = Date.UTC(y, mo - 1, d, h, mi); const cp = centralParts(new Date(guess)); const shown = Date.UTC(+cp.year, +cp.month - 1, +cp.day, +cp.hour, +cp.minute); return new Date(guess + (guess - shown)); }
function fmtCentral(iso) { const d = new Date(iso); return { day: new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' }).format(d), time: new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(d) }; }
// Central YYYY-MM-DD + HH:MM for the date/time inputs (to prefill a reschedule).
function centralInputs(iso) { const p = centralParts(new Date(iso)); return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; }

// Manual tour booking from the CRM. Pick a day + time (both shown), or enter a
// custom time (e.g. noon), then Confirm. Books through the same engine (locks
// the slot, marks Tour Booked, texts the guide); custom times are allowed from
// here and still overlap-protected.
export default function TourBooker({ lead, onClose, onBooked }) {
  const [byDay, setByDay] = useState([]);
  const [selDay, setSelDay] = useState(0);
  const [selSlot, setSelSlot] = useState(null); // { iso, timeLabel, dayLabel, custom? }
  const [customMode, setCustomMode] = useState(false);
  const [customDate, setCustomDate] = useState('');
  const [customTime, setCustomTime] = useState('');
  const [loading, setLoading] = useState(true);
  const [textBuyer, setTextBuyer] = useState(true);
  const [booking, setBooking] = useState(false);
  const [status, setStatus] = useState('');

  const propSlug = (lead?.form_data?.property?.slug) || 'oak-hill-reserve';
  const propName = (lead?.form_data?.property?.title) || propSlug;
  const existing = lead?.form_data?.tour_at;

  const loadSlots = () => {
    setLoading(true); setSelSlot(null);
    fetch('/api/book/slots?property=' + encodeURIComponent(propSlug)).then((r) => r.json()).then((j) => {
      const s = (j.ok && j.slots) ? j.slots : [];
      const m = {}; const order = [];
      s.forEach((x) => {
        const d = new Date(x.start_at);
        const p = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' }).formatToParts(d).reduce((a, y) => { a[y.type] = y.value; return a; }, {});
        const k = p.month + ' ' + p.day;
        if (!m[k]) { m[k] = { dw: p.weekday, dn: p.day, dm: p.month, label: p.weekday + ', ' + p.month + ' ' + p.day, slots: [] }; order.push(k); }
        m[k].slots.push({ iso: x.start_at, label: new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(d) });
      });
      setByDay(order.map((k) => m[k])); setSelDay(0); setLoading(false);
    }).catch(() => setLoading(false));
  };
  useEffect(() => {
    if (!lead) return;
    loadSlots();
    // Reschedule: open pre-filled on the current tour so you just nudge the time.
    if (existing) {
      const ci = centralInputs(existing);
      setCustomMode(true); setCustomDate(ci.date); setCustomTime(ci.time);
      const f = fmtCentral(existing);
      setSelSlot({ iso: new Date(existing).toISOString(), timeLabel: f.time, dayLabel: f.day, custom: true });
    }
  }, [lead?.id]); // eslint-disable-line

  const todayStr = new Date().toLocaleDateString('en-CA');
  const maxD = new Date(); maxD.setFullYear(maxD.getFullYear() + 1);
  const maxStr = maxD.toLocaleDateString('en-CA');

  const applyCustom = (dateStr, timeStr) => {
    setStatus('');
    if (!dateStr || !timeStr) { setSelSlot(null); return; }
    const [y, mo, d] = dateStr.split('-').map(Number);
    const [h, mi] = timeStr.split(':').map(Number);
    const yr = new Date().getFullYear();
    // Guard a mistyped year (e.g. a 5-digit "20207") or a past date.
    if (!(y >= yr && y <= yr + 1) || !mo || !d) { setSelSlot(null); setStatus('Enter a date within the next year.'); return; }
    const dt = centralWallToUTC(y, mo, d, h, mi);
    if (isNaN(dt.getTime()) || dt.getTime() < Date.now()) { setSelSlot(null); setStatus('Pick a future date and time.'); return; }
    const f = fmtCentral(dt.toISOString());
    setSelSlot({ iso: dt.toISOString(), timeLabel: f.time, dayLabel: f.day, custom: true });
  };

  const confirm = async () => {
    if (!selSlot) return;
    setBooking(true); setStatus('Booking…');
    try {
      const r = await fetch('/api/buyer-book', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId: lead.id, property: propSlug, start_at: selSlot.iso, send_texts: textBuyer, notify_guide: true, allow_custom: !!selSlot.custom }),
      });
      const j = await r.json();
      if (j.taken) { setStatus('That time was just taken. Pick another.'); setBooking(false); loadSlots(); return; }
      if (!j.ok) { setStatus('Failed: ' + (j.error || '')); setBooking(false); return; }
      setStatus('Booked for ' + (j.tour_label || selSlot.dayLabel + ' at ' + selSlot.timeLabel));
      setTimeout(() => { onBooked && onBooked(); }, 700);
    } catch { setStatus('Failed'); setBooking(false); }
  };

  if (!lead) return null;
  const day = byDay[selDay];
  return (
    <div className="fixed inset-0 z-[100] bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-md max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-lg font-bold text-white">{existing ? 'Reschedule tour' : 'Book a tour'}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>
        <p className="text-sm text-slate-400 mb-1">{lead.full_name || lead.name || 'Buyer'} · {propName}</p>
        {existing && <p className="text-xs text-slate-500 mb-4">Currently: <span className="text-slate-300">{lead.form_data?.tour_label || fmtCentral(existing).day + ' at ' + fmtCentral(existing).time}</span> — change the time (or date) below.</p>}
        {!existing && <div className="mb-3" />}

        {loading ? (
          <div className="text-slate-400 py-6 text-center">Loading times…</div>
        ) : (
          <>
            {!customMode && byDay.length > 0 && (
              <>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Pick a day</div>
                <div className="grid grid-cols-4 gap-2 mb-4">
                  {byDay.map((d, i) => (
                    <button key={i} onClick={() => { setSelDay(i); setSelSlot(null); }}
                      className={`rounded-lg border p-2 flex flex-col items-center ${selDay === i ? 'border-blue-400 bg-blue-500/20' : 'border-slate-700 bg-slate-800 hover:border-slate-500'}`}>
                      <span className="text-[11px] uppercase text-slate-400">{d.dw}</span>
                      <span className="text-lg font-bold text-white leading-none">{d.dn}</span>
                      <span className="text-[11px] text-slate-400">{d.dm}</span>
                    </button>
                  ))}
                </div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Pick a time</div>
                <div className="grid grid-cols-2 gap-2 mb-3">
                  {day && day.slots.map((s, j) => {
                    const sel = selSlot && !selSlot.custom && selSlot.iso === s.iso;
                    return (
                      <button key={j} onClick={() => setSelSlot({ iso: s.iso, timeLabel: s.label, dayLabel: day.label })}
                        className={`rounded-lg border font-semibold py-3 ${sel ? 'border-blue-400 bg-blue-500/20 text-white' : 'border-slate-700 bg-slate-800 hover:border-blue-400 text-white'}`}>{s.label}</button>
                    );
                  })}
                </div>
              </>
            )}

            <button type="button" onClick={() => { setCustomMode((v) => !v); setSelSlot(null); if (!customDate) setCustomDate(todayStr); }} className="text-xs text-blue-300 hover:text-blue-200 mb-3">
              {customMode ? '← Back to the preset times' : 'Need a different time? Enter a custom time'}
            </button>
            {customMode && (
              <div className="flex items-center gap-2 mb-4 flex-wrap">
                <input type="date" min={todayStr} max={maxStr} value={customDate} onChange={(e) => { setCustomDate(e.target.value); applyCustom(e.target.value, customTime); }} className="bg-slate-900 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white" />
                <input type="time" value={customTime} onChange={(e) => { setCustomTime(e.target.value); applyCustom(customDate, e.target.value); }} className="bg-slate-900 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white" />
                <span className="text-xs text-slate-500">Central</span>
              </div>
            )}

            <label className="flex items-center gap-2 text-sm text-slate-300 mb-1.5 cursor-pointer select-none">
              <input type="checkbox" checked={textBuyer} onChange={(e) => setTextBuyer(e.target.checked)} />
              Also text the buyer the confirmation
            </label>
            <p className="text-xs text-slate-500 mb-4">The {propName} guide gets the booking text automatically.</p>

            <button onClick={confirm} disabled={!selSlot || booking}
              className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3">
              {booking ? 'Booking…' : selSlot ? `Confirm: ${selSlot.dayLabel} at ${selSlot.timeLabel}` : 'Pick a day and time'}
            </button>
          </>
        )}
        {status && <p className="text-sm font-semibold text-emerald-400 mt-3 text-center">{status}</p>}
      </div>
    </div>
  );
}
