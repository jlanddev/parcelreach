import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { reserveSlot, releaseSlot, normalizePropertyKey } from '@/lib/booking';
import { getTourSequence, stepsForTrigger, fillTourTokens, buildTourLink, tourCtx } from '@/lib/tourSequence';
import crypto from 'crypto';

// POST /api/buyer-book
// The booking step of the tour funnel. The lead already exists (created at the
// contact step by /api/buyer-lead, which fired Lead). This reserves the chosen
// tour slot atomically, stamps the appointment onto the lead (Dispo "Tour
// Booked" with the date + time), fires Schedule (CAPI, shared event_id with the
// browser), and sends the welcome + confirmation texts through Project Blue.
//
// Body: { leadId, property, start_at, schedule_event_id, event_source_url,
//   first_name?, tracking?, test_event_code?, send_texts? (default true) }

const PROPERTIES_PIXEL = '1828560981600056';

// Per-property funnel info (domain, guide, gate). Welcome/confirmation copy will
// move to the per-property editor (Campaigns + Dispo Center) in the campaigns
// phase; hardcoded here so the funnel + phone test work end to end now.
const PROP = {
  'oak-hill-reserve': {
    name: 'Oak Hill Reserve', domain: 'https://oakhillreserve.land',
    agent: 'Boo', gate_query: 'Brown College Ln, Washington County, TX',
  },
  'gilbert-ranch': {
    name: 'Gilbert Ranch', domain: 'https://gilbertranchtx.com',
    agent: 'the team', gate_query: 'Gilbert Ranch, Houston County, TX',
  },
  'spokane-ranchettes': {
    name: 'Spokane Ranchettes', domain: 'https://spokaneranchettes.com',
    agent: 'Mindy Jo', gate_query: 'S Harrison Rd, Cheney, WA 99008',  // exact meeting point TBD from Mindy
  },
};

const ALLOWED_ORIGINS = [
  'https://oakhillreserve.land', 'https://www.oakhillreserve.land',
  'https://gilbertranchtx.com', 'https://www.gilbertranchtx.com',
  'https://spokaneranchettes.com', 'https://www.spokaneranchettes.com',
  'https://delicate-bunny-782bc9.netlify.app',
  'https://harmonlandcompany.com', 'https://www.harmonlandcompany.com',
  'https://storied-daifuku-d264c3.netlify.app',
];
function corsHeaders(origin) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : '*';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}
export async function OPTIONS(request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request.headers.get('origin')) });
}

