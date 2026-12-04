import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { pushLeadToBoard } from '@/lib/monday';

// Push a lead to a partner's Monday board: creates the item in the New Leads
// group with the standard columns, plus an update bubble with property notes
// and the parcel map image.
export async function POST(request) {
  try {
    const { leadId, boardId, summary, coordinates, forceNew, attachments } = await request.json();
    if (!leadId || !boardId) {
      return NextResponse.json({ error: 'Missing leadId or boardId' }, { status: 400 });
    }
    const supabase = supabaseAdmin();
    const { data: lead, error } = await supabase.from('leads').select('*').eq('id', leadId).maybeSingle();
    if (error || !lead) return NextResponse.json({ error: 'Lead not found' }, { status: 404 });

    // The summary/coordinates typed on the card take priority over whatever is
    // stored, so a push always sends what the rep sees, even if they didn't Lock.
    if (typeof summary === 'string') lead.partner_summary = summary;
    if (typeof coordinates === 'string') lead.partner_coordinates = coordinates;
    // Best-effort persist so the card stays in sync (ignored if columns missing).
    const persist = {};
    if (typeof summary === 'string') persist.partner_summary = summary;
    if (typeof coordinates === 'string') persist.partner_coordinates = coordinates;
    if (Object.keys(persist).length) await supabase.from('leads').update(persist).eq('id', leadId).then(() => {}, () => {});

    // Pull the lead's notes so the update bubble is a real note summary.
    const { data: notes } = await supabase
      .from('lead_notes')
      .select('content, created_at')
      .eq('lead_id', leadId)
      .order('created_at', { ascending: true });
    lead.notes = notes || [];

    // Has this lead already been pushed to THIS board? If so, we post a
    // follow-up update to the existing item (no duplicate item, no map) instead
    // of creating a new one. Source of truth is the durable table; fall back to
    // the lead's jsonb mirror.
    let existingItemId = null;
    let priorMapUploaded = false;
    try {
      const { data: prior } = await supabase
        .from('partner_pushes')
        .select('item_id, map_uploaded')
        .eq('lead_id', leadId).eq('board_id', String(boardId))
        .maybeSingle();
      if (prior?.item_id) { existingItemId = String(prior.item_id); priorMapUploaded = !!prior.map_uploaded; }
    } catch { /* table may not exist; jsonb fallback below */ }
    if (!existingItemId && Array.isArray(lead.partner_pushes)) {
      const mirror = lead.partner_pushes.find((p) => String(p.board_id) === String(boardId));
      if (mirror?.item_id) { existingItemId = String(mirror.item_id); priorMapUploaded = !!mirror.map_uploaded; }
    }

    const cleanAttachments = Array.isArray(attachments)
      ? attachments.filter((a) => a && a.url).map((a) => ({ url: String(a.url), filename: a.name || a.filename || 'attachment' }))
      : [];
    const result = await pushLeadToBoard(boardId, lead, { existingItemId, priorMapUploaded, forceNew: !!forceNew, attachments: cleanAttachments });

    // Record this push. The durable, append-only partner_pushes TABLE is the
    // source of truth (one row per lead+board, upserted on re-push) so the
    // history can never be clobbered by a lead-row update or lost-update race.
    const pushedAt = new Date().toISOString();
    // The exact note this partner received, so the card can show what went to
    // whom (partners are not connected, so notes can differ per partner).
    const noteSent = typeof summary === 'string' ? summary : (lead.partner_summary || '');
    // Sticky: once a map has reached this board it stays "uploaded", so a later
    // text-only update never re-triggers the map on the next push.
    const mapUploadedEver = priorMapUploaded || !!result.mapUploaded;
    const entry = {
      board_id: String(boardId),
      board_name: result.board,
      item_id: String(result.itemId),
      pushed_at: pushedAt,
      note: noteSent || null,
      tagged: result.tagged || null,
      map_uploaded: mapUploadedEver,
      tag_in_bubble: !!result.tagInBubble,
      notified: result.notified || 0,
      warnings: result.warnings || [],
    };
    let tableOk = false;
    try {
      const { error: upErr } = await supabase
        .from('partner_pushes')
        .upsert({
          lead_id: leadId,
          board_id: String(boardId),
          board_name: result.board,
          item_id: String(result.itemId),
          note: noteSent || null,
          tagged: result.tagged || null,
          map_uploaded: mapUploadedEver,
          tag_in_bubble: !!result.tagInBubble,
          notified: result.notified || 0,
          warnings: result.warnings || [],
          pushed_at: pushedAt,
        }, { onConflict: 'lead_id,board_id' });
      tableOk = !upErr;
    } catch { /* table may not be migrated yet; jsonb mirror below still works */ }

    // Mirror to the lead.partner_pushes jsonb too (belt and suspenders, and so
    // pre-migration installs still track). Read fresh prior to merge.
    const prior = Array.isArray(lead.partner_pushes) ? lead.partner_pushes : [];
    const partner_pushes = [...prior.filter((p) => String(p.board_id) !== String(boardId)), entry];
    await supabase.from('leads').update({ partner_pushes }).eq('id', leadId).then(() => {}, () => {});

    // Append this send to the partner THREAD (append-only history, unlike the
    // upserted partner_pushes row). Best-effort; degrades if table not migrated.
    try {
      // The actual map image that went to this partner (same public URL we
      // uploaded to Monday), so the thread bubble shows the real image like
      // Monday does instead of a "[sent map]" placeholder. Only set it on the
      // send that actually carried the map (first push; sticky after that).
      const sentImageUrl = result.mapUploaded ? (lead.map_image_url || null) : null;
      // Files (PDFs/docs) can't be thumbnailed, so note them in text.
      let outBody = noteSent || '';
      const extras = [];
      if (result.filesUploaded) extras.push(result.filesUploaded + ' file' + (result.filesUploaded > 1 ? 's' : ''));
      if (extras.length) outBody += (outBody ? '\n' : '') + '[sent ' + extras.join(' + ') + ']';
      // Fallback for installs that haven't added the image_url column yet: if we
      // sent a map but have no structured image field, keep the old placeholder.
      const msgRow = {
        lead_id: leadId,
        board_id: String(boardId),
        board_name: result.board,
        direction: 'out',
        body: outBody || null,
        image_url: sentImageUrl,
        tagged: result.tagged || null,
        monday_update_id: result.updateId ? String(result.updateId) : null,
        created_at: pushedAt,
      };
      let ins = await supabase.from('partner_messages').insert(msgRow);
      if (ins.error && /image_url|tagged|column/i.test(ins.error.message || '')) {
        // Columns not migrated yet: retry without them, folding map into text.
        const legacyBody = (outBody ? outBody + (sentImageUrl ? '\n' : '') : '') + (sentImageUrl ? '[sent map]' : '');
        await supabase.from('partner_messages').insert({
          lead_id: leadId,
          board_id: String(boardId),
          board_name: result.board,
          direction: 'out',
          body: legacyBody || null,
          monday_update_id: result.updateId ? String(result.updateId) : null,
          created_at: pushedAt,
        });
      }
    } catch { /* partner_messages not migrated yet */ }

    return NextResponse.json({ ok: true, ...result, partner_pushes, durable: tableOk });
  } catch (err) {
    console.error('[monday push]', err);
    return NextResponse.json({ error: err.message || 'Push failed' }, { status: 500 });
  }
}
