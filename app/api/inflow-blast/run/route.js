import { NextResponse } from 'next/server';
import { sendMessage } from '@/lib/projectBlue';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

// POST /api/inflow-blast/run  (ticked every minute by netlify/functions/inflow-blast.mjs)
// Sends ONE queued inflow text per tick (~1/min = well under Project Blue's
// ~15-per-10-min burst cap), enforcing:
//  - 50 NEW contacts/day on the single PB line. "New" = a number we've never
//    texted from this line; anyone with an existing thread doesn't count.
//  - Quiet hours: only 10a-8p CT.
//  - Per-lead guards: opted out, replied in 30d, texted in 24h, no phone.
//  - Global gate INFLOW_BLAST_LIVE==='on' (test blasts send regardless, so a
//    phone test works before the tool is ever live to real leads).
const NEW_PER_DAY = Number(process.env.INFLOW_BLAST_NEW_PER_DAY) || 50;
const SCAN = 40; // how many pending items to scan for one sendable one

// Start-of-today in America/Chicago, as an ISO instant (for the daily cap window).
function ctMidnightISO() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const o = parts.reduce((a, p) => (a[p.type] = p.value, a), {});
  // Chicago is UTC-6 (CST) in winter; this is the cap window, exactness to the
  // hour isn't critical, so anchor at the CT date's 06:00Z (local midnight CST).
  return `${o.year}-${o.month}-${o.day}T06:00:00.000Z`;
}
function ctHour() {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: '2-digit', hour12: false }).format(new Date()));
}

