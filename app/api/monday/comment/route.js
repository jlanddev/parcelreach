import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { postItemComment } from '@/lib/monday';

// POST /api/monday/comment  { leadId, boardId, body, mentionUserIds[] }
// Post a comment back to the partner's Monday item (optionally @mentioning
// configured people, who also get a bell notification), and log it as an
// outbound thread message so it shows in the conversation and is never
// re-imported as a "reply".
export async function POST(request) {
  let b; try { b = await request.json(); } catch { b = {}; }
  const { leadId, boardId, body, mentionUserIds } = b;
  const text = typeof body === 'string' ? body.trim() : '';
  const mentions = Array.isArray(mentionUserIds) ? mentionUserIds : [];
  if (!leadId || !boardId) return NextResponse.json({ error: 'Missing leadId or boardId' }, { status: 400 });
  if (!text && !mentions.length) return NextResponse.json({ error: 'Nothing to send' }, { status: 400 });

  const sb = supabaseAdmin();
  let itemId = null, boardName = null;
  try {
    const { data } = await sb.from('partner_pushes').select('item_id, board_name')
      .eq('lead_id', leadId).eq('board_id', String(boardId)).maybeSingle();
    itemId = data?.item_id || null; boardName = data?.board_name || null;
  } catch { /* ignore */ }
  if (!itemId) return NextResponse.json({ error: 'This lead has not been sent to that partner yet.' }, { status: 400 });

  let res;
  try { res = await postItemComment(itemId, boardId, text, mentions); }
  catch (e) { return NextResponse.json({ error: e?.message || 'Could not post the comment' }, { status: 500 }); }

  const nowIso = new Date().toISOString();
  let logged = text;
  if (res.mentioned?.length) logged = (logged ? logged + '\n' : '') + '(@ ' + res.mentioned.join(', ') + ')';
  try {
    await sb.from('partner_messages').insert({
      lead_id: leadId, board_id: String(boardId), board_name: boardName,
      direction: 'out', body: logged || null,
      monday_update_id: res.updateId ? String(res.updateId) : null,
      created_at: nowIso,
    });
  } catch { /* table not migrated yet */ }

  return NextResponse.json({ ok: true, updateId: res.updateId, mentioned: res.mentioned, notified: res.notified });
}
