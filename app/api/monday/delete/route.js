import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { deleteItem } from '@/lib/monday';

// POST /api/monday/delete  { leadId, boardId }
// Pull a lead back from ONE partner's Monday board: delete the item on Monday
// (moves it to their recycle bin, so it's off their board) and clear our local
// records for that lead+board (push row, jsonb mirror, thread messages, reads).
// After this the board reappears in "SEND TO" so the rep can push a fresh one.
export async function POST(request) {
  try {
    const { leadId, boardId } = await request.json();
    if (!leadId || !boardId) {
      return NextResponse.json({ error: 'Missing leadId or boardId' }, { status: 400 });
    }
    const supabase = supabaseAdmin();
    const bid = String(boardId);

    // Find the item id for this lead+board (durable table first, jsonb mirror
    // fallback) so we know what to delete on Monday.
    let itemId = null;
    try {
      const { data } = await supabase
        .from('partner_pushes')
        .select('item_id')
        .eq('lead_id', leadId).eq('board_id', bid)
        .maybeSingle();
      if (data?.item_id) itemId = String(data.item_id);
    } catch { /* table may not exist */ }
    if (!itemId) {
      const { data: lead } = await supabase.from('leads').select('partner_pushes').eq('id', leadId).maybeSingle();
      const mirror = Array.isArray(lead?.partner_pushes)
        ? lead.partner_pushes.find((p) => String(p.board_id) === bid) : null;
      if (mirror?.item_id) itemId = String(mirror.item_id);
    }

    // Delete on Monday first. If this throws (real API error, not "already
    // gone") we stop and keep our records, so we never show it cleared locally
    // while it's still live on the partner's board.
    let mondayDeleted = false;
    if (itemId) mondayDeleted = await deleteItem(itemId);

    // Clear the durable push row for this board.
    try { await supabase.from('partner_pushes').delete().eq('lead_id', leadId).eq('board_id', bid); } catch { /* ignore */ }

    // Clear the jsonb mirror entry for this board.
    try {
      const { data: lead } = await supabase.from('leads').select('partner_pushes').eq('id', leadId).maybeSingle();
      if (Array.isArray(lead?.partner_pushes)) {
        const next = lead.partner_pushes.filter((p) => String(p.board_id) !== bid);
        await supabase.from('leads').update({ partner_pushes: next }).eq('id', leadId);
      }
    } catch { /* ignore */ }

    // Clear the conversation thread + read marks for this board.
    try { await supabase.from('partner_messages').delete().eq('lead_id', leadId).eq('board_id', bid); } catch { /* ignore */ }
    try { await supabase.from('partner_thread_reads').delete().eq('lead_id', leadId).eq('board_id', bid); } catch { /* ignore */ }

    return NextResponse.json({ ok: true, mondayDeleted, itemId: itemId || null });
  } catch (err) {
    console.error('[monday delete]', err);
    return NextResponse.json({ error: err.message || 'Delete failed' }, { status: 500 });
  }
}
