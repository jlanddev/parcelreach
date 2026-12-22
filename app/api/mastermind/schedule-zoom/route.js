import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { bookMastermindZoom } from '@/lib/mastermindZoom';

export const dynamic = 'force-dynamic';

// POST /api/mastermind/schedule-zoom
// In-CRM "Schedule Zoom" for a mastermind lead. Creates a unique Zoom, drops the
// 'mastermind_zoom' task on TJ's calendar, stamps appointment_at/label on the
// lead (so it shows on the Mastermind + Appointment Set calendars), and arms the
// "reply YES to confirm" state.
//
// Body: { leadId, startISO (UTC), label?, tz?, test? }
// The confirmation text is gated by MASTERMIND_ZOOM_CRM_TEXTS (OFF by default)
// so this can be deployed and verified to a phone (test:true) before it ever
// texts a real applicant. Flip the env to 'on' once tested.
export async function POST(req) {
  try {
    const sb = supabaseAdmin();
    const body = await req.json().catch(() => ({}));
    const { leadId, startISO, label, tz, test } = body || {};
    if (!leadId || !startISO) return NextResponse.json({ error: 'leadId and startISO required' }, { status: 400 });

    const { data: lead } = await sb.from('leads').select('*').eq('id', leadId).maybeSingle();
    if (!lead) return NextResponse.json({ error: 'lead not found' }, { status: 404 });

    // Zoom scheduling is a mastermind-only action (don't let it touch sellers).
    const src = String(lead.source || '').toLowerCase();
    const isMastermind = src.includes('go-west') || src.includes('gowest') || !!lead.form_data?.investor;
    if (!isMastermind && !test) return NextResponse.json({ error: 'not a mastermind lead' }, { status: 400 });

    const zone = tz && String(tz).includes('/') ? tz : 'America/Chicago';
    const apptLabel = label || (new Date(startISO).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone }) + ' CT');

    // Stamp the appointment on the lead so both calendars show it, clear any
    // stale no-show, and set the stage to Zoom Booked.
    const fd = { ...(lead.form_data || {}), appointment_at: startISO, appointment_label: apptLabel, appointment_tz: zone, zoom_no_show: false };
    await sb.from('leads').update({ form_data: fd, status: 'ZOOM_BOOKED', pipeline_status: 'ZOOM_BOOKED', last_activity_at: new Date().toISOString() }).eq('id', leadId).then(() => {}, () => {});

    // Resolve the closer (TJ) so the Zoom task lands on his calendar.
    let closerId = null;
    try { const { data: tj } = await sb.from('users').select('id').eq('email', 'tj.pelzel@yahoo.com').maybeSingle(); closerId = tj?.id || null; } catch {}

    const name = lead.name || lead.full_name || 'Applicant';
    const sendText = test ? true : (process.env.MASTERMIND_ZOOM_CRM_TEXTS === 'on');
    const { joinUrl, task } = await bookMastermindZoom(sb, {
      lead: { ...lead, form_data: fd },
      apptAt: startISO, apptLabel, apptTz: zone, closerId, name,
      why: lead.form_data?.application?.why_you,
      capital: lead.form_data?.application?.capital,
      sendText,
    });

    return NextResponse.json({ ok: true, join_url: joinUrl, label: apptLabel, appointment_at: startISO, appointment_tz: zone, task, texted: !!sendText });
  } catch (e) {
    return NextResponse.json({ error: e?.message || 'failed' }, { status: 500 });
  }
}
