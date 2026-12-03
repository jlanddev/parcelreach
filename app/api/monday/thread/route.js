import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { readItemUpdates } from '@/lib/monday';

// GET /api/monday/thread?leadId=...[&sync=0]
// The partner conversation thread for a lead: our sends (logged on push) plus
// partner replies pulled from each pushed Monday item's comments. We dedup by
// the Monday update id, and because our own sends are stored WITH their update
// id, we never re-import our own bubble as a "reply". Degrades safely if the
// partner_messages table isn't migrated yet (returns an empty thread).
export async function GET(request) {
  const url = new URL(request.url);
  const leadId = url.searchParams.get('leadId');
  const doSync = url.searchParams.get('sync') !== '0';
  if (!leadId) return NextResponse.json({ error: 'Missing leadId' }, { status: 400 });
  const sb = supabaseAdmin();

  // Which Monday items this lead lives on (board -> item).
  let pushes = [];
  try {
    const { data } = await sb.from('partner_pushes').select('board_id, board_name, item_id').eq('lead_id', leadId);
    pushes = data || [];
  } catch { pushes = []; }

  const warnings = [];
  if (doSync && pushes.length) {
    // Every Monday update id we already have (our sends + synced replies). Any
    // id not in here that shows up on the item is a new partner reply.
    let known = new Set();
    try {
      const { data: have } = await sb.from('partner_messages')
        .select('monday_update_id').eq('lead_id', leadId).not('monday_update_id', 'is', null);
      known = new Set((have || []).map((r) => String(r.monday_update_id)));
    } catch { /* table may be missing */ }

    const toInsert = [];
    for (const p of pushes) {
      if (!p.item_id) continue;
      const ups = await readItemUpdates(p.item_id);
      for (const u of ups) {
        const uid = String(u.id);
        if (known.has(uid)) continue;
        known.add(uid);
        const body = (u.text_body && u.text_body.trim())
          || String(u.body || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        toInsert.push({
          lead_id: leadId,
          board_id: String(p.board_id),
          board_name: p.board_name || null,
          direction: 'in',
          body: body || null,
          monday_update_id: uid,
          creator_name: u.creator?.name || null,
          created_at: u.created_at || new Date().toISOString(),
        });
      }
    }
    if (toInsert.length) {
      try { await sb.from('partner_messages').insert(toInsert); }
      catch { warnings.push('could not store partner replies'); }
    }
  }

  // The full thread, oldest first.
  let messages = [];
  try {
    const { data } = await sb.from('partner_messages').select('*')
      .eq('lead_id', leadId).order('created_at', { ascending: true });
    messages = data || [];
  } catch { messages = []; }

  // Unread = inbound messages newer than the last time this lead's thread was viewed.
  let viewedAt = null;
  try {
    const { data } = await sb.from('partner_thread_reads').select('viewed_at').eq('lead_id', leadId).maybeSingle();
    viewedAt = data?.viewed_at || null;
  } catch { /* ignore */ }
  const unread = messages.filter((m) => m.direction === 'in' && (!viewedAt || new Date(m.created_at) > new Date(viewedAt))).length;

  return NextResponse.json({ ok: true, messages, unread, warnings });
}

// POST /api/monday/thread  { leadId }  -> mark the thread read (clears the unread dot).
export async function POST(request) {
  let body; try { body = await request.json(); } catch { body = {}; }
  const leadId = body.leadId;
  if (!leadId) return NextResponse.json({ error: 'Missing leadId' }, { status: 400 });
  try {
    await supabaseAdmin().from('partner_thread_reads')
      .upsert({ lead_id: leadId, viewed_at: new Date().toISOString() }, { onConflict: 'lead_id' });
  } catch { /* table missing */ }
  return NextResponse.json({ ok: true });
}
