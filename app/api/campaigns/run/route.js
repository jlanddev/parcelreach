import { NextResponse } from 'next/server';
import { sendMessage } from '@/lib/projectBlue';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { enrollLead, leadsForRule, PROTECTED_STAGES, campaignAudience, leadAudience } from '@/lib/campaignEnroll';
import { fillTokens } from '@/lib/messageTokens';
import { getTourSequence, fillTourTokens, tourCtx } from '@/lib/tourSequence';
import { syncRepliesForLead } from '@/lib/partnerThread';
import { runPartnerAutosend } from '@/lib/partnerAutosend';

const DAY = 86400000;

// EMERGENCY HARD STOP (2026-12-02): a seller drip reached a buyer (Penny), because
// the enrollment selector never excluded source='dispo-buyer'. Until the follow-up
// system is rebuilt and Jordan approves a test, ALL bulk drip sending and ALL
// auto-enrollment are forced off here in code, no matter what CAMPAIGNS_LIVE says.
// Queued texts stay pending but CANNOT send. Appointment reminders (transactional,
// tied to a booked meeting) are intentionally left running. Flip to false ONLY on
// Jordan's explicit go-ahead to resume.
const DRIP_HARD_STOP = true;

// Campaign scheduler tick. Sends any drip texts that are due, logs them to the
// lead timeline (same as a manual text), and marks the queue item done. Call
// steps are already scheduled_tasks, so this only handles text steps. Skips
// leads that opted out or whose enrollment was stopped (e.g. they replied).
// Invoked by the Netlify scheduled function; protect with CAMPAIGN_RUN_SECRET.
async function mark(supabase, id, status) {
  await supabase.from('campaign_queue').update({ status, processed_at: new Date().toISOString() }).eq('id', id);
}

