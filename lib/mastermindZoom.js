import { createZoomMeeting, registerZoomRegistrant } from '@/lib/zoom';
import { sendMessage } from '@/lib/projectBlue';

// Books a Go West Mastermind Zoom for a lead: creates a unique Zoom room, drops
// a 'mastermind_zoom' scheduled task on the closer's (TJ's) calendar, saves the
// Zoom link + "reply YES to confirm" state on the lead, and (optionally) sends
// the confirmation text. Shared by the public intake route and the in-CRM
// "Schedule Zoom" action so both paths behave identically (one source of truth).
//
// sb        = a Supabase client with write access (service role).
// sendText  = whether to send the confirmation text. Leave undefined to use the
//             intake default (MASTERMIND_ZOOM_TEXTS env); pass an explicit
//             boolean from the CRM path so its texting is gated separately.
// Returns { joinUrl, task } (task = the inserted scheduled_tasks row, or null).
// Best-effort: a failure never throws to the caller's critical path.
export async function bookMastermindZoom(sb, { lead, apptAt, apptLabel, apptTz, closerId, name, why, capital, sendText }) {
  if (!apptAt || !lead?.id) return { joinUrl: null, task: null };
  let joinUrl = null;
  let task = null;
  try {
    // 1) Create a UNIQUE Zoom room for this call (fails safe -> null, booking still logs).
    const tzMap = { ET: 'America/New_York', CT: 'America/Chicago', MT: 'America/Denver', PT: 'America/Los_Angeles' };
    // apptTz may be a full IANA zone ("America/Chicago") or an abbreviation ("CT").
    const tz = String(apptTz || '').includes('/') ? apptTz : (tzMap[String(apptTz || 'CT').toUpperCase()] || 'America/Chicago');
    // Zoom-invite-email mode is opt-in (needs the meeting:write:registrant scope).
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
    joinUrl = zoom?.join_url || null;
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
    const { data: taskRow } = await sb.from('scheduled_tasks').insert([{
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
    }]).select().single().then((r) => r, () => ({ data: null }));
    task = taskRow || null;

    // 2) Save the Zoom link on the lead + arm the "reply YES to confirm" state so
    // the inbound webhook knows to send the link when they reply.
    const nextFd = { ...(lead.form_data || {}) };
    if (joinUrl) { nextFd.zoom_join_url = joinUrl; nextFd.zoom_meeting_id = String(zoom.id || ''); }
    nextFd.zoom_pending_confirm = true;
    nextFd.appointment_tz_abbr = String(apptTz || '').includes('/') ? '' : String(apptTz || 'CT').toUpperCase();
    await sb.from('leads').update({ form_data: nextFd }).eq('id', lead.id).then(() => {}, () => {});

    // 3) Text 1 = "you're all set, reply YES to confirm" (NO link yet; the link
    // goes out on their YES, handled in the PB webhook). Gating: intake uses
    // MASTERMIND_ZOOM_TEXTS; the CRM path passes its own sendText so it can be
    // tested before it texts a real applicant.
    const gate = (sendText === undefined) ? (process.env.MASTERMIND_ZOOM_TEXTS === 'on') : !!sendText;
    const first = nmParts[0] || 'there';
    if (gate && lead.phone && !lead.sms_opt_out) {
      const whenTxt = apptLabel ? ` for ${apptLabel}` : '';
      const msg = `Hey ${first}, it's TJ. Please reply YES here to confirm your Go West Mastermind call${whenTxt} and I'll send you over the Zoom link and booking confirmation.`;
      try {
        await sendMessage({ to: lead.phone, message: msg });
        const ts = new Date().toISOString();
        await sb.from('activities').insert({ lead_id: lead.id, activity_type: 'TEXT', direction: 'OUTBOUND', outcome: 'SENT', message_content: msg, created_at: ts, read_at: ts }).then(() => {}, () => {});
      } catch (e) { console.error('[mastermindZoom] confirm text failed', e?.message); }
    }
  } catch (e) {
    console.error('[mastermindZoom] booking failed', e?.message || e);
  }
  return { joinUrl, task };
}
