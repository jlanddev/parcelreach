import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getUpdateItemIds, deleteItem, deleteUpdate } from '@/lib/monday';

// POST /api/monday/dedupe  { leadId?, dryRun? }
// Cleans up leads that were pushed to a partner board more than once (a trigger
// race created two cards before the atomic-claim fix). For each (lead, board)
// with >1 outbound message: keep ONE card (the one tracked in partner_pushes,
// else the earliest), delete the duplicate card from the partner's Monday
// (soft-delete -> recycle bin), and remove the duplicate's local log row. If the
// two logs happen to sit on the SAME card, delete the extra update instead of
// the card. Never deletes the keeper, never re-tags the partner. dryRun reports
// the plan without touching anything.
export async function POST(request) {
  try {
    const { leadId, dryRun } = await request.json().catch(() => ({}));
    const sb = supabaseAdmin();

    // All outbound messages, grouped by lead+board, oldest first.
    let q = sb.from('partner_messages').select('id, lead_id, board_id, board_name, monday_update_id, created_at')
      .eq('direction', 'out').order('created_at', { ascending: true });
    if (leadId) q = q.eq('lead_id', leadId);
    const { data: msgs, error } = await q;
    if (error) throw error;

    const groups = {};
    for (const m of (msgs || [])) {
      const k = `${m.lead_id}::${m.board_id}`;
      (groups[k] = groups[k] || []).push(m);
    }

    const plan = [];
    for (const [k, rows] of Object.entries(groups)) {
      if (rows.length < 2) continue; // not duplicated
      const [lead_id, board_id] = k.split('::');

      // Resolve each update -> its card id on Monday.
      const updMap = await getUpdateItemIds(rows.map((r) => r.monday_update_id));
      // Which card do we keep? The tracked one, else the earliest message's card.
      const { data: pp } = await sb.from('partner_pushes').select('item_id').eq('lead_id', lead_id).eq('board_id', board_id).maybeSingle();
      const trackedItem = pp?.item_id ? String(pp.item_id) : null;
      const itemIds = rows.map((r) => updMap[String(r.monday_update_id)] || null);
      const firstItem = itemIds.find(Boolean) || null;
      const keeperItem = (trackedItem && itemIds.includes(trackedItem)) ? trackedItem : firstItem;

      const g = { lead_id, board_id, board_name: rows[0].board_name, keeperItem, deleteItems: [], deleteUpdates: [], deleteMsgRows: [] };
      let keptOne = false;
      const seenKeeperMsg = new Set();
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const itm = itemIds[i];
        if (itm && keeperItem && itm === keeperItem) {
          // On the keeper card. Keep the first such message+update; drop extras.
          if (!keptOne) { keptOne = true; seenKeeperMsg.add(r.id); continue; }
          g.deleteUpdates.push(r.monday_update_id);
          g.deleteMsgRows.push(r.id);
        } else if (itm) {
          // On a different (duplicate) card -> delete that card once.
          if (!g.deleteItems.includes(itm)) g.deleteItems.push(itm);
          g.deleteMsgRows.push(r.id);
        } else {
          // Update not found on Monday (card already gone) -> just clean the log,
          // but never drop the keeper's own row.
          if (keeperItem && trackedItem === keeperItem && !keptOne) { keptOne = true; seenKeeperMsg.add(r.id); continue; }
          g.deleteMsgRows.push(r.id);
        }
      }
      // Safety: if nothing is being kept (all resolved to null and no keeper),
      // keep the earliest row untouched rather than wipe the lead.
      if (!keptOne && g.deleteMsgRows.includes(rows[0].id)) {
        g.deleteMsgRows = g.deleteMsgRows.filter((id) => id !== rows[0].id);
      }
      plan.push(g);
    }

    if (dryRun) return NextResponse.json({ ok: true, dryRun: true, plan });

    // Execute: delete duplicate cards + updates on Monday, then clean local logs.
    const results = [];
    for (const g of plan) {
      const r = { lead_id: g.lead_id, board_name: g.board_name, deletedItems: 0, deletedUpdates: 0, deletedMsgRows: 0, errors: [] };
      for (const itm of g.deleteItems) {
        try { await deleteItem(itm); r.deletedItems++; } catch (e) { r.errors.push('item ' + itm + ': ' + (e?.message || e)); }
      }
      for (const uid of g.deleteUpdates) {
        try { await deleteUpdate(uid); r.deletedUpdates++; } catch (e) { r.errors.push('update ' + uid + ': ' + (e?.message || e)); }
      }
      if (g.deleteMsgRows.length) {
        const { error: delErr } = await sb.from('partner_messages').delete().in('id', g.deleteMsgRows);
        if (delErr) r.errors.push('log rows: ' + delErr.message); else r.deletedMsgRows = g.deleteMsgRows.length;
      }
      // Make sure partner_pushes points at the card we kept.
      if (g.keeperItem) {
        try { await sb.from('partner_pushes').update({ item_id: g.keeperItem }).eq('lead_id', g.lead_id).eq('board_id', g.board_id); } catch { /* ignore */ }
      }
      results.push(r);
    }
    return NextResponse.json({ ok: true, cleaned: results.length, results });
  } catch (err) {
    console.error('[monday dedupe]', err);
    return NextResponse.json({ ok: false, error: err.message || 'dedupe failed' }, { status: 500 });
  }
}