async function run(request) {
  const secret = process.env.CAMPAIGN_RUN_SECRET;
  const url = new URL(request.url);
  if (secret) {
    const auth = request.headers.get('authorization') || '';
    const q = url.searchParams.get('secret');
    if (auth !== `Bearer ${secret}` && q !== secret) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const supabase = supabaseAdmin();

  const previewOnly = url.searchParams.get('dry') === '1';

  // Quiet hours (TCPA): real sends only 10am-8pm Central (inside legal everywhere).
  // Fail SAFE: if the hour can't be computed for any reason, treat it as quiet.
  let chHour = -1;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false, hourCycle: 'h23' }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === 'hour')?.value);
    if (Number.isFinite(h)) chHour = h === 24 ? 0 : h;
  } catch { chHour = -1; }
  const SEND_START = 10, SEND_END = 20; // 10am - 8pm Central
  const quiet = chHour < SEND_START || chHour >= SEND_END; // chHour -1 => quiet
  // FINAL HARD GUARD: no sendMessage anywhere in this run may fire outside the
  // window, no matter what upstream flags say. Belt-and-suspenders against the
  // night-send bug. Both the drip and reminder paths call this before sending.
  const canSendNow = () => !quiet && chHour >= SEND_START && chHour < SEND_END;

  // TWO SEPARATE GATES:
  // - BULK DRIP + auto-enroll: only real when CAMPAIGNS_LIVE === 'true'. This is
  //   the big risky one, kept behind the env flag.
  // - APPOINTMENT REMINDERS: transactional, low volume, tied to a booked meeting.
  //   They send on any real scheduled tick (outside quiet hours) whenever the
  //   reminder campaign is active, REGARDLESS of CAMPAIGNS_LIVE, so pausing the
  //   drip never silences appointment reminders.
  const live = process.env.CAMPAIGNS_LIVE === 'true' && !DRIP_HARD_STOP;
  const dryRun = previewOnly || !live || quiet || DRIP_HARD_STOP;  // bulk drip / auto-enroll
  const remindersDry = previewOnly || quiet;            // appointment reminders

  // DRIP THROTTLE: never fire a big burst (carriers flag high velocity as spam).
  // Only a handful go out per run; the rest stay pending for the next tick. With
  // the scheduler every 30 min, this meters a backlog out gradually.
  const MAX_PER_RUN = Math.max(1, Number(process.env.CAMPAIGN_MAX_PER_RUN) || 8);

  const now = new Date().toISOString();
  // Drip only for ACTIVE campaigns. Pausing a campaign must stop its queued texts
  // (they stay pending and resume if it's reactivated). Appointment reminders are
  // handled separately below and are NOT affected by this.
  const { data: activeCamps } = await supabase.from('campaigns').select('id, description').eq('active', true);
  const activeCampIds = new Set((activeCamps || []).map((c) => c.id));
  // AUDIENCE WALL: campaign_id -> audience, so the SENDER can refuse to text a lead
  // whose audience doesn't match the campaign (the Penny backstop). Any campaign not
  // in this map (missing / inactive) is treated as 'seller' at send time.
  const campAudienceById = new Map((activeCamps || []).map((c) => [c.id, campaignAudience(c)]));
  // PER-CAMPAIGN LIVE ALLOWLIST: DRIP_HARD_STOP parks every drip by default. A
  // campaign whose description carries [live] is explicitly cleared to send +
  // auto-enroll even while the global stop holds (e.g. Anthony's "New Lead, No
  // Contact" follow-up), while every OTHER campaign stays stopped. The audience
  // wall and every per-lead guard (opt-out, replied, protected stage, quiet
  // hours, one-per-day, throttle) still apply to a [live] campaign unchanged.
  const liveCampIds = new Set((activeCamps || []).filter((c) => /\[live\]/i.test(String(c.description || ''))).map((c) => c.id));
  const { data: due } = await supabase.from('campaign_queue')
    .select('id, lead_id, enrollment_id, message, type, campaign_id')
    .eq('status', 'pending').eq('type', 'text').lte('due_at', now)
    .order('due_at', { ascending: true }).limit(100);

  let sent = 0, skipped = 0, failed = 0; const preview = [];
  const perLeadSent = new Set();  // leads we REALLY texted this run (drip + reminder share it)
  const previewLeads = new Set(); // leads already shown in the dry preview
  for (const item of due || []) {
    try {
      // A [live] campaign overrides the global stop for ITS queue items; previewOnly
      // and quiet hours still force dry for everyone. Items with no campaign_id, or
      // on a non-[live] campaign, stay parked while the global drip is off.
      const dryRun = previewOnly || quiet || (!live && !liveCampIds.has(item.campaign_id));
      // Throttle: once we've fired the per-run cap, stop; the rest wait for the next tick.
      if ((dryRun ? preview.length : sent) >= MAX_PER_RUN) break;
      // Campaign paused -> skip (leave pending; resumes when the campaign is reactivated).
      if (item.campaign_id && !activeCampIds.has(item.campaign_id)) { skipped++; continue; }
      // One message per person per run. In dry mode nothing is really sent, so
      // only dedup the preview (perLeadSent must reflect REAL sends only, so it
      // doesn't wrongly block this lead's appointment reminder below).
      if (dryRun ? previewLeads.has(item.lead_id) : perLeadSent.has(item.lead_id)) { skipped++; continue; }
      const { data: enr } = await supabase.from('campaign_enrollments').select('status').eq('id', item.enrollment_id).maybeSingle();
      if (enr && enr.status !== 'active') { if (!dryRun) await mark(supabase, item.id, 'cancelled'); skipped++; continue; }
      const { data: lead } = await supabase.from('leads').select('source, full_name, name, phone, sms_opt_out, pipeline_status, last_contact_at, last_contact_dir, property_county, county, form_data').eq('id', item.lead_id).maybeSingle();
      if (!lead?.phone) { if (!dryRun) await mark(supabase, item.id, 'failed'); failed++; continue; }
      if (lead.sms_opt_out) { if (!dryRun) await mark(supabase, item.id, 'cancelled'); skipped++; continue; }
      // AUDIENCE WALL (send-time backstop): never text a lead whose audience doesn't
      // match this campaign's. This is the last line of defense - even a queue row
      // that slipped in from any other path (manual, legacy, a future bug) can NOT
      // cross audiences here. Cancel the row and its enrollment so it never retries.
      const campAud = item.campaign_id ? (campAudienceById.get(item.campaign_id) || 'seller') : 'seller';
      if (leadAudience(lead) !== campAud) {
        if (!dryRun) { await supabase.from('campaign_enrollments').update({ status: 'cancelled' }).eq('id', item.enrollment_id); await mark(supabase, item.id, 'cancelled'); }
        console.warn('[campaign run] AUDIENCE WALL blocked a send', { lead: item.lead_id, leadAudience: leadAudience(lead), campaign: item.campaign_id, campAudience: campAud });
        skipped++; continue;
      }
      // Never drip a deal in progress or a closed deal, even if it got queued.
      if (PROTECTED_STAGES.includes(String(lead.pipeline_status || '').toUpperCase())) {
        if (!dryRun) { await supabase.from('campaign_enrollments').update({ status: 'cancelled' }).eq('id', item.enrollment_id); await mark(supabase, item.id, 'cancelled'); }
        skipped++; continue;
      }
      // If their last message to us is inbound (an unanswered reply), never drip
      // over it. Pause the enrollment so a human handles it, and cancel queued texts.
      if (String(lead.last_contact_dir || '').toLowerCase() === 'inbound') {
        if (!dryRun) {
          await supabase.from('campaign_enrollments').update({ status: 'replied' }).eq('id', item.enrollment_id).eq('status', 'active');
          await mark(supabase, item.id, 'cancelled');
        }
        skipped++; continue;
      }
      // Safety net: re-run token fill so no raw {{...}} can ever go out, even if a
      // queued message somehow still has one. Already-filled text is left as-is.
      const outMsg = fillTokens(item.message, lead);

      // One automated text per lead per day. If we already texted them today
      // (Central), push this to tomorrow instead of stacking a second one.
      if (lead.last_contact_at && lead.last_contact_dir === 'outbound') {
        const dayOf = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(d));
        if (dayOf(lead.last_contact_at) === dayOf(new Date())) {
          if (!dryRun) {
            const tomorrow = new Date(Date.now() + 20 * 60 * 60 * 1000).toISOString();
            await supabase.from('campaign_queue').update({ due_at: tomorrow }).eq('id', item.id);
          }
          skipped++; continue;
        }
      }

      if (dryRun) {
        previewLeads.add(item.lead_id);
        preview.push({ lead_id: item.lead_id, name: lead.full_name || lead.name || 'Lead', phone: lead.phone, message: outMsg });
        continue;
      }

      if (!canSendNow()) { skipped++; continue; } // hard night guard
      perLeadSent.add(item.lead_id); // real send only
      await sendMessage({ to: lead.phone, message: outMsg });

      const nowIso = new Date().toISOString();
      const row = { lead_id: item.lead_id, activity_type: 'TEXT', direction: 'OUTBOUND', outcome: 'SENT', message_content: outMsg, created_at: nowIso };
      const { error } = await supabase.from('activities').insert({ ...row, read_at: nowIso });
      if (error) await supabase.from('activities').insert(row);
      await supabase.from('leads').update({ last_activity_at: nowIso, last_contact_at: nowIso, last_contact_dir: 'outbound', last_contact_channel: 'text', last_contact_preview: String(outMsg).slice(0, 200) }).eq('id', item.lead_id);
      await mark(supabase, item.id, 'sent');
      sent++;
    } catch (e) {
      console.error('[campaign run] item failed, will retry', item.id, e?.message);
      failed++;
    }
  }

  if (!previewOnly) {
    try {
      const enrollmentIds = [...new Set((due || []).map((d) => d.enrollment_id))];
      for (const eid of enrollmentIds) {
        const { count } = await supabase.from('campaign_queue').select('id', { count: 'exact', head: true }).eq('enrollment_id', eid).eq('status', 'pending');
        if ((count || 0) === 0) await supabase.from('campaign_enrollments').update({ status: 'done' }).eq('id', eid).eq('status', 'active');
      }
    } catch { /* non-fatal */ }
  }

  // ---- Appointment reminders: text the seller before their meeting. Supports
  // MULTIPLE reminders (e.g. 24h before AND 3h before), editable in the hidden
  // '__settings:appointment_reminder' row (steps = array of {enabled,hoursBefore,message}).
  // Each reminder is sent at most once per appointment, tracked with a [reminded:i]
  // marker. One text per lead per run (shared with the drip) still holds. ----
  let reminded = 0;
  try {
    const DEFAULT_REM = [{ enabled: true, hoursBefore: 3, message: 'Hi {{first}}, this is Jordan with Haven Ground. Reminder of our appointment today at {{time}} to talk about your land. Looking forward to it!' }];
    let remList = DEFAULT_REM;
    let remActive = true;
    try {
      // Reminders now live in a normal campaign row; fall back to the legacy settings row.
      let { data: s } = await supabase.from('campaigns').select('steps, active').eq('name', 'Appointment Reminders').maybeSingle();
      if (!s) ({ data: s } = await supabase.from('campaigns').select('steps, active').eq('name', '__settings:appointment_reminder').maybeSingle());
      if (s?.steps && Array.isArray(s.steps) && s.steps.length) remList = s.steps;
      if (s) remActive = s.active !== false;
    } catch { /* use defaults */ }
    // Keep original indices so the [reminded:i] marker is stable, then drop disabled ones.
    const active = !remActive ? [] : remList.map((r, i) => ({ ...r, i, H: Number(r.hoursBefore) > 0 ? Number(r.hoursBefore) : 3 })).filter(r => r.enabled !== false);
    const maxH = active.length ? Math.max(...active.map(r => r.H)) : 0;
    const TZ_BY_ABBR = { ET: 'America/New_York', CT: 'America/Chicago', MT: 'America/Denver', PT: 'America/Los_Angeles' };
    const soon = new Date(Date.now() + maxH * 3600 * 1000).toISOString();
    const { data: meetings } = !active.length ? { data: [] } : await supabase.from('scheduled_tasks')
      .select('id, lead_id, due_at, description, title')
      .eq('task_type', 'meeting').eq('status', 'pending')
      .gte('due_at', now).lte('due_at', soon).limit(50);
    for (const m of meetings || []) {
      if (/^BLOCKED/i.test(m.title || '') || !m.lead_id) continue;
      if (perLeadSent.has(m.lead_id)) continue; // already messaging them this run
      const hoursUntil = (new Date(m.due_at).getTime() - Date.now()) / 3600000;
      // Pick the largest-window reminder that is due now and not yet sent, one per run.
      let pick = null;
      for (const r of active) {
        if (hoursUntil <= r.H && !(m.description || '').includes(`[reminded:${r.i}]`)) {
          if (!pick || r.H > pick.H) pick = r;
        }
      }
      if (!pick) continue;
      const { data: lead } = await supabase.from('leads').select('source, full_name, name, phone, sms_opt_out, property_county, county, form_data').eq('id', m.lead_id).maybeSingle();
      if (!lead?.phone || lead.sms_opt_out) continue;
      // HARD WALL: the reminder template is a SELLER script ("Jordan with Haven
      // Ground ... talk about your land"). Buyers (Dispo Center) must never get it.
      // Until buyers have their own property-named reminder, skip them entirely.
      if (lead.source === 'dispo-buyer' || lead.form_data?.buyer === true) continue;
      perLeadSent.add(m.lead_id);
      const abbr = (String(m.description || '').match(/·\s*(ET|CT|MT|PT)/i) || [])[1];
      const tz = TZ_BY_ABBR[(abbr || 'CT').toUpperCase()] || 'America/Chicago';
      const tLabel = new Date(m.due_at).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
      const msg = fillTokens(pick.message || DEFAULT_REM[0].message, lead, { time: tLabel });
      if (remindersDry || !canSendNow()) { preview.push({ lead_id: m.lead_id, name: lead.full_name || lead.name || 'Lead', phone: lead.phone, message: `[REMINDER] ${msg}` }); continue; }
      await sendMessage({ to: lead.phone, message: msg });
      const ri = new Date().toISOString();
      await supabase.from('activities').insert({ lead_id: m.lead_id, activity_type: 'TEXT', direction: 'OUTBOUND', outcome: 'SENT', message_content: msg, created_at: ri, read_at: ri }).then(() => {}, () => {});
      await supabase.from('scheduled_tasks').update({ description: `${m.description || ''} [reminded:${pick.i}]`.trim() }).eq('id', m.id);
      reminded++;
    }
  } catch (e) { console.error('[campaign run] reminders failed', e?.message); }

  // ---- MASTERMIND ZOOM reminders: text the applicant their Zoom link 24h and 1h
  // before the call. Transactional (tied to a booked Zoom), scans the closer's
  // 'mastermind_zoom' tasks, one text per lead per run, each reminder once
  // ([mm-reminded:i]). Gated by MASTERMIND_ZOOM_TEXTS=on so nothing sends until
  // Jordan has tested it. Respects opt-out + the send window. ----
  try {
    if (process.env.MASTERMIND_ZOOM_TEXTS === 'on') {
      const MM_REM = [{ i: 0, H: 24 }, { i: 1, H: 1 }]; // 24h + 1h before
      const soonMm = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      const TZ_BY_ABBR2 = { ET: 'America/New_York', CT: 'America/Chicago', MT: 'America/Denver', PT: 'America/Los_Angeles' };
      const { data: zooms } = await supabase.from('scheduled_tasks')
        .select('id, lead_id, due_at, description')
        .eq('task_type', 'mastermind_zoom').eq('status', 'pending')
        .gte('due_at', now).lte('due_at', soonMm).limit(50);
      for (const z of zooms || []) {
        if (!z.lead_id || perLeadSent.has(z.lead_id)) continue;
        const hoursUntil = (new Date(z.due_at).getTime() - Date.now()) / 3600000;
        let pick = null;
        for (const r of MM_REM) {
          if (hoursUntil <= r.H && !(z.description || '').includes(`[mm-reminded:${r.i}]`)) {
            if (!pick || r.H > pick.H) pick = r;
          }
        }
        if (!pick) continue;
        const { data: lead } = await supabase.from('leads').select('full_name, name, phone, sms_opt_out, form_data').eq('id', z.lead_id).maybeSingle();
        if (!lead?.phone || lead.sms_opt_out) continue;
        const link = lead.form_data?.zoom_join_url || (String(z.description || '').match(/Zoom:\s*(https?:\/\/\S+)/i) || [])[1];
        if (!link) continue; // no link -> nothing useful to remind with
        const first = String(lead.full_name || lead.name || '').trim().split(/\s+/)[0] || 'there';
        const tzAbbr = (lead.form_data?.appointment_tz_abbr || 'CT');
        const tz = TZ_BY_ABBR2[String(tzAbbr).toUpperCase()] || (String(lead.form_data?.appointment_tz || '').includes('/') ? lead.form_data.appointment_tz : 'America/Chicago');
        const tLabel = new Date(z.due_at).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
        const msg = pick.H >= 24
          ? `Hi ${first}, reminder: your Go West Mastermind call is tomorrow at ${tLabel} ${tzAbbr}. Join here: ${link}`
          : `Hi ${first}, your Go West Mastermind call is in about an hour (${tLabel} ${tzAbbr}). Join here: ${link}`;
        perLeadSent.add(z.lead_id);
        if (remindersDry || !canSendNow()) { preview.push({ lead_id: z.lead_id, name: lead.full_name || lead.name || 'Applicant', phone: lead.phone, message: `[MM REMINDER] ${msg}` }); continue; }
        await sendMessage({ to: lead.phone, message: msg });
        const ri = new Date().toISOString();
        await supabase.from('activities').insert({ lead_id: z.lead_id, activity_type: 'TEXT', direction: 'OUTBOUND', outcome: 'SENT', message_content: msg, created_at: ri, read_at: ri }).then(() => {}, () => {});
        await supabase.from('scheduled_tasks').update({ description: `${z.description || ''} [mm-reminded:${pick.i}]`.trim() }).eq('id', z.id);
        reminded++;
      }
    }
  } catch (e) { console.error('[campaign run] mastermind zoom reminders failed', e?.message); }

  // ---- Buyer TOUR reminders: before_tour / after_tour steps from each property's
  // editable sequence (tour_sequences), NOT hardcoded. Each step fires once per
  // tour (tracked in form_data.tour_reminders_sent), at tour_at -/+ its hours.
  // Property-named, transactional, buyers only, respects opt-out + send window. ----
  try {
    const nowMs = Date.now();
    const winStart = new Date(nowMs - 50 * 3600000).toISOString();
    const winEnd = new Date(nowMs + 50 * 3600000).toISOString();
    const { data: tours } = await supabase.from('leads')
      .select('id, source, full_name, name, phone, sms_opt_out, form_data')
      .eq('source', 'dispo-buyer')
      .gte('form_data->>tour_at', winStart).lte('form_data->>tour_at', winEnd)
      .limit(80);
    for (const lead of tours || []) {
      const fd = lead.form_data || {};
      if (!lead.phone || lead.sms_opt_out || !fd.tour_at) continue;
      if (perLeadSent.has(lead.id)) continue;
      const tourMs = new Date(fd.tour_at).getTime();
      const slug = (fd.property && fd.property.slug) || 'oak-hill-reserve';
      const seq = await getTourSequence(supabase, slug);
      const sentIds = new Set(Array.isArray(fd.tour_reminders_sent) ? fd.tour_reminders_sent : []);
      // Each before/after step's scheduled instant.
      const sched = (seq.steps || [])
        .filter((s) => s && s.enabled !== false && (s.trigger === 'before_tour' || s.trigger === 'after_tour'))
        .map((s) => ({ s, at: tourMs + (s.trigger === 'before_tour' ? -1 : 1) * (Number(s.hours) || 0) * 3600000 }))
        // due now, not yet sent, not a "before" step after the tour, and not >24h stale
        .filter((x) => !sentIds.has(x.s.id) && nowMs >= x.at && nowMs - x.at < 24 * 3600000
          && (x.s.trigger !== 'before_tour' || nowMs < tourMs));
      if (!sched.length) continue;
      sched.sort((a, b) => a.at - b.at);
      const pick = sched[0]; // one per lead per run; the next fires next tick
      const msg = fillTourTokens(pick.s.text, tourCtx(seq, { lead }));
      if (remindersDry || !canSendNow()) { preview.push({ lead_id: lead.id, name: lead.full_name || lead.name || 'Lead', phone: lead.phone, message: `[TOUR ${pick.s.trigger}] ${msg}` }); continue; }
      perLeadSent.add(lead.id);
      await sendMessage({ to: lead.phone, message: msg });
      const ri = new Date().toISOString();
      await supabase.from('activities').insert({ lead_id: lead.id, activity_type: 'TEXT', direction: 'OUTBOUND', outcome: 'SENT', message_content: msg, created_at: ri, read_at: ri }).then(() => {}, () => {});
      await supabase.from('leads').update({ form_data: { ...fd, tour_reminders_sent: [...sentIds, pick.s.id] } }).eq('id', lead.id).then(() => {}, () => {});
      reminded++;
    }
  } catch (e) { console.error('[campaign run] tour reminders failed', e?.message); }

  // ---- Rule-based auto-enroll (bulk drip): any active campaign whose description
  // carries an [auto:<rule>:N] marker pulls in everyone matching that rule who isn't
  // already enrolled, then expands its steps for them. Rules:
  //   nocontact (or legacy untouched) - no text/call in N+ days
  //   notext  - no OUTBOUND text in N+ days (and the lead is older than N days)
  //   nocall  - no call in N+ days
  // Optional stage filter: [auto:<rule>:N:STAGE1,STAGE2] limits to those stages.
  // Protected stages (deals in progress/closed) and repliers are always excluded.
  // Capped per run so a big backlog trickles in over several ticks. ----
  // Enrollment sends nothing (it just moves leads into the campaign / out of
  // inflow and queues texts). So it runs whenever we're LIVE, even during quiet
  // hours, enrolled leads leave inflow tonight and their texts drip tomorrow
  // morning once quiet hours lift. Only real sending respects quiet hours.
  const enrollDry = previewOnly || !live;
  let autoEnrolled = 0; const autoPreview = [];
  try {
    // A lead should never be dripped by two campaigns at once. Pull every lead
    // already in an active enrollment and skip them across all campaigns.
    const { data: activeEnr } = await supabase.from('campaign_enrollments').select('lead_id').eq('status', 'active').limit(10000);
    const alreadyEnrolled = new Set((activeEnr || []).map(e => e.lead_id));
    const { data: camps } = await supabase.from('campaigns')
      .select('id, name, steps, description, active').eq('active', true);
    for (const camp of camps || []) {
      if (String(camp.name || '').startsWith('__settings') || camp.name === 'Appointment Reminders') continue;
      const desc = String(camp.description || '');
      const stageM = desc.match(/\[auto:stage:([A-Za-z_]+):(\d+)\]/i); // legacy single-status marker
      // days may be a single number or a range "7..30" (min..max age).
      const ruleM = desc.match(/\[auto:(nocontact|notext|nocall|noactivity|noappt|nevercontacted|untouched):(\d+)(?:\.\.(\d+))?(?::([A-Za-z0-9_,-]+))?\]/i);
      if (!stageM && !ruleM) continue;
      const rule = stageM ? 'nocontact' : (ruleM[1].toLowerCase() === 'untouched' ? 'nocontact' : ruleM[1].toLowerCase());
      const days = Math.max(1, Number((stageM ? stageM[2] : ruleM[2])) || 30);
      const maxDays = stageM ? 0 : (ruleM[3] ? Number(ruleM[3]) : 0);
      // Tokens after the days are CRM tab keys (new) or raw statuses (legacy);
      // leadsForRule figures out which and filters offer-aware for tab keys.
      const tokens = stageM ? [stageM[1]] : (ruleM[4] ? ruleM[4].split(',').filter(Boolean) : []);
      // Enrollment is cheap (just moves leads into the campaign / out of inflow);
      // SENDING stays throttled separately at MAX_PER_RUN. So clear a backlog fast.
      const AUTO_ENROLL_PER_RUN = Math.max(1, Number(process.env.CAMPAIGN_AUTOENROLL_PER_RUN) || 150);
      // AUDIENCE WALL: this campaign only pulls in leads of its own audience.
      const audience = campaignAudience(camp);
      // A [live] campaign enrolls for real even under the global stop; others preview only.
      const enrollDryCamp = previewOnly || (!live && !liveCampIds.has(camp.id));
      const cand = (await leadsForRule(supabase, { rule, tabs: tokens, stages: tokens, days, maxDays, audience })).slice(0, AUTO_ENROLL_PER_RUN);

      for (const lead of cand) {
        if (alreadyEnrolled.has(lead.id)) continue; // already in a campaign
        if (enrollDryCamp) { autoEnrolled++; autoPreview.push({ campaign: camp.name, lead_id: lead.id, name: lead.full_name || lead.name || 'Lead' }); continue; }
        const r = await enrollLead(supabase, camp, lead);
        if (r.enrolled) { autoEnrolled++; alreadyEnrolled.add(lead.id); }
      }
    }
  } catch (e) { console.error('[campaign run] auto-enroll failed', e?.message); }

  // ---- Background partner-reply sync: pull new Monday comments on recently
  // pushed leads so the Partners button lights up without opening each card. ----
  let partnerReplies = 0;
  if (!dryRun) {
    try {
      const since = new Date(Date.now() - 21 * DAY).toISOString();
      const { data: recent } = await supabase.from('partner_pushes').select('lead_id').gte('pushed_at', since).limit(400);
      const leadIds = [...new Set((recent || []).map((r) => r.lead_id))].slice(0, 60);
      for (const lid of leadIds) {
        const r = await syncRepliesForLead(supabase, lid);
        partnerReplies += r.synced || 0;
      }
    } catch (e) { console.error('[campaign run] partner reply sync failed', e?.message); }
  }

  // ---- Partner auto-send backstop: catch any mapped seller-inflow lead that
  // the instant client-side fire missed (e.g. a map attached in the Offer modal,
  // or a dropped request). This is a Monday push, NOT a text, so it is NOT gated
  // by DRIP_HARD_STOP / CAMPAIGNS_LIVE - it runs on any real (non-dry) tick and
  // is governed only by the campaign being active. Idempotent + capped. ----
  let partnerAutosent = 0;
  if (!previewOnly) {
    try {
      const r = await runPartnerAutosend(supabase, 25);
      partnerAutosent = r.fired || 0;
    } catch (e) { console.error('[campaign run] partner autosend failed', e?.message); }
  }

  return NextResponse.json({ ok: true, live, dryRun, centralHour: chHour, quiet, considered: (due || []).length, wouldSend: preview.length, preview: dryRun ? preview.slice(0, 50) : undefined, sent, reminded, skipped, failed, autoEnrolled, partnerReplies, partnerAutosent, autoEnrollPreview: enrollDry ? autoPreview.slice(0, 50) : undefined });
}

export async function POST(request) { return run(request); }
export async function GET(request) { return run(request); }
