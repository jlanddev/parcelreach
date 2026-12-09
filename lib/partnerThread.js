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
    // Light the CRM bell for each new partner reply: a notification row per
    // recipient (the lead's owner + all admins, like an inbound text), titled
    // "[Partner] <name>" with the comment as the body. Best-effort; a failure
    // here never blocks the sync.
    try { await notifyPartnerReplies(sb, leadId, toInsert); }
    catch (e) { console.error('[partner sync] bell notify failed', e?.message); }
  }
  return { synced: toInsert.length, seen };
}

// Insert a CRM notification (the bell) for each new inbound partner reply on a
// lead, so a Monday comment shows up in our bell the same way an inbound text does.
async function notifyPartnerReplies(sb, leadId, messages) {
  const { data: lead } = await sb.from('leads').select('id, full_name, name, current_owner_id').eq('id', leadId).maybeSingle();
  if (!lead) return;
  const { data: staff } = await sb.from('users').select('id, role').in('role', ['admin', 'acquisition_manager']);
  const recipients = new Set();
  if (lead.current_owner_id) recipients.add(lead.current_owner_id);
  for (const u of staff || []) if (u.role === 'admin') recipients.add(u.id);
  if (!lead.current_owner_id) {
    const am = (staff || []).find((u) => u.role === 'acquisition_manager');
    if (am) recipients.add(am.id);
  }
  if (!recipients.size) return;
  const leadName = lead.full_name || lead.name || 'a lead';
  for (const m of messages) {
    if (m.direction !== 'in') continue;
    const who = m.creator_name || 'Partner';
    const notif = {
      from_user_id: null,
      // Jordan's format: bracketed Partner, their name, then their comment.
      title: `[Partner] ${who}`,
      message: `${leadName}: ${String(m.body || 'left a comment').slice(0, 220)}`,
      link: `/admin/land?lead=${leadId}&view=partners`,
    };
    for (const uid of recipients) {
      // notifications.type CHECK is narrow; 'mention' is always allowed.
      const { error } = await sb.from('notifications').insert({ ...notif, user_id: uid, type: 'partner_reply' });
      if (error) await sb.from('notifications').insert({ ...notif, user_id: uid, type: 'mention' });
    }
  }
}
