import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { sendMessage } from '@/lib/projectBlue';

export const dynamic = 'force-dynamic';

// POST /api/mastermind/reschedule-zoom
// Moves an EXISTING mastermind Zoom to a new time and texts the applicant the
// new time + their Zoom link. Unlike /schedule-zoom (which creates a brand-new
// Zoom and arms the "reply YES to confirm" flow), a reschedule reuses the Zoom
// link they already have and just tells them it moved, so they are not asked to
// re-confirm. Texting is gated by MASTERMIND_ZOOM_TEXTS (the same live gate the
// public booking uses); test:true always sends so it can be verified to a phone.
//
// Body: { leadId, startISO (UTC), label?, tz?, test?, testPhone? }
export async function POST(req) {
  try {
    const sb = supabaseAdmin();
    const body = await req.json().catch(() => ({}));
    const { leadId, startISO, label, tz, test, testPhone } = body || {};
    if (!leadId || !startISO) return NextResponse.json({ error: 'leadId and startISO required' }, { status: 400 });

    const { data: lead } = await sb.from('leads').select('*').eq('id', leadId).maybeSingle();
    if (!lead) return NextResponse.json({ error: 'lead not found' }, { status: 404 });

    const zone = tz && String(tz).includes('/') ? tz : 'America/Chicago';
    const apptLabel = label || (new Date(startISO).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone }) + ' CT');
    const future = new Date(startISO).getTime() > Date.now();

    // Stamp the new time on the lead; clear any stale no-show; set it back to
    // Zoom Booked when it's a future time so the calendars read it as upcoming.
    const fd = { ...(lead.form_data || {}), appointment_at: startISO, appointment_label: apptLabel, appointment_tz: zone, zoom_no_show: false };
    const upd = { form_data: fd, last_activity_at: new Date().toISOString() };
    if (future) { upd.status = 'ZOOM_BOOKED'; upd.pipeline_status = 'ZOOM_BOOKED'; }
    if (!test) await sb.from('leads').update(upd).eq('id', leadId).then(() => {}, () => {});

    // Move the Zoom task on TJ's calendar to the new time (if one exists).
    if (!test) {
      try {
        const { data: task } = await sb.from('scheduled_tasks')
          .select('id').eq('lead_id', leadId).eq('task_type', 'mastermind_zoom').eq('status', 'pending')
          .order('created_at', { ascending: false }).limit(1).maybeSingle();
        if (task?.id) await sb.from('scheduled_tasks').update({ due_at: startISO, description: apptLabel, updated_at: new Date().toISOString() }).eq('id', task.id);
      } catch { /* best effort */ }
    }

    // Text the applicant the NEW time + their existing Zoom link.
    const joinUrl = lead.form_data?.zoom_join_url || null;
    const name = (lead.name || lead.full_name || '').trim();
    const first = name ? name.split(/\s+/)[0] : 'there';
    const linkLine = joinUrl ? ` Your Zoom link is the same: ${joinUrl}` : '';
    const msg = `Hi ${first}, your Go West Mastermind call has been moved to ${apptLabel}.${linkLine} Talk soon!`;
    const toPhone = test ? testPhone : lead.phone;
    const gate = test ? true : (process.env.MASTERMIND_ZOOM_TEXTS === 'on');

    let texted = false;
    if (gate && toPhone) {
      try {
        await sendMessage({ to: toPhone, message: msg });
        texted = true;
        if (!test) {
          const ts = new Date().toISOString();
          await sb.from('activities').insert({ lead_id: leadId, activity_type: 'TEXT', direction: 'OUTBOUND', outcome: 'SENT', message_content: msg, created_at: ts, read_at: ts }).then(() => {}, () => {});
          await sb.from('leads').update({ last_contact_at: ts, last_contact_dir: 'outbound', last_contact_channel: 'text', last_contact_preview: msg.slice(0, 200) }).eq('id', leadId).then(() => {}, () => {});
        }
      } catch (e) { console.error('[reschedule-zoom] text failed', e?.message); }
    }

    return NextResponse.json({ ok: true, label: apptLabel, appointment_at: startISO, join_url: joinUrl, texted, message: test ? msg : undefined });
  } catch (e) {
    return NextResponse.json({ error: e?.message || 'failed' }, { status: 500 });
  }
}
