import { NextResponse } from 'next/server';
import { supabaseAdmin, findLeadByPhone } from '@/lib/supabaseAdmin';
import { last10 } from '@/lib/projectBlue';
import { autoCadenceOnOutboundText } from '@/lib/cadence';
import { getTourSequence, stepsForTrigger, fillTourTokens, tourCtx } from '@/lib/tourSequence';

/**
 * Project Blue inbound message webhook.
 * Configure at: Project Blue → Settings → Webhooks
 *   https://parcelreach.ai/api/pb/webhook?secret=<PROJECT_BLUE_WEBHOOK_SECRET>
 *
 * Payload: { message, destination, direction, messageId, guid, linePhoneNumber, receivedAt }
 * `destination` = contact (lead) number; `linePhoneNumber` = our PB line.
 * Always responds 200 so Project Blue doesn't retry-storm.
 */
const STOP_WORDS = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'OPT-OUT'];
const START_WORDS = ['START', 'UNSTOP'];

export async function POST(request) {
  try {
    const secret = process.env.PROJECT_BLUE_WEBHOOK_SECRET;
    if (secret) {
      const provided = new URL(request.url).searchParams.get('secret');
      if (provided !== secret) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const { message, destination, direction, guid, linePhoneNumber, receivedAt } = body;
    const contactPhone = destination;
    if (!message || !contactPhone) return NextResponse.json({ ok: true });

    const supabase = supabaseAdmin();
    const inbound = direction !== 'outbound';

    // Idempotency: skip if we've already stored this Project Blue message.
    if (guid) {
      const { data: existing } = await supabase
        .from('activities')
        .select('id')
        .eq('pb_guid', guid)
        .maybeSingle();
      if (existing) return NextResponse.json({ ok: true, deduped: true });
    }

    const lead = await findLeadByPhone(supabase, contactPhone);
    if (!lead) {
      console.log('[PB webhook] no lead match for', contactPhone);
      return NextResponse.json({ ok: true, matched: false });
    }

    // Duplicate form submissions create multiple lead rows with the same phone.
    // Apply contact + status updates to ALL of them so whichever card you view
    // is consistent (otherwise one duplicate updates and the others look stale).
    const lastTen = last10(contactPhone);
    const { data: dups } = await supabase.from('leads').select('id').ilike('phone', `%${lastTen}%`);
    const dupIds = dups && dups.length ? dups.map((d) => d.id) : [lead.id];

    // Outbound we send via /api/pb/send-sms is already logged at send time. Try
    // to claim that row with the guid (dedupe); only insert if it was sent from
    // the Project Blue app directly (no matching local row).
    if (!inbound) {
      const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      try {
        const { data: recent } = await supabase
          .from('activities')
          .select('id')
          .eq('lead_id', lead.id)
          .eq('direction', 'OUTBOUND')
          .is('pb_guid', null)
          .eq('message_content', message)
          .gte('created_at', since)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (recent) {
          await supabase.from('activities').update({ pb_guid: guid || null }).eq('id', recent.id);
          return NextResponse.json({ ok: true, claimed: true });
        }
      } catch {
        /* column may not exist pre-migration, fall through to insert */
      }
    }

    const base = {
      lead_id: lead.id,
      user_id: null,
      activity_type: 'TEXT',
      direction: inbound ? 'INBOUND' : 'OUTBOUND',
      outcome: inbound ? 'RECEIVED' : 'SENT',
      message_content: message,
      created_at: receivedAt || new Date().toISOString(),
    };
    const full = {
      ...base,
      pb_guid: guid || null,
      pb_line_id: last10(linePhoneNumber) || null,
      read_at: inbound ? null : new Date().toISOString(),
    };
    // Insert with the new columns; fall back if the migration isn't applied yet.
    const { error } = await supabase.from('activities').insert(full);
    if (error) await supabase.from('activities').insert(base);

    // Stamp last-contact on the lead so the card is always accurate (degrades to
    // just last_activity_at if the last_contact_* columns aren't migrated yet).
    const nowIso = new Date().toISOString();
    const leadPatch = {
      last_activity_at: nowIso,
      last_contact_at: base.created_at || nowIso,
      last_contact_dir: inbound ? 'inbound' : 'outbound',
      last_contact_channel: 'text',
      last_contact_preview: String(message).slice(0, 200),
    };
    const { error: lpErr } = await supabase.from('leads').update(leadPatch).in('id', dupIds);
    if (lpErr) await supabase.from('leads').update({ last_activity_at: nowIso }).in('id', dupIds);

    if (inbound) {
      const text = String(message).trim().toUpperCase();
      if (STOP_WORDS.includes(text)) {
        await supabase.from('leads').update({ sms_opt_out: true }).eq('id', lead.id).then(() => {}, () => {});
      } else if (START_WORDS.includes(text)) {
        await supabase.from('leads').update({ sms_opt_out: false }).eq('id', lead.id).then(() => {}, () => {});
      }

      // Tour-package reply flow: ANY non-STOP reply sends the short package link
      // (Text 2) + Boo's welcome (Text 3), then disarms the trigger. The link is
      // tappable now that they've replied, and it stayed out of the first text so
      // carriers don't flag it. One short link, on its own line, nothing after.
      if (!STOP_WORDS.includes(text)) {
        try {
          const { data: cards } = await supabase.from('leads').select('id, full_name, name, form_data').in('id', dupIds);
          const target = (cards || []).find((l) => l.form_data && l.form_data.tour_pending_info === true);
          if (target) {
            const fd2 = target.form_data || {};
            const code = fd2.tour_code;
            const propSlug = (fd2.property && fd2.property.slug) || 'oak-hill-reserve';
            const first = String(target.full_name || target.name || '').trim().split(/\s+/)[0] || 'there';
            // Messages come from the editable per-property sequence, not hardcoded.
            const seq = await getTourSequence(supabase, propSlug);
            const ctx = tourCtx(seq, { lead: target, code });
            const origin = new URL(request.url).origin;
            const send = (msg) => fetch(`${origin}/api/pb/send-sms`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ to: contactPhone, message: msg, leadId: target.id }),
            }).then(() => true, () => false);
            for (const s of stepsForTrigger(seq, 'on_reply')) {
              await send(fillTourTokens(s.text, ctx));
            }
            // The booking already counts (Tour Booked on submit, guide already
            // notified). A reply just unlocks the package link above; it does NOT
            // change the stage. Disarm so a later reply won't re-send, and mark
            // that they replied (the card's "Confirmed" state keys off this).
            for (const l of cards) {
              if (l.form_data && l.form_data.tour_pending_info === true) {
                await supabase.from('leads').update({ form_data: { ...l.form_data, tour_pending_info: false, tour_info_sent_at: new Date().toISOString() } }).eq('id', l.id).then(() => {}, () => {});
              }
            }
          }
        } catch (e) { console.error('[PB webhook] tour package send failed', e); }
      }

      // Mastermind Zoom confirm flow: a non-STOP reply from an applicant whose call
      // is awaiting confirmation sends their Zoom link (Text 2) + marks them
      // Confirmed on TJ's card. The link stayed out of Text 1 on purpose.
      if (!STOP_WORDS.includes(text)) {
        try {
          const { data: mmCards } = await supabase.from('leads').select('id, full_name, name, form_data').in('id', dupIds);
          const mm = (mmCards || []).find((l) => l.form_data && l.form_data.zoom_pending_confirm === true);
          if (mm) {
            const link = (mm.form_data || {}).zoom_join_url;
            const msg = link
              ? `You're confirmed for your Go West Mastermind call. Your Zoom link:\n${link}`
              : `You're confirmed for your Go West Mastermind call. We'll text your Zoom link shortly.`;
            const origin = new URL(request.url).origin;
            await fetch(`${origin}/api/pb/send-sms`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ to: contactPhone, message: msg, leadId: mm.id }),
            }).then(() => {}, () => {});
            for (const l of (mmCards || [])) {
              if (l.form_data && l.form_data.zoom_pending_confirm === true) {
                await supabase.from('leads').update({ form_data: { ...l.form_data, zoom_pending_confirm: false, zoom_confirmed: true, zoom_confirmed_at: new Date().toISOString() } }).eq('id', l.id).then(() => {}, () => {});
              }
            }
          }
        } catch (e) { console.error('[PB webhook] mastermind confirm send failed', e); }
      }
      // First inbound reply is a real connection, so a NEW lead becomes
      // In Contact (set both status fields so it shows everywhere).
      const cur = (lead.pipeline_status || lead.status || '').toUpperCase();
      if (!cur || cur === 'NEW') {
        await supabase.from('leads').update({ status: 'contacting', pipeline_status: 'CONTACTING' }).in('id', dupIds);
      }

      // Momentum rule: a reply means we're back in the conversation, so clear the
      // pending "no reply" follow-up/callback across all duplicate records.
      await supabase
        .from('scheduled_tasks')
        .update({ status: 'completed', completed_at: new Date().toISOString() })
        .in('lead_id', dupIds)
        .eq('status', 'pending')
        .in('task_type', ['follow_up', 'callback'])
        .then(() => {}, () => {});

      // A reply also PAUSES any active drip: no reason to keep auto-texting
      // someone who is talking to us. The rep reads it and decides whether to
      // work it live or put them back in a drip.
      try {
        const { data: paused } = await supabase.from('campaign_enrollments')
          .update({ status: 'stopped', stopped_reason: 'reply' })
          .in('lead_id', dupIds).eq('status', 'active').select('id');
        const ids = (paused || []).map((e) => e.id);
        if (ids.length) {
          await supabase.from('campaign_queue').update({ status: 'cancelled', processed_at: new Date().toISOString() })
            .in('enrollment_id', ids).eq('status', 'pending');
        }
      } catch { /* campaigns not migrated yet */ }

      // A seller reply is the hottest signal we get, so it becomes a same-day
      // task that jumps to the TOP of the Tasks list (it ignores the daily call
      // pacing cap). The task names the owner it's for. One reply task per lead:
      // a second reply refreshes the open one instead of stacking a new row.
      if (!STOP_WORDS.includes(text) && !START_WORDS.includes(text)) {
        try {
          const { data: leadMeta } = await supabase
            .from('leads')
            .select('source, form_data, current_owner_id, name, full_name')
            .eq('id', lead.id)
            .maybeSingle();
          const isBuyer = (leadMeta?.source === 'dispo-buyer') || (leadMeta?.form_data && leadMeta.form_data.buyer === true);
          if (!isBuyer) {
            let assignee = (leadMeta?.current_owner_id) || lead.current_owner_id || null;
            if (!assignee) {
              const { data: am } = await supabase.from('users').select('id').eq('role', 'acquisition_manager').limit(1).maybeSingle();
              assignee = am ? am.id : null;
            }
            const leadName = leadMeta?.name || leadMeta?.full_name || lead.name || lead.full_name || 'a seller';
            const preview = String(message).slice(0, 200);
            const nowIso2 = new Date().toISOString();
            const { data: openReply } = await supabase.from('scheduled_tasks')
              .select('id').in('lead_id', dupIds).eq('status', 'pending').eq('task_type', 'reply')
              .limit(1).maybeSingle();
            if (openReply) {
              await supabase.from('scheduled_tasks')
                .update({ due_at: nowIso2, description: preview, assigned_to: assignee, updated_at: nowIso2 })
                .eq('id', openReply.id);
            } else {
              const task = {
                lead_id: lead.id, assigned_to: assignee, created_by: null,
                task_type: 'reply', source: 'reply', priority: 'urgent',
                title: `Reply from ${leadName}`, description: preview,
                due_at: nowIso2, status: 'pending',
                metadata: { from_phone: lastTen, channel: 'text' },
              };
              const { error: tErr } = await supabase.from('scheduled_tasks').insert(task);
              if (tErr) { const { source: _s, ...noSrc } = task; await supabase.from('scheduled_tasks').insert(noSrc); }
            }
          }
        } catch (e) { console.error('[PB webhook] reply task failed', e); }
      }

      // Notify on an inbound text: the lead's owner (or the acquisition manager
      // if unowned) PLUS all admins, so the admin sees every inbound for oversight.
      try {
        const { data: staff } = await supabase.from('users').select('id, role').in('role', ['admin', 'acquisition_manager']);
        const recipients = new Set();
        if (lead.current_owner_id) recipients.add(lead.current_owner_id);
        for (const u of staff || []) {
          if (u.role === 'admin') recipients.add(u.id);
        }
        if (!lead.current_owner_id) {
          const am = (staff || []).find((u) => u.role === 'acquisition_manager');
          if (am) recipients.add(am.id);
        }
        const leadName = lead.name || lead.full_name || 'a lead';
        // `view=sms` tells the click handler to open the conversation. The
        // notifications.type CHECK only allows mention/lead_assigned/team_invite,
        // so try sms_inbound then fall back to mention.
        const notif = {
          from_user_id: null,
          title: `New text from ${leadName}`,
          message: String(message).slice(0, 200),
          link: `/admin/land?lead=${lead.id}&view=sms`,
        };
        for (const uid of recipients) {
          const { error: nerr } = await supabase.from('notifications').insert({ ...notif, user_id: uid, type: 'sms_inbound' });
          if (nerr) await supabase.from('notifications').insert({ ...notif, user_id: uid, type: 'mention' });
        }
      } catch (e) {
        console.error('[PB webhook] notify failed', e);
      }
    } else {
      // App-direct outbound text (not sent through our app, so send-sms didn't
      // run): advance the rundown cadence here.
      await autoCadenceOnOutboundText(supabase, lead.id);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[PB webhook]', err);
    return NextResponse.json({ ok: true }); // never 500 a webhook
  }
}
