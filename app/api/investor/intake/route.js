import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { reserveSlot, releaseSlot } from '@/lib/booking';
import { createZoomMeeting, registerZoomRegistrant } from '@/lib/zoom';
import { sendMessage } from '@/lib/projectBlue';
import crypto from 'crypto';

const GOWEST_BOOKING_KEY = 'go-west';

const GOWEST_PIXEL = '2057317551651711';

// Conversions API: send Lead (and Schedule) server-side to the Go West
// Mastermind pixel, sharing the browser's event_id so Facebook de-duplicates.
// Email + phone are hashed; hashed and raw contact details are never logged.
// Uses the Go West token only (GOWEST_META_TOKEN). Best-effort, never blocks.
async function sendGoWestCapi(opts) {
  const token = process.env.GOWEST_META_TOKEN;
  if (!token) return []; // not configured; skip silently
  const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
  const email = (opts.email || '').trim().toLowerCase();
  let digits = (opts.phone || '').replace(/\D/g, '');
  if (digits.length === 10) digits = '1' + digits; // US country code for matching
  const user_data = {};
  if (email && email !== 'n/a') user_data.em = [sha(email)];
  if (digits) user_data.ph = [sha(digits)];
  if (opts.fbc) user_data.fbc = opts.fbc;
  if (opts.fbp) user_data.fbp = opts.fbp;
  if (opts.ip) user_data.client_ip_address = opts.ip;
  if (opts.ua) user_data.client_user_agent = opts.ua;
  const now = Math.floor(Date.now() / 1000);
  const base = {
    action_source: 'website',
    event_source_url: opts.sourceUrl || 'https://gowestcapital.land',
    user_data,
    custom_data: { content_name: 'Go West Land Private Network' },
  };
  const nowIso = new Date().toISOString();
  const events = [], sent = [];
  if (opts.leadEventId) { events.push({ ...base, event_name: 'Lead', event_time: now, event_id: opts.leadEventId }); sent.push({ name: 'Lead', at: nowIso, event_id: opts.leadEventId }); }
  if (opts.scheduled && opts.scheduleEventId) { events.push({ ...base, event_name: 'Schedule', event_time: now, event_id: opts.scheduleEventId }); sent.push({ name: 'Schedule', at: nowIso, event_id: opts.scheduleEventId }); }
  if (!events.length) return [];
  const payload = { data: events };
  if (opts.testEventCode) payload.test_event_code = opts.testEventCode;
  try {
    await fetch(`https://graph.facebook.com/v21.0/${GOWEST_PIXEL}/events?access_token=${token}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    return sent; // record what was sent for the lead card's "Sent to Facebook" list
  } catch { return []; /* best-effort; a failed CAPI send must never break the application */ }
}

// Drop the booked Zoom onto the closer's (TJ's) calendar as a scheduled task.
// Its own task_type 'mastermind_zoom' keeps it on his My Calendar while staying
// off the seller Appt Set month calendar (which filters task_type === 'meeting').
// Best-effort: a failure here never breaks the application submit.
async function bookMastermindZoom(sb, { lead, apptAt, apptLabel, apptTz, closerId, name, why, capital }) {
  if (!apptAt || !lead?.id) return;
  try {
    // 1) Create a UNIQUE Zoom room for this call (fails safe -> null, booking still logs).
    const tzMap = { ET: 'America/New_York', CT: 'America/Chicago', MT: 'America/Denver', PT: 'America/Los_Angeles' };
    // apptTz may be a full IANA zone ("America/Chicago") or an abbreviation ("CT").
    const tz = String(apptTz || '').includes('/') ? apptTz : (tzMap[String(apptTz || 'CT').toUpperCase()] || 'America/Chicago');
    // Zoom-invite-email mode is opt-in (needs the meeting:write:registrant scope).
    // Off by default -> no registration required, so the base join_url is a clean
    // one-click link we text. On -> register the attendee so Zoom emails the invite.
    const useReg = process.env.MASTERMIND_ZOOM_EMAIL === 'on';
    const zoom = await createZoomMeeting({
      topic: `Go West Mastermind Call - ${name || 'Applicant'}`,
      startTimeISO: apptAt,
      durationMin: 60,
      timezone: tz,
      agenda: capital ? `Capital: ${capital}` : '',
      registration: useReg,
    });

    const nmParts = String(name || '').trim().split(/\s+/);
    let joinUrl = zoom?.join_url || null;
    if (useReg && zoom?.id && lead.email) {
      const reg = await registerZoomRegistrant({
        meetingId: zoom.id, email: lead.email,
        firstName: nmParts[0] || 'Guest', lastName: nmParts.slice(1).join(' '),
      });
      if (reg?.join_url) joinUrl = reg.join_url;   // registrant link skips the reg page
    }

    const descParts = [];
    if (apptLabel) descParts.push(apptLabel);
    if (capital) descParts.push(`Capital: ${capital}`);
    if (joinUrl) descParts.push(`Zoom: ${joinUrl}`);
    if (why) descParts.push(String(why).slice(0, 180));
    await sb.from('scheduled_tasks').insert([{
      lead_id: lead.id,
      assigned_to: closerId,
      created_by: null,
      task_type: 'mastermind_zoom',
      title: `Mastermind Zoom: ${name || 'Applicant'}`,
      description: descParts.join(' · ') || 'Go West mastermind Zoom call',
      due_at: apptAt,
      status: 'pending',
      priority: 'normal',
      source: 'mastermind',
    }]);

    // 2) Save the Zoom link on the lead + arm the "reply YES to confirm" state so
    // the inbound webhook knows to send the link when they reply.
    const nextFd = { ...(lead.form_data || {}) };
    if (joinUrl) { nextFd.zoom_join_url = joinUrl; nextFd.zoom_meeting_id = String(zoom.id || ''); }
    nextFd.zoom_pending_confirm = true;
    nextFd.appointment_tz_abbr = String(apptTz || '').includes('/') ? '' : String(apptTz || 'CT').toUpperCase();
    await sb.from('leads').update({ form_data: nextFd }).eq('id', lead.id).then(() => {}, () => {});

    // 3) Text 1 = "you're all set, reply YES to confirm" (NO link yet; the link
    // goes out on their YES, handled in the PB webhook). Gated by
    // MASTERMIND_ZOOM_TEXTS=on so nothing auto-sends until Jordan has tested it.
    const first = nmParts[0] || 'there';
    if (process.env.MASTERMIND_ZOOM_TEXTS === 'on' && lead.phone && !lead.sms_opt_out) {
      const whenTxt = apptLabel ? ` for ${apptLabel}` : '';
      const msg = `Hey ${first}, it's TJ. Please reply YES here to confirm your Go West Mastermind call${whenTxt} and I'll send you over the Zoom link and booking confirmation.`;
      try {
        await sendMessage({ to: lead.phone, message: msg });
        const ts = new Date().toISOString();
        await sb.from('activities').insert({ lead_id: lead.id, activity_type: 'TEXT', direction: 'OUTBOUND', outcome: 'SENT', message_content: msg, created_at: ts, read_at: ts }).then(() => {}, () => {});
      } catch (e) { console.error('[investor intake] mastermind confirm text failed', e?.message); }
    }
  } catch (e) {
    console.error('[investor intake] mastermind zoom task failed', e?.message || e);
  }
}

// POST /api/investor/intake
// Public intake for Go West Lands investor applications (the gowestcapital.land
// landing page posts here cross-origin). Creates a lead with source
// 'go-west-lands' so it shows in the CRM Mastermind tab, and books the chosen
// Zoom as a scheduled task on TJ's (the closer's) calendar.
//
// Body: { name, phone, email, has_50k ('Yes'|'No'), message, appointment_at
//   (ISO, UTC), appointment_label (friendly Central string), appointment_tz,
//   source ('Go West Lands Investor VSL') }

const ALLOWED_ORIGINS = [
  'https://gowestcapital.land',
  'https://www.gowestcapital.land',
  'https://go-west-capital.netlify.app',
  'https://go-west-lands.netlify.app',
];

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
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

// Attach a just-created lead to the slot that was reserved before it existed.
async function linkBookingLead(sb, bookingId, leadId) {
  if (!bookingId || !leadId) return;
  try { await sb.from('bookings').update({ lead_id: leadId }).eq('id', bookingId); } catch { /* best-effort */ }
}

export async function POST(request) {
  const cors = corsHeaders(request.headers.get('origin'));
  try {
    const body = await request.json();
    const name = (body.name || '').trim();
    const email = (body.email || '').trim();
    const phone = (body.phone || '').trim();
    if (!name || (!email && !phone)) {
      return NextResponse.json({ ok: false, error: 'Name and a contact method are required' }, { status: 400, headers: cors });
    }

    // The Go West form posts these field names. Earlier this route read
    // body.message / body.has_50k, which the form never sends, so every written
    // answer was silently dropped. Read the real fields now.
    const application = {
      work_role: (body.work_role || '').trim(),            // What do you do for work?
      land_status: (body.land_status || '').trim(),        // Where are you with land development?
      capital: (body.capital || '').trim(),                // Capital set aside / access to
      goals: (body.goals || '').trim(),                    // What they want from membership
      why_you: (body.why_you || body.message || '').trim(),// Why we should consider them
    };
    const why = application.why_you;
    const has50k = (/^y/i.test(body.has_50k || '')
      || /\b(50|75|100|150|200|250|500)\s*k\b|\$?\s*(50|75|100|150|200|250|500),?000|\bmillion\b|\b1m\b|or more|500k\+/i.test(application.capital))
      ? 'Yes' : 'No';
    const apptAt = body.appointment_at || null;          // ISO UTC instant
    const apptLabel = body.appointment_label || null;    // friendly Central label
    const apptTz = body.appointment_tz || 'America/Chicago';
    const sourceLabel = body.source || 'Go West Lands Investor VSL';

    // Meta ad attribution for Go West (UTMs + fbclid/_fbc/_fbp). Stored on the
    // lead so each application carries its ad source into the CRM. This is Go
    // West's own pixel data; it is never sent to Haven's Google uploader or
    // Haven's pixel (investor leads use source 'go-west-lands', which both
    // exclude).
    const tracking = {
      utm_source: body.utm_source || null,
      utm_medium: body.utm_medium || null,
      utm_campaign: body.utm_campaign || null,
      utm_content: body.utm_content || null,   // ad name ({{ad.name}})
      utm_term: body.utm_term || null,         // ad set name ({{adset.name}})
      ad_id: body.ad_id || null,               // numeric Meta ad id ({{ad.id}})
      fbclid: body.fbclid || null,
      fbc: body._fbc || body.fbc || null,
      fbp: body._fbp || body.fbp || null,
      landing_url: body.landing_url || body.event_source_url || null,
      referrer: body.referrer || null,
      first_touch_at: body.first_touch_at || null,
      headline_variant: body.headline_variant || null, // which landing headline (A/B test ?h=)
    };

    const sb = supabaseAdmin();

    // Mastermind Zoom calls belong to TJ, the closer, NOT Jordan. Find his user
    // by email (the stable handle); fall back to any acquisition manager so a
    // booked Zoom always lands on someone's calendar.
    let closerId = null;
    try {
      const { data: tj } = await sb.from('users').select('id').eq('email', 'tj.pelzel@yahoo.com').maybeSingle();
      closerId = tj?.id || null;
      if (!closerId) {
        const { data: am } = await sb.from('users').select('id').eq('role', 'acquisition_manager').limit(1).maybeSingle();
        closerId = am?.id || null;
      }
    } catch { /* non-fatal */ }

    // If they scheduled a time, the lead goes straight to the Appt Set stage.
    const scheduled = !!apptAt;

    // DOUBLE-BOOK GUARD: before anything else, atomically reserve the chosen
    // slot. If someone grabbed it a moment ago, stop here and tell the form to
    // have them pick another time. No lead is created and no CAPI fires, so a
    // resubmit with a new slot is clean. Degrades safe: if the bookings table
    // isn't there yet, reserveSlot returns { unlocked:true } and we proceed.
    let bookingId = null;
    if (scheduled) {
      const res = await reserveSlot(sb, {
        propertyKey: GOWEST_BOOKING_KEY,
        startAt: apptAt,
        createdBy: 'investor-intake',
      });
      if (!res.ok && res.taken) {
        return NextResponse.json(
          { ok: false, taken: true, error: 'That time was just taken, please pick another.' },
          { status: 409, headers: cors },
        );
      }
      if (res.ok && res.bookingId) bookingId = res.bookingId; // null when unlocked/degraded
    }

    // Args for the Conversions API send (same event_id as the browser pixel).
    const capiArgs = {
      email, phone,
      fbc: tracking.fbc, fbp: tracking.fbp,
      ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
      ua: request.headers.get('user-agent') || null,
      sourceUrl: body.event_source_url || request.headers.get('referer') || 'https://gowestcapital.land',
      scheduled,
      leadEventId: body.lead_event_id || null,
      scheduleEventId: body.schedule_event_id || null,
      testEventCode: body.test_event_code || null,
    };
    // Fire CAPI once up front and record what was sent, for the card's "Sent to Facebook".
    const fbSent = await sendGoWestCapi(capiArgs);

    const { data: lead, error } = await sb.from('leads').insert([{
      name,
      full_name: name,
      email: email || 'N/A',
      phone: phone || 'N/A',
      address: 'Investor inquiry (no property)',
      city: 'N/A',
      source: 'go-west-lands',
      // Investor-only stages, never the seller stage APPT_SET_FOR_JORDAN, and not
      // owned by Jordan. Keeps mastermind applicants out of the seller pipeline
      // and off Jordan's calendar.
      status: 'new',
      pipeline_status: scheduled ? 'INVESTOR_CALL_BOOKED' : 'INVESTOR_APPLIED',
      current_owner_id: null,
      last_activity_at: new Date().toISOString(),
      form_data: {
        origin: 'go_west_lands',
        investor: true,
        application,
        has_50k: has50k,
        why,
        appointment_at: apptAt,
        appointment_label: apptLabel,
        appointment_tz: apptTz,
        booking_id: bookingId,
        source_label: sourceLabel,
        tracking,
        fb_events: fbSent,
      },
    }]).select().single();

    if (error) {
      // Some databases may not have pipeline_status; retry without it.
      const { data: lead2, error: err2 } = await sb.from('leads').insert([{
        name, full_name: name, email: email || 'N/A', phone: phone || 'N/A',
        address: 'Investor inquiry (no property)', city: 'N/A',
        source: 'go-west-lands', status: 'new',
        form_data: {
          origin: 'go_west_lands', investor: true, application, has_50k: has50k, why,
          appointment_at: apptAt, appointment_label: apptLabel, appointment_tz: apptTz, booking_id: bookingId, source_label: sourceLabel, tracking, fb_events: fbSent,
        },
      }]).select().single();
      if (err2) {
        await releaseSlot(sb, bookingId); // don't hold a slot for a lead that failed to save
        return NextResponse.json({ ok: false, error: err2.message }, { status: 500, headers: cors });
      }
      await linkBookingLead(sb, bookingId, lead2.id);
      await bookMastermindZoom(sb, { lead: lead2, apptAt, apptLabel, apptTz, closerId, name, why, capital: application.capital });
      return NextResponse.json({ ok: true, leadId: lead2.id, scheduled }, { headers: cors });
    }

    // Tie the reserved slot to the lead it belongs to (it was reserved before the
    // lead existed). The booked Zoom also drops a task on TJ's calendar (its own
    // task_type 'mastermind_zoom', so it shows on his My Calendar but never on the
    // seller Appt Set month calendar or count).
    await linkBookingLead(sb, bookingId, lead.id);
    await bookMastermindZoom(sb, { lead, apptAt, apptLabel, apptTz, closerId, name, why, capital: application.capital });

    return NextResponse.json({ ok: true, leadId: lead.id, scheduled }, { headers: cors });
  } catch (err) {
    console.error('[investor intake]', err);
    return NextResponse.json({ ok: false, error: err.message || 'Intake failed' }, { status: 500, headers: cors });
  }
}
