// Partner auto-send: when a NEW seller-inflow lead gets a parcel map, push it
// straight to the configured partner Monday boards (LS + Land Exit Solutions)
// with the map + columns, no written note. Driven by a normal `campaigns` row
// (so it shows in the Campaigns tab and is editable): the active campaign whose
// description carries the [auto:mapped-partner-push] marker, with its config in
// steps[0]. Idempotent per lead+board, so firing it twice never double-sends.
import { pushLeadToBoard } from '@/lib/monday';

export const AUTOSEND_MARKER = 'auto:mapped-partner-push';
// Seller inflow sources (verified against the leads table). Buyers, go-west and
// subdivision/OM leads are intentionally NOT inflow and never auto-send.
export const DEFAULT_INFLOW_SOURCES = ['Haven Ground - Sell Your Land Form', 'haven-ground', 'Google Ads'];

// Read the active auto-send campaign's config, or null if none is active.
export async function getAutosendConfig(sb) {
  let camps = [];
  try {
    const { data } = await sb.from('campaigns').select('id, name, description, steps, active').eq('active', true);
    camps = data || [];
  } catch { return null; }
  const camp = camps.find((c) => new RegExp('\\[' + AUTOSEND_MARKER + '\\]', 'i').test(String(c.description || '')));
  if (!camp) return null;
  const step = Array.isArray(camp.steps) ? camp.steps.find((s) => s && s.type === 'partner_push') : null;
  const boards = (step?.boards || [])
    .filter((b) => b && b.id)
    .map((b) => ({ id: String(b.id), name: b.name || '' }));
  if (!boards.length) return null; // misconfigured -> do nothing (safe)
  const sources = Array.isArray(step?.sources) && step.sources.length ? step.sources : DEFAULT_INFLOW_SOURCES;
  const since = step?.since || null; // ISO cutoff: only leads created after go-live
  return { campId: camp.id, boards, sources, since };
}

// Does this lead qualify for auto-send? Returns a reason string if NOT.
function disqualify(lead, cfg) {
  if (!lead) return 'no_lead';
  if (lead.source === 'dispo-buyer' || lead.form_data?.buyer === true) return 'buyer';
  if (!cfg.sources.includes(lead.source)) return 'source_not_inflow';
  if (!lead.map_uploaded || !lead.map_image_url) return 'not_mapped';
  if (cfg.since && new Date(lead.created_at) < new Date(cfg.since)) return 'before_golive';
  return null;
}

// Record a push exactly like /api/monday/push does (durable table + jsonb mirror
// + partner thread message with the map image and @tags). Best-effort; degrades
// if the image_url/tagged columns aren't migrated.
async function recordPush(sb, leadId, lead, boardId, result) {
  const pushedAt = new Date().toISOString();
  const entry = {
    board_id: String(boardId), board_name: result.board, item_id: String(result.itemId),
    pushed_at: pushedAt, note: null, tagged: result.tagged || null,
    map_uploaded: !!result.mapUploaded, tag_in_bubble: !!result.tagInBubble,
    notified: result.notified || 0, warnings: result.warnings || [],
  };
  try {
    await sb.from('partner_pushes').upsert({
      lead_id: leadId, board_id: String(boardId), board_name: result.board, item_id: String(result.itemId),
      note: null, tagged: result.tagged || null, map_uploaded: !!result.mapUploaded,
      tag_in_bubble: !!result.tagInBubble, notified: result.notified || 0, warnings: result.warnings || [],
      pushed_at: pushedAt,
    }, { onConflict: 'lead_id,board_id' });
  } catch { /* table not migrated */ }
  try {
    const { data: fresh } = await sb.from('leads').select('partner_pushes').eq('id', leadId).maybeSingle();
    const prior = Array.isArray(fresh?.partner_pushes) ? fresh.partner_pushes : [];
    const partner_pushes = [...prior.filter((p) => String(p.board_id) !== String(boardId)), entry];
    await sb.from('leads').update({ partner_pushes }).eq('id', leadId);
  } catch { /* ignore */ }
  try {
    const sentImageUrl = result.mapUploaded ? (lead.map_image_url || null) : null;
    const msgRow = {
      lead_id: leadId, board_id: String(boardId), board_name: result.board, direction: 'out',
      body: null, image_url: sentImageUrl, tagged: result.tagged || null,
      monday_update_id: result.updateId ? String(result.updateId) : null, created_at: pushedAt,
    };
    const ins = await sb.from('partner_messages').insert(msgRow);
    if (ins.error && /image_url|tagged|column/i.test(ins.error.message || '')) {
      await sb.from('partner_messages').insert({
        lead_id: leadId, board_id: String(boardId), board_name: result.board, direction: 'out',
        body: sentImageUrl ? '[sent map]' : null,
        monday_update_id: result.updateId ? String(result.updateId) : null, created_at: pushedAt,
      });
    }
  } catch { /* partner_messages not migrated */ }
}