function fmt(startAt, kind) {
  const d = new Date(startAt);
  const opts = { timeZone: 'America/Chicago' };
  const day = new Intl.DateTimeFormat('en-US', { ...opts, weekday: 'long', month: 'short', day: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { ...opts, hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
  return { day, time, label: `${day} at ${time} CT` };
}

// Short, unambiguous code for the /t/<code> tour link (no 0/1/o/l/i).
function shortCode(n = 4) {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}

async function sendScheduleCapi({ email, phone, fbc, fbp, ip, ua, scheduleEventId, sourceUrl, propertyName, propertyId, testEventCode }) {
  const token = process.env.HAVEN_PROPERTIES_CAPI_TOKEN;
  if (!token || !scheduleEventId) return [];
  const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
  const em = (email || '').trim().toLowerCase();
  let digits = (phone || '').replace(/\D/g, '');
  if (digits.length === 10) digits = '1' + digits;
  const user_data = {};
  if (em && em !== 'n/a') user_data.em = [sha(em)];
  if (digits) user_data.ph = [sha(digits)];
  if (fbc) user_data.fbc = fbc;
  if (fbp) user_data.fbp = fbp;
  if (ip) user_data.client_ip_address = ip;
  if (ua) user_data.client_user_agent = ua;
  const event = {
    event_name: 'Schedule', event_time: Math.floor(Date.now() / 1000), event_id: scheduleEventId,
    action_source: 'website', event_source_url: sourceUrl || 'https://oakhillreserve.land',
    user_data, custom_data: { content_name: propertyName || 'Oak Hill Reserve', ...(propertyId ? { property_id: propertyId } : {}) },
  };
  const payload = { data: [event] };
  if (testEventCode) payload.test_event_code = testEventCode;
  try {
    await fetch(`https://graph.facebook.com/v21.0/${PROPERTIES_PIXEL}/events?access_token=${token}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    return [{ name: 'Schedule', at: new Date().toISOString(), event_id: scheduleEventId }];
  } catch { return []; }
}

export async function POST(request) {
  const cors = corsHeaders(request.headers.get('origin'));
  try {
    const body = await request.json();
    const leadId = body.leadId;
    const key = normalizePropertyKey(body.property || 'oak-hill-reserve');
    const startAt = body.start_at;
    if (!leadId || !startAt) return NextResponse.json({ ok: false, error: 'leadId and start_at required' }, { status: 400, headers: cors });
    // Reject nonsense dates (e.g. a mistyped 5-digit year) before any Intl call.
    const tms = new Date(startAt).getTime();
    if (!Number.isFinite(tms) || tms < Date.now() - 86400000 || tms > Date.now() + 730 * 86400000) {
      return NextResponse.json({ ok: false, error: 'That is not a valid tour time.' }, { status: 400, headers: cors });
    }
    const info = PROP[key] || PROP['oak-hill-reserve'];

    const sb = supabaseAdmin();

    // Load the lead (for contact + tracking used in CAPI and the texts).
    const { data: lead, error: lErr } = await sb.from('leads').select('id, full_name, name, phone, email, form_data').eq('id', leadId).maybeSingle();
    if (lErr || !lead) return NextResponse.json({ ok: false, error: 'lead not found' }, { status: 404, headers: cors });

    // Atomically reserve the slot (degrades to unlocked if the table isn't there).
    const res = await reserveSlot(sb, { propertyKey: key, startAt, leadId, createdBy: 'buyer-book', allowCustom: body.allow_custom === true });
    if (!res.ok && res.taken) {
      return NextResponse.json({ ok: false, taken: true, error: 'That time was just taken, please pick another.' }, { status: 409, headers: cors });
    }
    if (!res.ok && res.invalid) {
      return NextResponse.json({ ok: false, error: 'That is not an available time.' }, { status: 400, headers: cors });
    }
    const bookingId = res.bookingId || null;
    const when = fmt(startAt);
    const endAt = res.endAt || new Date(new Date(startAt).getTime() + 2 * 3600000).toISOString();

    // Schedule CAPI (shared event_id with the browser pixel + the thank-you backup).
    const fd = lead.form_data || {};
    const tr = fd.tracking || {};
    const schedEventId = body.schedule_event_id || null;
    const fbSent = await sendScheduleCapi({
      email: lead.email, phone: lead.phone,
      fbc: body.tracking?.fbc || tr.fbc, fbp: body.tracking?.fbp || tr.fbp,
      ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || tr.ip || null,
      ua: request.headers.get('user-agent') || null,
      scheduleEventId: schedEventId, sourceUrl: body.event_source_url || info.domain,
      propertyName: info.name, propertyId: key, testEventCode: body.test_event_code || null,
    });

    // Stamp the appointment onto the lead: Dispo "Tour Booked" with date + time.
    // tour_code backs the short /t/<code> link; tour_pending_info arms the reply
    // trigger that sends the package link on their first reply.
    const isReschedule = !!(fd.tour_at && fd.tour_at !== startAt);
    const code = (fd.tour_code && fd.tour_pending_info !== false) ? fd.tour_code : shortCode();
    const newFd = {
      ...fd,
      tour_at: startAt, tour_end_at: endAt, tour_label: when.label, tour_tz: 'America/Chicago',
      booking_id: bookingId,
      // On a reschedule, keep their package-reply state as-is (they already have
      // the link; don't re-ask for YES). A brand-new booking arms it.
      tour_code: code, tour_pending_info: isReschedule ? (fd.tour_pending_info !== false) : true,
      fb_events: [...(Array.isArray(fd.fb_events) ? fd.fb_events : []), ...fbSent],
    };
    await sb.from('leads').update({
      pipeline_status: 'TOUR_BOOKED', status: 'tour_booked',
      last_activity_at: new Date().toISOString(), form_data: newFd,
    }).eq('id', leadId);

    // On a reschedule, release the PREVIOUS booking so the old time slot frees up
    // (otherwise every reschedule leaves the old slot held). Also sweep any other
    // still-booked rows for this lead except the new one.
    if (isReschedule) {
      if (fd.booking_id && fd.booking_id !== bookingId) await releaseSlot(sb, fd.booking_id);
      try {
        const q = sb.from('bookings').update({ status: 'cancelled' }).eq('lead_id', leadId).eq('status', 'booked');
        if (bookingId) await q.neq('id', bookingId); else await q;
      } catch { /* no table/row */ }
    }

    // Tour card link: a real booking id when the table exists, otherwise carry
    // the time on the URL so the card still shows the right date/time.
    const tourCardUrl = bookingId
      ? `${info.domain}/tour/${bookingId}`
      : `${info.domain}/tour.html?start=${encodeURIComponent(startAt)}&prop=${key}${schedEventId ? `&e=${encodeURIComponent(schedEventId)}` : ''}`;
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info.gate_query)}`;

    const shortLink = buildTourLink(key, code);

    // Messages all come from the editable per-property sequence (tour_sequences),
    // NOT hardcoded. buyer-book sends the buyer "right after booking" steps AND an
    // internal guide notification. If the lead already had a different tour time,
    // this is a RESCHEDULE, so the guide gets the "reschedule or cancel" text.
    const seq = await getTourSequence(sb, key);
    const baseCtx = tourCtx(seq, { lead, startAt, code, change: isReschedule ? 'rescheduled' : '' });
    // Reschedule -> the short "moved to" message (not the full intro again); a
    // new booking -> the confirmation. Built-in fallback if no step is defined.
    const buyerSteps = stepsForTrigger(seq, isReschedule ? 'on_reschedule' : 'on_booking');
    const rendered = (isReschedule && !buyerSteps.length)
      ? [fillTourTokens('Hi {first_name}, your {property} tour is now set for {tour_date} at {tour_time}. See you then!', baseCtx)]
      : buyerSteps.map((s) => fillTourTokens(s.text, baseCtx));
    const guideSteps = stepsForTrigger(seq, isReschedule ? 'guide_change' : 'guide_booking');
    const guideRendered = guideSteps.map((s) => fillTourTokens(s.text, baseCtx));

    let texts = { sent: 0, total: rendered.length, guide: false };
    {
      const origin = new URL(request.url).origin;
      // withLead=false => a pure send (no lead logging/cadence/opt-out side
      // effects). The guide notification is internal, so it is NOT logged on the
      // buyer lead and never touches the buyer's reply-exit or drips.
      const send = async (to, message, withLead) => {
        if (!to) return false;
        try {
          const r = await fetch(`${origin}/api/pb/send-sms`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(withLead ? { to, message, leadId } : { to, message }),
          });
          const j = await r.json().catch(() => ({}));
          return r.ok && (j.ok !== false);
        } catch { return false; }
      };
      // Buyer texts: controlled by send_texts (a manual CRM booking can skip them).
      if (body.send_texts !== false && lead.phone) for (const message of rendered) { if (await send(lead.phone, message, true)) texts.sent++; }
      // Guide notification: independent, so a manual booking still pings the
      // property's guide even when the buyer isn't texted.
      if (body.notify_guide !== false && seq.guide_phone) for (const message of guideRendered) { if (await send(seq.guide_phone, message, false)) texts.guide = true; }
    }

    return NextResponse.json({
      ok: true, leadId, bookingId, locked: !!bookingId,
      start_at: startAt, tour_label: when.label,
      tour_code: code, short_link: shortLink, tour_card_url: tourCardUrl,
      texts, messages: { on_booking: rendered, guide: guideRendered },
    }, { headers: cors });
  } catch (err) {
    console.error('[buyer-book]', err);
    return NextResponse.json({ ok: false, error: err.message || 'Booking failed' }, { status: 500, headers: cors });
  }
}
