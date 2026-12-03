import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { syncRepliesForLead } from '@/lib/partnerThread';

// GET /api/monday/thread?leadId=...[&sync=0]
// The partner conversation for a lead: our sends + partner replies from Monday,
// grouped-ready (each message carries board_id/board_name). Returns per-partner
// unread counts (inbound newer than that partner's last-viewed). Degrades to an
// empty thread if the partner_messages table isn't migrated yet.
export async function GET(request) {
  const url = new URL(request.url);
  const leadId = url.searchParams.get('leadId');
  const doSync = url.searchParams.get('sync') !== '0';
  if (!leadId) return NextResponse.json({ error: 'Missing leadId' }, { status: 400 });
  const sb = supabaseAdmin();

  let mondaySeen = 0;
  if (doSync) {
    const r = await syncRepliesForLead(sb, leadId);
    mondaySeen = r.seen || 0;
  }

  let messages = [];
  try {
    const { data } = await sb.from('partner_messages').select('*')
      .eq('lead_id', leadId).order('created_at', { ascending: true });
    messages = data || [];
  } catch { messages = []; }

  // Per-partner last-viewed -> per-partner unread.
  const viewed = {};
  try {
    const { data } = await sb.from('partner_thread_reads').select('board_id, viewed_at').eq('lead_id', leadId);
    (data || []).forEach((r) => { viewed[String(r.board_id)] = r.viewed_at; });
  } catch { /* ignore */ }
  const unreadByBoard = {};
  for (const m of messages) {
    if (m.direction !== 'in') continue;
    const v = viewed[String(m.board_id)];
    if (!v || new Date(m.created_at) > new Date(v)) {
      unreadByBoard[String(m.board_id)] = (unreadByBoard[String(m.board_id)] || 0) + 1;
    }
  }
  const unread = Object.values(unreadByBoard).reduce((a, b) => a + b, 0);

  return NextResponse.json({ ok: true, messages, unread, unreadByBoard, mondaySeen });
}

// POST /api/monday/thread  { leadId, boardId? }
// Mark one partner's thread read (boardId given) or all of the lead's partners
// read (boardId omitted). Clears the unread dot.
export async function POST(request) {
  let body; try { body = await request.json(); } catch { body = {}; }
  const { leadId, boardId } = body;
  if (!leadId) return NextResponse.json({ error: 'Missing leadId' }, { status: 400 });
  const sb = supabaseAdmin();
  const now = new Date().toISOString();
  try {
    let boardIds = [];
    if (boardId) boardIds = [String(boardId)];
    else {
      const { data } = await sb.from('partner_pushes').select('board_id').eq('lead_id', leadId);
      boardIds = [...new Set((data || []).map((r) => String(r.board_id)))];
    }
    if (boardIds.length) {
      await sb.from('partner_thread_reads')
        .upsert(boardIds.map((b) => ({ lead_id: leadId, board_id: b, viewed_at: now })), { onConflict: 'lead_id,board_id' });
    }
  } catch { /* table missing */ }
  return NextResponse.json({ ok: true });
}