// Auto-send ONE lead to every configured board it hasn't been pushed to yet.
// Safe to call repeatedly (dedups against partner_pushes). Returns {fired,reason}.
export async function autosendForLead(sb, leadId, cfg) {
  cfg = cfg || await getAutosendConfig(sb);
  if (!cfg) return { fired: 0, reason: 'inactive' };
  const { data: lead } = await sb.from('leads').select('*').eq('id', leadId).maybeSingle();
  const bad = disqualify(lead, cfg);
  if (bad) return { fired: 0, reason: bad };

  // Which boards has this lead already been pushed to? Skip those.
  let done = new Set();
  try {
    const { data: ex } = await sb.from('partner_pushes').select('board_id').eq('lead_id', leadId);
    done = new Set((ex || []).map((r) => String(r.board_id)));
  } catch { /* table missing -> treat as none done */ }
  // jsonb fallback
  if (Array.isArray(lead.partner_pushes)) lead.partner_pushes.forEach((p) => done.add(String(p.board_id)));

  let fired = 0; const boards = [];
  for (const b of cfg.boards) {
    if (done.has(String(b.id))) continue;
    // CONCURRENCY GUARD: claim this board atomically BEFORE pushing to Monday.
    // Multiple triggers can fire for the same map at once (the browser fetch,
    // the DB trigger, the cron sweep). Without this, two of them both read
    // "not sent" and both push -> the partner gets the lead twice. The unique
    // (lead_id, board_id) index serializes the claim: ignoreDuplicates means a
    // second caller's insert returns zero rows, so only the winner sends.
    let claimed = false;
    try {
      const { data: ins } = await sb.from('partner_pushes')
        .upsert(
          { lead_id: leadId, board_id: String(b.id), board_name: b.name || '', map_uploaded: false, pushed_at: new Date().toISOString() },
          { onConflict: 'lead_id,board_id', ignoreDuplicates: true },
        )
        .select('board_id');
      claimed = Array.isArray(ins) && ins.length > 0;
    } catch (e) {
      // If the claim mechanism itself errors, fall back to attempting the push
      // (recordPush still upserts the row); better a rare double than a miss.
      console.error('[partner autosend] claim failed', leadId, b.id, e?.message);
      claimed = true;
    }
    if (!claimed) continue; // another concurrent run already owns this board
    try {
      // No written note: partner_summary empty, internal notes withheld.
      const result = await pushLeadToBoard(b.id, { ...lead, partner_summary: '', partner_coordinates: lead.partner_coordinates || '', notes: [] },
        { existingItemId: null, priorMapUploaded: false, forceNew: false, attachments: [] });
      await recordPush(sb, leadId, lead, b.id, result);
      fired++; boards.push(b.name || b.id);
    } catch (e) {
      console.error('[partner autosend] push failed', leadId, b.id, e?.message);
      // We claimed the board but never actually sent. Release the claim so a
      // later sweep can retry instead of leaving it permanently "done".
      try { await sb.from('partner_pushes').delete().eq('lead_id', leadId).eq('board_id', String(b.id)); } catch { /* ignore */ }
    }
  }
  return { fired, boards };
}

// Cron backstop: find qualifying seller-inflow mapped leads created since
// go-live that are missing one or more configured boards, and auto-send them.
// Cheap: one leads query + one partner_pushes query, then only the leads that
// actually need a board are pushed. Capped per run.
export async function runPartnerAutosend(sb, limit = 25) {
  const cfg = await getAutosendConfig(sb);
  if (!cfg) return { fired: 0, leads: 0 };
  let q = sb.from('leads').select('id, partner_pushes')
    .in('source', cfg.sources).eq('map_uploaded', true).not('map_image_url', 'is', null);
  if (cfg.since) q = q.gte('created_at', cfg.since);
  const { data: cand } = await q.order('created_at', { ascending: false }).limit(300);
  const leads = cand || [];
  if (!leads.length) return { fired: 0, leads: 0 };

  const needBoards = cfg.boards.map((b) => String(b.id));
  // Pull all pushes for these candidates in one go.
  const ids = leads.map((l) => l.id);
  const byLead = {};
  try {
    const { data: pushes } = await sb.from('partner_pushes').select('lead_id, board_id').in('lead_id', ids);
    (pushes || []).forEach((p) => { (byLead[p.lead_id] = byLead[p.lead_id] || new Set()).add(String(p.board_id)); });
  } catch { /* table missing -> rely on jsonb below */ }

  let fired = 0, touched = 0;
  for (const l of leads) {
    const have = byLead[l.id] || new Set();
    if (Array.isArray(l.partner_pushes)) l.partner_pushes.forEach((p) => have.add(String(p.board_id)));
    if (needBoards.every((b) => have.has(b))) continue; // fully pushed already
    const r = await autosendForLead(sb, l.id, cfg);
    if (r.fired) { fired += r.fired; touched++; }
    if (touched >= limit) break;
  }
  return { fired, leads: touched };
}
