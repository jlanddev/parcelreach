import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { reserveSlot, releaseSlot, normalizePropertyKey } from '@/lib/booking';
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
};

const ALLOWED_ORIGINS = [
  'https://oakhillreserve.land', 'https://www.oakhillreserve.land',
  'https://gilbertranchtx.com', 'https://www.gilbertranchtx.com',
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
    const info = PROP[key] || PROP['oak-hill-reserve'];

    const sb = supabaseAdmin();

    // Load the lead (for contact + tracking used in CAPI and the texts).
    const { data: lead, error: lErr } = await sb.from('leads').select('id, full_name, name, phone, email, form_data').eq('id', leadId).maybeSingle();
    if (lErr || !lead) return NextResponse.json({ ok: false, error: 'lead not found' }, { status: 404, headers: cors });

    // Atomically reserve the slot (degrades to unlocked if the table isn't there).
    const res = await reserveSlot(sb, { propertyKey: key, startAt, leadId, createdBy: 'buyer-book' });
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
    const newFd = {
      ...fd,
      tour_at: startAt, tour_end_at: endAt, tour_label: when.label, tour_tz: 'America/Chicago',
      booking_id: bookingId,
      fb_events: [...(Array.isArray(fd.fb_events) ? fd.fb_events : []), ...fbSent],
    };
    await sb.from('leads').update({
      pipeline_status: 'TOUR_BOOKED', status: 'tour_booked',
      last_activity_at: new Date().toISOString(), form_data: newFd,
    }).eq('id', leadId);

    // Tour card link: a real booking id when the table exists, otherwise carry
    // the time on the URL so the card still shows the right date/time.
    const tourCardUrl = bookingId
      ? `${info.domain}/tour/${bookingId}`
      : `${info.domain}/tour.html?start=${encodeURIComponent(startAt)}&prop=${key}${schedEventId ? `&e=${encodeURIComponent(schedEventId)}` : ''}`;
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info.gate_query)}`;

    const first = (lead.full_name || lead.name || '').trim().split(/\s+/)[0] || 'there';

    // Welcome + confirmation texts via Project Blue (NOT the drip engine), under
    // the property name, never "Haven Ground". Logged on the lead timeline.
    const welcome = `Hi ${first}, it's ${info.agent} with ${info.name}. Looking forward to meeting you at your tour. If you have any questions before then, just reply here.`;
    const confirmation = `You're booked for ${when.day} at ${when.time} at ${info.name}. Your tour details and what to bring: ${tourCardUrl} . Navigate to the gate: ${mapsUrl} . Reply YES to confirm.`;

    let texts = { welcome: null, confirmation: null };
    if (body.send_texts !== false && lead.phone) {
      const origin = new URL(request.url).origin;
      const send = async (message) => {
        try {
          const r = await fetch(`${origin}/api/pb/send-sms`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ to: lead.phone, message, leadId }),
          });
          const j = await r.json().catch(() => ({}));
          return r.ok && (j.ok !== false);
        } catch { return false; }
      };
      texts.welcome = await send(welcome);
      texts.confirmation = await send(confirmation);
    }

    return NextResponse.json({
      ok: true, leadId, bookingId, locked: !!bookingId,
      start_at: startAt, tour_label: when.label, tour_card_url: tourCardUrl, maps_url: mapsUrl,
      texts, messages: { welcome, confirmation },
    }, { headers: cors });
  } catch (err) {
    console.error('[buyer-book]', err);
    return NextResponse.json({ ok: false, error: err.message || 'Booking failed' }, { status: 500, headers: cors });
  }
}
