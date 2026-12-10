import { readItemUpdates } from '@/lib/monday';

// Pull partner replies from Monday for ONE lead's pushed items and store any new
// ones in partner_messages. Our own sends are already stored WITH their Monday
// update id, so any update id we don't already have is a partner reply ('in').
// Degrades safely (returns zeros) if the tables aren't migrated or Monday errors.
export async function syncRepliesForLead(sb, leadId) {
  let pushes = [];
  try {
    const { data } = await sb.from('partner_pushes').select('board_id, board_name, item_id').eq('lead_id', leadId);
    pushes = data || [];
  } catch { return { synced: 0, seen: 0 }; }
  if (!pushes.length) return { synced: 0, seen: 0 };

  let known = new Set();
  try {
    const { data } = await sb.from('partner_messages').select('monday_update_id').eq('lead_id', leadId).not('monday_update_id', 'is', null);
    known = new Set((data || []).map((r) => String(r.monday_update_id)));
  } catch { /* table may be missing */ }

  const toInsert = [];
  let seen = 0;
  for (const p of pushes) {
    if (!p.item_id) continue;
    const ups = await readItemUpdates(p.item_id);
    seen += ups.length;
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
    catch { return { synced: 0, seen, error: true }; }
  }
  return { synced: toInsert.length, seen };
}
