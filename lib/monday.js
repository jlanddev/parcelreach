// Monday.com push: create a lead as an item in a partner board's "New Leads"
// group, fill the standard columns by matching their titles, then post an
// update (the bubble) with the property notes and the parcel map image.
//
// Columns are resolved by TITLE at runtime so this works across every partner
// board without hardcoding column ids per board.

const MONDAY_URL = 'https://api.monday.com/v2';

function token() {
  const t = process.env.MONDAY_API_TOKEN;
  if (!t) throw new Error('MONDAY_API_TOKEN not configured');
  return t;
}

export async function mondayQuery(query, variables = {}) {
  const res = await fetch(MONDAY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: token(), 'API-Version': '2024-01' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error('Monday: ' + JSON.stringify(json.errors));
  return json.data;
}

// The only partner boards we push to. Match by exact board name (case-insensitive).
const ALLOWED_BOARDS = ['ls', 'land exit solutions', 'plg', 'wwlc'];

// Who to @mention (tag) in the update bubble, per board id, a list so a board
// can ping multiple partner contacts. The tag is what notifies the partner.
const BOARD_MENTIONS = {
  '6560911783': [{ userId: 60588779, name: 'D. Browne' }],                                          // LS -> Daniel
  '6560915772': [{ userId: 60686744, name: 'Larry Jarnigo' }, { userId: 61680150, name: 'Brittany Linko' }], // Land Exit Solutions -> Larry + Brittany
  '6560811435': [{ userId: 60629994, name: 'Chris Newton' }, { userId: 60630018, name: 'Spencer Anderson' }], // PLG (Pyramid Properties) -> Chris + Spencer
  '6560808945': [{ userId: 60765276, name: 'Christopher Gibson' }], // WWLC (Wild West Land Company) -> Gibson
};

const escapeHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function listPartnerBoards() {
  const data = await mondayQuery('query { boards(limit:100, state: active) { id name } }');
  return (data.boards || [])
    .filter((b) => ALLOWED_BOARDS.includes((b.name || '').trim().toLowerCase()))
    .map((b) => ({ id: String(b.id), name: b.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Is an item still LIVE on the given board? Partners delete a pushed lead in
// their CRM, but Monday only soft-deletes: the item goes to the recycle bin and
// the API still resolves it by id. So "exists" is not enough. We must confirm
// the item's state is `active` (not deleted/archived) and that it still lives on
// the target board; otherwise it is a ghost and we recreate rather than post an
// update into their trash.
export async function itemIsLive(itemId, boardId) {
  if (!itemId) return false;
  try {
    const data = await mondayQuery('query ($id:[ID!]) { items(ids:$id) { id state board { id } } }', { id: [String(itemId)] });
    const it = data.items && data.items[0];
    if (!it || !it.id) return false;
    if (it.state && it.state !== 'active') return false;            // deleted or archived -> ghost
    if (boardId && it.board?.id && String(it.board.id) !== String(boardId)) return false; // moved off board
    return true;
  } catch { return false; }
}

// Delete a pushed lead from a partner's board. Monday soft-deletes (moves the
// item to the recycle bin), which is what we want: it disappears from the
// partner's board immediately and can be restored by them if needed. Returns
// true if Monday accepted the delete (or the item was already gone).
export async function deleteItem(itemId) {
  if (!itemId) return false;
  try {
    await mondayQuery('mutation ($id: ID!) { delete_item(item_id: $id) { id } }', { id: String(itemId) });
    return true;
  } catch (err) {
    // Already deleted / not found -> treat as success so our records can clear.
    if (/not found|does not exist|doesn't exist|ResourceNotFound/i.test(err.message || '')) return true;
    throw err;
  }
}

// Map each update id -> the item id it lives on. Used to dedupe a lead that was
// pushed twice (a trigger race created two cards): we resolve which card each
// logged update belongs to so we delete the duplicate card, never the keeper.
export async function getUpdateItemIds(updateIds) {
  const ids = (updateIds || []).map(String).filter(Boolean);
  if (!ids.length) return {};
  const data = await mondayQuery('query ($ids:[ID!]) { updates(ids:$ids) { id item { id } } }', { ids });
  const out = {};
  for (const u of (data?.updates || [])) out[String(u.id)] = u?.item?.id ? String(u.item.id) : null;
  return out;
}

// Delete a single update (not the whole card). For the rare case two updates
// landed on the SAME card, we drop the duplicate update and keep the card.
export async function deleteUpdate(updateId) {
  if (!updateId) return false;
  try {
    await mondayQuery('mutation ($id: ID!) { delete_update(id: $id) { id } }', { id: String(updateId) });
    return true;
  } catch (err) {
    if (/not found|does not exist|doesn't exist|ResourceNotFound/i.test(err.message || '')) return true;
    throw err;
  }
}

export async function getBoardMeta(boardId) {
  const data = await mondayQuery(
    'query ($id:[ID!]) { boards(ids:$id) { name groups { id title } columns { id title type } } }',
    { id: [String(boardId)] }
  );
  return data.boards?.[0] || null;
}

const norm = (s) => (s || '').toLowerCase();

// The exact group a lead should land in, per board (matched by title,
// case-insensitive). Explicit so a lead never falls into a reference group.
const BOARD_GROUPS = {
  '6560811435': /working deals/i, // PLG -> Working Deals
};

// Pick the group new leads should land in: the per-board target first, then an
// obvious leads/deals group, then any non-reference/archive group (so we never
// dump a lead into a "Resources" bucket), then the first group as a last resort.
function pickGroup(groups = [], boardId) {
  const pref = BOARD_GROUPS[String(boardId)];
  if (pref) {
    const hit = groups.find((g) => pref.test(g.title));
    if (hit) return hit;
  }
  const bad = /resource|archive|done|complete|template|reference|closed|dead|lost|link|doc|industry|contact|funding|document/i;
  return (
    groups.find((g) => /new lead|lead in|inbound|review/i.test(g.title)) ||
    groups.find((g) => /working deal|deal|offer|active|project|pipeline|prospect/i.test(g.title) && !bad.test(g.title)) ||
    groups.find((g) => !bad.test(g.title)) ||
    groups[0]
  );
}

// Map our lead onto the board's columns by matching column titles. Uses the
// clean, verified fields (top-level address, parcel_id, numeric acreage) NOT the
// seller-typed form junk (form_data.streetAddress / "10-20 Acres" range).
function buildColumnValues(columns, lead) {
  const address = lead.street_address || lead.address || lead.form_data?.streetAddress || '';
  const county = lead.property_county || lead.county || lead.form_data?.propertyCounty || '';
  const acres = lead.acreage || lead.acres || '';
  const apn = lead.parcel_id || lead.form_data?.parcelId || lead.parcel_apn || lead.apn || '';
  const phone = (lead.phone || '').replace(/[^0-9]/g, '');

  const values = {};
  for (const c of columns) {
    const t = norm(c.title);
    if (c.type === 'name' || t === 'subitems') continue;
    let v = null;
    if (t.includes('seller') || (t.includes('name') && !t.includes('board'))) v = lead.name || lead.full_name || '';
    else if (t.includes('phone')) v = phone;
    else if (t.includes('address')) v = address;
    else if (t.includes('apn') || t.includes('parcel')) v = String(apn || '');
    else if (t.includes('acre')) v = acres === '' ? '' : String(acres);
    else if (t.includes('county')) v = county;
    if (v === null || v === '') continue;

    if (c.type === 'phone') values[c.id] = { phone: v, countryShortName: 'US' };
    else if (c.type === 'numbers') values[c.id] = String(v).replace(/[^0-9.]/g, '');
    else values[c.id] = String(v);
  }
  return values;
}

// Monday's exact mention markup (an <a> with data-mention-id) so the partner is
// really tagged and notified. Reverse-engineered from existing LS updates.
const MONDAY_ACCOUNT_URL = 'https://landreach.monday.com';
const userSlug = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
function mentionTag(m) {
  return `<a class="user_mention_editor router" href="${MONDAY_ACCOUNT_URL}/users/${m.userId}-${userSlug(m.name)}" data-mention-type="User" data-mention-id="${m.userId}" target="_blank" rel="noopener noreferrer">@${escapeHtml(m.name)}</a>`;
}

export async function createItem(boardId, groupId, itemName, columnValues) {
  const data = await mondayQuery(
    'mutation ($b:ID!,$g:String!,$n:String!,$c:JSON!){ create_item(board_id:$b, group_id:$g, item_name:$n, column_values:$c){ id } }',
    { b: String(boardId), g: groupId, n: itemName, c: JSON.stringify(columnValues) }
  );
  return data.create_item.id;
}

// Explicit bell notification to a user pointing at the item. API-created update
// mentions don't fire notifications on their own, so we send this too.
export async function createNotification(userId, itemId, text) {
  await mondayQuery(
    'mutation ($u:ID!,$t:ID!,$txt:String!){ create_notification(user_id:$u, target_id:$t, text:$txt, target_type:Project){ id } }',
    { u: String(userId), t: String(itemId), txt: text }
  );
}

export async function createUpdate(itemId, body) {
  const data = await mondayQuery(
    'mutation ($i:ID!,$b:String!){ create_update(item_id:$i, body:$b){ id } }',
    { i: String(itemId), b: body }
  );
  return data.create_update.id;
}

// The people you can @mention on a given partner board (from BOARD_MENTIONS).
export function getBoardMentions(boardId) {
  return (BOARD_MENTIONS[String(boardId)] || []).map((m) => ({ userId: m.userId, name: m.name }));
}

// Post a comment (update) to an item with optional @mentions, and fire a bell
// notification to each mentioned user (API mentions alone don't notify). Returns
// the update id so the caller can log it as our own thread message.
export async function postItemComment(itemId, boardId, text, mentionUserIds = []) {
  const people = BOARD_MENTIONS[String(boardId)] || [];
  const wanted = (mentionUserIds || []).map(String);
  const picked = people.filter((m) => wanted.includes(String(m.userId)));
  const tags = picked.map(mentionTag).join(' ');
  const safe = escapeHtml(String(text || '')).replace(/\n/g, '<br>');
  let inner = tags;
  if (safe) inner += (inner ? '<br>' : '') + safe;
  const body = `<p>${inner || escapeHtml(String(text || ''))}</p>`;
  let updateId;
  try {
    updateId = await createUpdate(itemId, body);
  } catch {
    // Fall back to plain text if the mention HTML is rejected.
    const plain = (picked.map((m) => '@' + m.name).join(' ') + (text ? `\n${text}` : '')).trim();
    updateId = await createUpdate(itemId, plain || String(text || ''));
  }
  let notified = 0;
  for (const m of picked) {
    try { await createNotification(m.userId, itemId, 'New comment from ParcelReach'); notified++; } catch { /* ignore */ }
  }
  return { updateId, mentioned: picked.map((m) => m.name), notified };
}

// Upload an image (from a URL) to an update as a file, per Monday's file endpoint.
export async function addFileToUpdate(updateId, fileUrl, filename = 'parcel-map.png') {
  const imgRes = await fetch(fileUrl);
  if (!imgRes.ok) throw new Error('Could not fetch map image');
  const blob = await imgRes.blob();
  const form = new FormData();
  form.append('query', `mutation ($file: File!) { add_file_to_update(update_id: ${Number(updateId)}, file: $file) { id } }`);
  form.append('variables[file]', blob, filename);
  const res = await fetch(MONDAY_URL + '/file', { method: 'POST', headers: { Authorization: token() }, body: form });
  const json = await res.json();
  if (json.errors) throw new Error('Monday file: ' + JSON.stringify(json.errors));
  return json.data?.add_file_to_update?.id;
}

// Push a lead to a partner board. Paths:
//  - FIRST push (no existingItemId): create the item + columns + update bubble
//    (the @mention tag + summary) + parcel map image + notification.
//  - FOLLOW-UP (existingItemId given): the partner already has this lead, so we
//    post the new note as an update to that item's thread and ping them. No
//    duplicate item, no columns. The map IS re-sent if the first push never
//    included one (opts.priorMapUploaded === false), e.g. it was pushed before
//    the map was attached.
//  - RECREATE: if the stored item was deleted on the partner's board (or
//    opts.forceNew is set), we fall back to a full first push and the caller
//    repoints item_id to the new item.
// Returns a per-step report so the UI can show exactly what landed.
export async function pushLeadToBoard(boardId, lead, opts = {}) {
  const forceNew = !!opts.forceNew;
  const priorMapUploaded = !!opts.priorMapUploaded;
  let existingItemId = (!forceNew && opts.existingItemId) ? String(opts.existingItemId) : null;

  const meta = await getBoardMeta(boardId);
  if (!meta) throw new Error('Board not found');

  // If we think this lead already lives on the board, make sure it is actually
  // LIVE there (not sitting in the partner's recycle bin or moved off the board).
  // A ghost means we recreate instead of updating into their trash.
  let recreated = false;
  if (existingItemId && !(await itemIsLive(existingItemId, boardId))) {
    existingItemId = null;
    recreated = true;
  }
  const isUpdate = !!existingItemId;

  const itemName = lead.name || lead.full_name || 'New Lead';
  const mentions = BOARD_MENTIONS[String(boardId)] || [];
  const tags = mentions.map(mentionTag).join(' ');
  const tagged = mentions.map((m) => m.name).join(', ') || null;
  const warnings = [];

  // The partner summary (composed on the card in the Partners tab) is the ONLY
  // note text we push, so internal notes never leak.
  const summary = (lead.partner_summary || '').trim();
  const summaryHtml = summary ? escapeHtml(summary).replace(/\n/g, '<br>') : '';
  const coords = (lead.partner_coordinates || '').trim();
  const coordsHtml = coords ? `Coordinates: ${escapeHtml(coords)}` : '';

  // Resolve the item: reuse the existing one on a follow-up, else create it.
  let itemId;
  let group = null;
  if (isUpdate) {
    itemId = existingItemId;
  } else {
    group = pickGroup(meta.groups, boardId);
    if (!group) throw new Error('No group on board');
    const columnValues = buildColumnValues(meta.columns, lead);
    itemId = await createItem(boardId, group.id, itemName, columnValues);
  }

  // Default line differs so a follow-up does not read as a brand new lead.
  const defaultLine = isUpdate ? 'Update from ParcelReach' : 'New lead from ParcelReach';

  // 1) The update bubble carrying the @mention tag (+ summary). If Monday
  // rejects the mention HTML for any reason, retry with a plain-text body.
  let updateId = null;
  let updatePosted = false;
  let tagInBubble = false;
  let inner = tags;
  if (summaryHtml) inner += (inner ? '<br>' : '') + summaryHtml;
  if (coordsHtml) inner += (inner ? '<br>' : '') + coordsHtml;
  const tagBody = `<p>${inner || defaultLine}</p>`;
  try {
    updateId = await createUpdate(itemId, tagBody);
    updatePosted = true;
    tagInBubble = !!tags;
  } catch (e) {
    warnings.push('tag bubble failed: ' + (e?.message || e));
    try {
      const lead_line = tagged ? `${defaultLine} (for ${tagged})` : defaultLine;
      let plain = lead_line;
      if (summary) plain += `\n${summary}`;
      if (coords) plain += `\nCoordinates: ${coords}`;
      updateId = await createUpdate(itemId, plain);
      updatePosted = true;
    } catch (e2) {
      warnings.push('plain update failed: ' + (e2?.message || e2));
    }
  }

  // 2) The parcel map image. Sent on a first push/recreate, and ALSO on a
  // follow-up when the first push never carried a map (priorMapUploaded false),
  // which is the "pushed before I attached the map" case. Skipped on a
  // follow-up only when the map already went over.
  const sendMap = !!lead.map_image_url && !!updateId && (!isUpdate || !priorMapUploaded);
  let mapUploaded = false;
  if (sendMap) {
    try { await addFileToUpdate(updateId, lead.map_image_url); mapUploaded = true; }
    catch (e) { warnings.push('map upload failed: ' + (e?.message || e)); }
  } else if (!lead.map_image_url && !isUpdate) {
    warnings.push('no map on this lead to push');
  }

  // 2b) Extra attachments the rep added (a new map, a survey, any doc). These go
  // on BOTH a first push and a follow-up, so a partner can be sent an updated
  // map or a document at any point in the deal.
  let filesUploaded = 0;
  const attachments = Array.isArray(opts.attachments) ? opts.attachments : [];
  if (updateId && attachments.length) {
    for (const a of attachments) {
      if (!a?.url) continue;
      try { await addFileToUpdate(updateId, a.url, a.filename || 'attachment'); filesUploaded++; }
      catch (e) { warnings.push(`attachment "${a.filename || a.url}" failed: ` + (e?.message || e)); }
    }
  }

  // 3) Explicit bell notification so each partner actually gets pinged (API
  // update mentions alone do not fire a notification).
  let notified = 0;
  const notifyText = isUpdate ? `Update from ParcelReach: ${itemName}` : `New lead from ParcelReach: ${itemName}`;
  for (const m of mentions) {
    try { await createNotification(m.userId, itemId, notifyText); notified++; }
    catch (e) { warnings.push(`notify ${m.name} failed: ` + (e?.message || e)); }
  }

  // 4) Verify against the board itself: read the item back and confirm the
  // update (and its file) actually persisted. This catches the case where the
  // mutation returned ok but nothing shows on the partner's board.
  let verifiedUpdates = null;
  try {
    const check = await mondayQuery(
      'query ($id:[ID!]) { items(ids:$id) { updates { id assets { id } } } }',
      { id: [String(itemId)] }
    );
    const ups = check.items?.[0]?.updates || [];
    verifiedUpdates = ups.length;
    if (ups.length === 0) warnings.push('verify: no update is on the item after push');
    else if (sendMap && !ups.some((u) => (u.assets || []).length)) warnings.push('verify: update has no file attached');
  } catch (e) {
    warnings.push('verify failed: ' + (e?.message || e));
  }

  return { itemId, updateId, board: meta.name, group: group?.title || null, updatedExisting: isUpdate, recreated, updatePosted, tagInBubble, mapUploaded, filesUploaded, tagged, notified, verifiedUpdates, warnings };
}

// Read the comment/update bubbles on a Monday item (newest Monday returns first).
// Used to pull partner replies back into the lead's partner thread.
// IMPORTANT: partners reply in TWO ways and we must catch both. Some (Land Exit's
// Larry/Brittany) post a fresh TOP-LEVEL update; others (LS's D. Browne) REPLY
// inside our own @-mention update thread. Those nested replies live under
// updates{replies{...}}, so we flatten them in alongside the top-level updates.
// Each reply has its own id (distinct from the parent update's id), so the
// caller's dedup-by-monday_update_id still works and our own sends (stored with
// their update id) are never re-imported.
export async function readItemUpdates(itemId) {
  try {
    const data = await mondayQuery(
      'query ($id:[ID!]) { items(ids:$id) { updates(limit:100) { id text_body body created_at creator { id name } replies { id text_body body created_at creator { id name } } } } }',
      { id: [String(itemId)] }
    );
    const updates = data.items?.[0]?.updates || [];
    const flat = [];
    for (const u of updates) {
      flat.push(u);
      for (const r of (u.replies || [])) flat.push(r);
    }
    return flat;
  } catch {
    return [];
  }
}