export async function POST(req) {
  try {
    const secret = process.env.CAMPAIGN_RUN_SECRET || '';
    if (secret) {
      const auth = req.headers.get('authorization') || '';
      if (auth !== `Bearer ${secret}`) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }
    const sb = supabaseAdmin();

    const hour = ctHour();
    const quiet = hour < 10 || hour >= 20;
    const liveGlobal = process.env.INFLOW_BLAST_LIVE === 'on';

    // Running batches, oldest first (test batches first so a phone test isn't stuck behind a real one).
    const { data: blasts } = await sb.from('inflow_blasts')
      .select('*').eq('status', 'running').order('is_test', { ascending: false }).order('created_at', { ascending: true });
    if (!blasts || !blasts.length) return NextResponse.json({ ok: true, idle: true });

    // Quiet hours (10a-8p CT) HOLD real sends, but an on-demand phone test must
    // still go through so the operator can verify delivery at any time of day.
    // (A stuck test that can never send also leaves the progress strip re-popping
    // forever, since the status poll keeps returning the still-running batch.)
    if (quiet && !blasts.some((b) => b.is_test)) {
      return NextResponse.json({ ok: true, dry: true, reason: 'quiet hours (10a-8p CT)' });
    }

    // Today's NEW-contact sends across ALL batches (the line's shared daily budget).
    const since = ctMidnightISO();
    const { count: newToday } = await sb.from('inflow_blast_items')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'sent').eq('is_new_contact', true).gte('sent_at', since);
    const newBudgetLeft = Math.max(0, NEW_PER_DAY - (newToday || 0));

    const nowIso = new Date().toISOString();
    const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString();

    for (const blast of blasts) {
      const canSend = blast.is_test || (liveGlobal && !quiet);
      // Pull a window of pending items for this batch.
      const { data: items } = await sb.from('inflow_blast_items')
        .select('*').eq('blast_id', blast.id).eq('status', 'pending').order('created_at', { ascending: true }).limit(SCAN);
      if (!items || !items.length) {
        // Nothing left pending -> this batch is done.
        await sb.from('inflow_blasts').update({ status: 'done', next_name: null }).eq('id', blast.id);
        continue;
      }

      for (const item of items) {
        // Respect the shared daily NEW-contact budget. If it's spent, leave new
        // items pending (roll to tomorrow) and look for an engaged one instead.
        if (item.is_new_contact && newBudgetLeft <= 0 && !blast.is_test) continue;

        // Per-lead guards (skip, don't send) for real leads.
        if (item.lead_id) {
          const { data: lead } = await sb.from('leads').select('sms_opt_out, phone, last_contact_at, last_contact_dir').eq('id', item.lead_id).maybeSingle();
          if (!lead || !lead.phone) { await skip(sb, blast, item, 'no phone'); continue; }
          if (lead.sms_opt_out) { await skip(sb, blast, item, 'opted out'); continue; }
          // Texted in the last 24h already? Don't double-tap.
          if (lead.last_contact_at && lead.last_contact_dir === 'outbound' && lead.last_contact_at > dayAgo) { await skip(sb, blast, item, 'texted in last 24h'); continue; }
          // Replied in the last 30 days (durable inbound)? A human should handle them.
          const { data: inb } = await sb.from('activities').select('id').eq('lead_id', item.lead_id).eq('activity_type', 'TEXT').eq('direction', 'INBOUND').gte('created_at', monthAgo).limit(1);
          if (inb && inb.length) { await skip(sb, blast, item, 'replied recently'); continue; }
        }

        // Gate: if not live and not a test, we found a sendable item but hold it.
        if (!canSend) {
          return NextResponse.json({ ok: true, dry: true, reason: 'INFLOW_BLAST_LIVE is off', wouldSend: item.name, blastId: blast.id });
        }

        // SEND (one per tick).
        try {
          await sendMessage({ to: item.phone, message: item.message, lineId: blast.line_id || undefined });
        } catch (e) {
          await sb.from('inflow_blast_items').update({ status: 'failed', reason: String(e?.message || e).slice(0, 300), sent_at: nowIso }).eq('id', item.id);
          await sb.from('inflow_blasts').update({ failed: (blast.failed || 0) + 1 }).eq('id', blast.id);
          return NextResponse.json({ ok: false, sendError: e?.message, name: item.name });
        }

        await sb.from('inflow_blast_items').update({ status: 'sent', sent_at: nowIso }).eq('id', item.id);
        // Log to the lead timeline + bump last-contact (mirror of /api/pb/send-sms).
        if (item.lead_id) {
          try {
            await sb.from('activities').insert({ lead_id: item.lead_id, activity_type: 'TEXT', direction: 'OUTBOUND', outcome: 'SENT', message_content: item.message, created_at: nowIso, read_at: nowIso }).then(() => {}, () => {});
            await sb.from('leads').update({ last_activity_at: nowIso, last_contact_at: nowIso, last_contact_dir: 'outbound', last_contact_channel: 'text', last_contact_preview: String(item.message).slice(0, 200) }).eq('id', item.lead_id).then(() => {}, () => {});
          } catch { /* best effort */ }
        }
        // Advance batch counters + name of who's next.
        const { data: nextItem } = await sb.from('inflow_blast_items').select('name').eq('blast_id', blast.id).eq('status', 'pending').order('created_at', { ascending: true }).limit(1).maybeSingle();
        await sb.from('inflow_blasts').update({ sent: (blast.sent || 0) + 1, next_name: nextItem?.name || null }).eq('id', blast.id);

        return NextResponse.json({ ok: true, sent: item.name, blastId: blast.id, newBudgetLeft: item.is_new_contact ? newBudgetLeft - 1 : newBudgetLeft });
      }
      // Every scanned item for this batch was skipped or budget-blocked; try next batch.
    }

    return NextResponse.json({ ok: true, idle: true, reason: newBudgetLeft <= 0 ? 'daily new-contact budget spent' : 'nothing sendable this tick' });
  } catch (e) {
    return NextResponse.json({ error: e?.message || 'failed' }, { status: 500 });
  }
}

async function skip(sb, blast, item, reason) {
  await sb.from('inflow_blast_items').update({ status: 'skipped', reason, sent_at: new Date().toISOString() }).eq('id', item.id);
  await sb.from('inflow_blasts').update({ skipped: (blast.skipped || 0) + 1 }).eq('id', blast.id);
}
