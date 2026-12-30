'use client';

import { useState, useRef } from 'react';
import { supabase } from '@/lib/supabase';

// Cache the partner board list across all cards. Only cache a NON-EMPTY result,
// so a failed/empty fetch retries on the next open instead of sticking.
let boardsCache = null;
function loadBoards() {
  if (boardsCache && boardsCache.length) return Promise.resolve(boardsCache);
  return fetch('/api/monday/boards')
    .then((r) => r.json())
    .then((d) => {
      const b = d.boards || [];
      if (b.length) boardsCache = b;
      return b;
    })
    .catch(() => []);
}

/**
 * Partner push. Compose one note, pick the partner(s), and send. Partners are
 * not connected, so you can send a different note to each on the same property:
 * send to one, rewrite, send to the next. The composer stays open for that. Each
 * push remembers the exact note that partner received.
 */
export default function MondayPushButton({ lead, onToast, compact = false, unread = 0 }) {
  const [boards, setBoards] = useState(boardsCache || []);
  const [loading, setLoading] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [expanded, setExpanded] = useState(false); // big editor vs normal
  const [selectedBoards, setSelectedBoards] = useState(() => new Set());
  const [pushingMany, setPushingMany] = useState(false);
  const [generating, setGenerating] = useState(false);

  const [summary, setSummary] = useState(lead.partner_summary || '');
  const [coords, setCoords] = useState(lead.partner_coordinates || '');

  // Extra files (a new map, a survey, any doc) to push onto the partner's item.
  // These attach on both a first push and a follow-up update, so you can send an
  // updated map or a document to a partner anytime.
  const [attachments, setAttachments] = useState([]); // { name, url }
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const fileRef = useRef(null);

  // "Push as a new lead": recreate a fresh item on the partner board instead of
  // updating the prior one. For when the partner deleted the lead, or you just
  // want a clean push (map + columns + note all fresh).
  const [forceNew, setForceNew] = useState(false);

  const handleAttach = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploadingFiles(true);
    try {
      const added = [];
      for (const file of files) {
        const safe = file.name.replace(/[^\w.\-]+/g, '_');
        const path = `${lead.id}/attach/${Date.now()}-${safe}`;
        const { error } = await supabase.storage.from('lead-maps').upload(path, file, { cacheControl: '3600', upsert: true });
        if (error) throw error;
        const { data } = supabase.storage.from('lead-maps').getPublicUrl(path);
        added.push({ name: file.name, url: data?.publicUrl });
      }
      setAttachments((prev) => [...prev, ...added]);
    } catch (e) {
      onToast && onToast('Attach failed: ' + (e?.message || e), 'error');
    } finally {
      setUploadingFiles(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const removeAttachment = (url) => setAttachments((prev) => prev.filter((a) => a.url !== url));

  // Partners this lead has already been sent to (from the lead, plus any sent now).
  const [sent, setSent] = useState(Array.isArray(lead.partner_pushes) ? lead.partner_pushes : []);
  const sentIds = new Set(sent.map((p) => String(p.board_id)));
  const whySelling = (lead.form_data?.whySelling || '').trim();

  // Partner conversations: our sends + partner replies pulled from Monday, one
  // collapsible box per partner, with per-partner unread.
  const [thread, setThread] = useState([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [unreadByBoard, setUnreadByBoard] = useState({});
  const [expandedBoard, setExpandedBoard] = useState(null);
  const fmtTs = (iso) => {
    try { return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
    catch { return ''; }
  };
  const loadThread = async (sync = true) => {
    setThreadLoading(true);
    try {
      const r = await fetch(`/api/monday/thread?leadId=${encodeURIComponent(lead.id)}${sync ? '' : '&sync=0'}`);
      const j = await r.json();
      if (j.ok) { setThread(Array.isArray(j.messages) ? j.messages : []); setUnreadByBoard(j.unreadByBoard || {}); }
    } catch { /* leave as-is */ }
    finally { setThreadLoading(false); }
  };
  // Reply composer (post a comment back to the partner's Monday item, @ people).
  const [replyText, setReplyText] = useState('');
  const [replyMentions, setReplyMentions] = useState(() => new Set());
  const [posting, setPosting] = useState(false);
  const toggleMention = (uid) => setReplyMentions((s) => { const n = new Set(s); const k = String(uid); n.has(k) ? n.delete(k) : n.add(k); return n; });

  // Expand a partner's box and clear that partner's unread dot (mark read).
  const openPartner = async (boardId) => {
    const bid = String(boardId);
    setExpandedBoard((cur) => (cur === bid ? null : bid));
    setReplyText(''); setReplyMentions(new Set()); // fresh composer per partner
    if (unreadByBoard[bid]) {
      setUnreadByBoard((m) => { const n = { ...m }; delete n[bid]; return n; });
      try { await fetch('/api/monday/thread', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: lead.id, boardId: bid }) }); } catch { /* ignore */ }
    }
  };

  // Post a comment to a partner's Monday item (optionally @mentioning people).
  const postComment = async (boardId, boardName) => {
    if (!replyText.trim() && replyMentions.size === 0) return;
    setPosting(true);
    try {
      const r = await fetch('/api/monday/comment', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId: lead.id, boardId, body: replyText.trim(), mentionUserIds: [...replyMentions] }),
      });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || 'Failed');
      setReplyText(''); setReplyMentions(new Set());
      onToast && onToast(`Comment posted to ${boardName || 'partner'}${j.mentioned?.length ? ` · @${j.mentioned.join(', @')}` : ''}`, 'success');
      loadThread(false);
    } catch (e) { onToast && onToast('Comment failed: ' + (e?.message || e), 'error'); }
    finally { setPosting(false); }
  };

  // Delete a push: remove the item from the partner's Monday board AND clear our
  // local records, so the board frees up and the rep can push a clean one. Two
  // clicks (the button arms, then confirms) to avoid an accidental delete.
  const [confirmDelBoard, setConfirmDelBoard] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const deletePush = async (boardId, boardName) => {
    const bid = String(boardId);
    if (confirmDelBoard !== bid) { setConfirmDelBoard(bid); return; }
    setDeleting(true);
    try {
      const r = await fetch('/api/monday/delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId: lead.id, boardId: bid }),
      });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || 'Failed');
      // Drop it from local state so the box disappears and the board returns to
      // the "SEND TO" list for a fresh push.
      setSent((s) => s.filter((p) => String(p.board_id) !== bid));
      setThread((t) => t.filter((m) => String(m.board_id) !== bid));
      setExpandedBoard((cur) => (cur === bid ? null : cur));
      setConfirmDelBoard(null);
      onToast && onToast(`Deleted from ${boardName || 'partner'}'s Monday${j.mondayDeleted ? '' : ' (local only; was already gone on Monday)'}. You can push a fresh one now.`, 'success');
    } catch (e) { onToast && onToast('Delete failed: ' + (e?.message || e), 'error'); }
    finally { setDeleting(false); }
  };

  const toggleBoard = (id) => setSelectedBoards((s) => {
    const n = new Set(s); const k = String(id);
    n.has(k) ? n.delete(k) : n.add(k);
    return n;
  });

  // Open the composer. Optionally preload a note (e.g. Edit/resend) and
  // preselect a partner. Loads the board list on first open.
  const openComposer = async (preloadNote, preselectBoardId) => {
    if (typeof preloadNote === 'string') setSummary(preloadNote);
    setSelectedBoards(preselectBoardId ? new Set([String(preselectBoardId)]) : new Set());
    setComposerOpen(true);
    if (sent.length > 0) loadThread(true); // only leads already pushed have a thread
    if (boards.length === 0) {
      setLoading(true);
      const b = await loadBoards();
      setBoards(b);
      setLoading(false);
    }
  };

  const closeComposer = () => { setComposerOpen(false); setExpanded(false); };

  // Two modes, decided by whether the box already has your own writing:
  //  - empty box  -> compile the note from the logged notes/texts (grounded)
  //  - your text  -> just clean up your writing, add nothing new
  const generateSummary = async () => {
    setGenerating(true);
    try {
      const res = await fetch('/api/ai/partner-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId: lead.id, draft: summary }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not generate');
      setSummary(data.summary);
      onToast && onToast(data.mode === 'polish' ? 'Cleaned up your note.' : 'Note drafted from your logs. Review it, then send.', 'success');
    } catch (e) {
      onToast && onToast('Generate failed: ' + (e?.message || e), 'error');
    } finally {
      setGenerating(false);
    }
  };

  // Put the seller's reason for selling on TOP of the note.
  const addSellingReason = () => {
    if (!whySelling) return;
    setSummary((cur) => {
      const body = (cur || '').trim();
      if (body.includes(whySelling)) return cur;
      return `Reason for selling: ${whySelling}${body ? `\n\n${body}` : ''}`;
    });
  };

  // Push the current note to every ticked board (endpoint takes one board), then
  // report a combined result. Keep the composer open so a different note can go
  // to the next partner.
  const send = async () => {
    const targets = boards.filter((b) => selectedBoards.has(String(b.id)));
    if (!targets.length) return; // the note is optional — a partner can be pushed without one
    // GUARDRAIL: a note NEVER goes to a partner without explicit approval of the
    // exact text. The composer can pre-fill a saved / AI-generated summary, so a
    // note could otherwise ride out on a send nobody meant to attach it to.
    // (Jordan 2026-12-30: "unless we approve or type a note, we can't let it send
    // a note.") Pushing the lead with NO note skips this entirely.
    const note = summary.trim();
    if (note) {
      const who = targets.map((b) => b.name).join(', ');
      const ok = typeof window !== 'undefined' && window.confirm(
        `Send this note to ${who}?\n\n"${note}"\n\nThe partner(s) will see this exact text. Cancel to go back and clear or edit it.`
      );
      if (!ok) return;
    }
    setPushingMany(true);
    const newNames = [];
    const updatedNames = [];
    const failNames = [];
    let latestPushes = null;
    for (const board of targets) {
      try {
        // Timeout so a slow/hung Monday push can never freeze the button forever.
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 90000);
        let res, data;
        try {
          res = await fetch('/api/monday/push', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ leadId: lead.id, boardId: board.id, summary: summary.trim(), coordinates: coords.trim(), attachments, forceNew }),
            signal: ctl.signal,
          });
          data = await res.json();
        } finally { clearTimeout(to); }
        if (!res.ok || !data.ok) throw new Error(data.error || 'Push failed');
        if (Array.isArray(data.partner_pushes)) latestPushes = data.partner_pushes;
        else latestPushes = [...(latestPushes || sent).filter((p) => String(p.board_id) !== String(board.id)), { board_id: board.id, board_name: board.name, note: summary.trim() }];
        (data.updatedExisting ? updatedNames : newNames).push(board.name);
      } catch (err) {
        failNames.push(board.name);
        console.warn('[monday push]', board.name, err?.name === 'AbortError' ? 'timed out' : err?.message);
      }
    }
    if (latestPushes) setSent(latestPushes);
    loadThread(false); // show the sends we just logged
    setSelectedBoards(new Set());
    setAttachments([]);
    setForceNew(false);
    setPushingMany(false);
    const attachNote = attachments.length ? ` (+${attachments.length} file${attachments.length > 1 ? 's' : ''})` : '';
    const okBits = [];
    if (newNames.length) okBits.push(`${forceNew ? 'Pushed as new to' : 'Sent to'} ${newNames.join(', ')} with the map${attachNote}`);
    if (updatedNames.length) okBits.push(`Posted an update to ${updatedNames.join(', ')}${attachNote}`);
    if (okBits.length && !failNames.length) onToast && onToast(okBits.join('. '), 'success');
    else if (okBits.length && failNames.length) onToast && onToast(`${okBits.join('. ')}. Failed: ${failNames.join(', ')}`, 'error');
    else onToast && onToast(`Push failed: ${failNames.join(', ')}`, 'error');
  };

  // Group thread messages per partner, and build the partner box list (every
  // board this lead was pushed to, plus any board that has thread messages).
  const threadByBoard = {};
  thread.forEach((m) => { const b = String(m.board_id); (threadByBoard[b] = threadByBoard[b] || []).push(m); });
  const partnerList = (() => {
    const map = new Map();
    sent.forEach((p) => map.set(String(p.board_id), { board_id: String(p.board_id), board_name: p.board_name, note: p.note, pushed_at: p.pushed_at }));
    Object.keys(threadByBoard).forEach((bid) => {
      if (!map.has(bid)) { const first = threadByBoard[bid][0]; map.set(bid, { board_id: bid, board_name: first.board_name, note: null, pushed_at: first.created_at }); }
    });
    return [...map.values()];
  })();

  return (
    <div className={compact ? 'relative inline-block' : 'relative'} onClick={(e) => e.stopPropagation()}>
      {compact ? (
        /* Small card-action button, with a badge for how many partners it's gone to. */
        <button
          type="button"
          onClick={() => openComposer()}
          title={sent.length ? `Sent to ${sent.length} partner${sent.length === 1 ? '' : 's'}. Send to more or update.` : 'Push this lead to partners'}
          className="relative px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 text-xs font-medium flex items-center gap-1.5"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
          Partners
          {sent.length > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-indigo-500 text-white text-[10px] font-bold flex items-center justify-center">{sent.length}</span>
          )}
          {unread > 0 && (
            <span className="absolute -top-1.5 -left-1.5 w-3 h-3 rounded-full bg-rose-500 ring-2 ring-slate-900" title={`${unread} new partner repl${unread === 1 ? 'y' : 'ies'}`} />
          )}
        </button>
      ) : (<>
      {/* What each partner already received (notes can differ per partner). */}
      {sent.length > 0 && (
        <div className="mb-2 space-y-1">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Sent to partners</span>
          {sent.map((p) => (
            <div key={p.board_id} className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 px-2.5 py-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-200">
                  <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                  {p.board_name}
                </span>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); openComposer(p.note || summary, p.board_id); }}
                  className="text-[10px] text-indigo-300 hover:text-indigo-100 flex-shrink-0"
                  title="Load this note to edit and resend a tailored version to this partner"
                >
                  Edit / resend
                </button>
              </div>
              {p.note && <p className="mt-1 text-[11px] text-slate-400 whitespace-pre-wrap break-words line-clamp-3">{p.note}</p>}
            </div>
          ))}
        </div>
      )}

      {/* One clear entry point into the compose + send flow. */}
      <button
        type="button"
        onClick={() => openComposer()}
        className="w-full px-3 py-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 text-sm font-medium flex items-center justify-center gap-1.5"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
        {sent.length ? 'Add summary note' : 'Add summary note'}
      </button>
      </>)}

      {composerOpen && (
        <>
          {/* Backdrop */}
          <div className="fixed inset-0 z-40 bg-black/60" onClick={closeComposer} />
          {/* Composer */}
          <div
            className={`fixed z-50 left-1/2 -translate-x-1/2 bg-slate-800 border border-slate-600 rounded-xl shadow-2xl flex flex-col ${expanded ? 'top-4 bottom-4 w-[min(920px,94vw)]' : 'top-1/2 -translate-y-1/2 w-[min(560px,94vw)] max-h-[88vh]'}`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700 flex-shrink-0">
              <span className="text-sm font-semibold text-white">Note to partners</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  title={expanded ? 'Shrink' : 'Expand'}
                  className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-700"
                >
                  {expanded ? (
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 9L4 4m0 0v4m0-4h4m7 5l5-5m0 0v4m0-4h-4m-1 12l5 5m0 0v-4m0 4h-4M9 15l-5 5m0 0v-4m0 4h4" /></svg>
                  ) : (
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" /></svg>
                  )}
                </button>
                <button
                  type="button"
                  onClick={closeComposer}
                  title="Close"
                  className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-700"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
              {/* Partner conversations: one collapsible box per partner this lead
                  was sent to. Click to open its thread (your sends + their Monday
                  replies). A red dot = new replies from that partner. */}
              {partnerList.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">Partner conversations</span>
                    <button type="button" onClick={() => loadThread(true)} disabled={threadLoading} className="text-[10px] text-indigo-300 hover:text-indigo-100 disabled:opacity-50">
                      {threadLoading ? 'Checking…' : '⟳ Check for replies'}
                    </button>
                  </div>
                  {partnerList.map((p) => {
                    const bid = p.board_id;
                    const msgs = (threadByBoard[bid] || []).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
                    const isOpen = expandedBoard === bid;
                    const nUnread = unreadByBoard[bid] || 0;
                    const opened = (msgs.find((m) => m.direction === 'out') || {}).created_at || p.pushed_at;
                    return (
                      <div key={bid} className={`rounded-lg border overflow-hidden ${nUnread > 0 ? 'border-rose-500/50' : 'border-slate-600'} bg-slate-900/40`}>
                        <button type="button" onClick={() => openPartner(bid)} className="w-full flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-800/50 text-left">
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5">
                              <span className="text-[13px] font-semibold text-white truncate">{p.board_name}</span>
                              {nUnread > 0 && <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0">{nUnread}</span>}
                            </span>
                            <span className="block text-[10px] text-slate-400">Opened with {p.board_name} {opened ? `· ${fmtTs(opened)}` : ''}{msgs.length ? ` · ${msgs.length} message${msgs.length > 1 ? 's' : ''}` : ''}</span>
                          </span>
                          <span className="flex items-center gap-2 flex-shrink-0">
                            <span onClick={(e) => { e.stopPropagation(); openComposer(p.note || summary, bid); }} className="text-[10px] text-indigo-300 hover:text-indigo-100 cursor-pointer" title="Edit the note and resend to this partner">Edit / resend</span>
                            <svg className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                          </span>
                        </button>
                        {isOpen && (
                          <div className="px-3 pb-3 pt-1 border-t border-slate-700/60">
                            {msgs.length === 0 ? (
                              <p className="text-[11px] text-slate-500 py-1">{threadLoading ? 'Loading…' : 'No messages logged yet. New sends and their replies will show here.'}</p>
                            ) : (
                              <div className="space-y-2 max-h-56 overflow-y-auto pr-1 pt-1">
                                {msgs.map((m) => {
                                  const out = m.direction === 'out';
                                  return (
                                    <div key={m.id} className={`flex ${out ? 'justify-end' : 'justify-start'}`}>
                                      <div className={`max-w-[85%] rounded-lg px-2.5 py-1.5 ${out ? 'bg-indigo-600/25 border border-indigo-500/30' : 'bg-slate-700/50 border border-slate-600'}`}>
                                        <div className={`text-[9px] font-semibold uppercase tracking-wide mb-0.5 ${out ? 'text-indigo-300' : 'text-emerald-300'}`}>
                                          {out ? 'You' : (m.creator_name || 'Partner')}
                                          <span className="text-slate-500 font-normal normal-case ml-1.5">{fmtTs(m.created_at)}</span>
                                        </div>
                                        {m.tagged ? (
                                          <div className="flex flex-wrap items-center gap-1 mb-1">
                                            <span className="text-[9px] text-slate-500 normal-case">Tagged:</span>
                                            {String(m.tagged).split(',').map((nm) => nm.trim()).filter(Boolean).map((nm, i) => (
                                              <span key={i} className="text-[9px] px-1 py-px rounded bg-indigo-500/20 border border-indigo-500/30 text-indigo-200">@{nm}</span>
                                            ))}
                                          </div>
                                        ) : null}
                                        {m.image_url ? (
                                          <a href={m.image_url} target="_blank" rel="noreferrer" className="block mb-1">
                                            <img src={m.image_url} alt="Parcel map sent" className="rounded-md border border-indigo-500/30 max-h-40 w-auto" loading="lazy" />
                                          </a>
                                        ) : null}
                                        {m.body ? (
                                          <p className="text-[11px] text-slate-200 whitespace-pre-wrap break-words">{m.body}</p>
                                        ) : (!m.image_url ? (
                                          <p className="text-[11px] text-slate-200 whitespace-pre-wrap break-words">(no text)</p>
                                        ) : null)}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                            {/* Reply back to this partner on Monday, @ configured people. */}
                            <div className="mt-2 pt-2 border-t border-slate-700/60">
                              {(() => {
                                const people = (boards.find((bb) => String(bb.id) === bid)?.people) || [];
                                return people.length > 0 ? (
                                  <div className="flex flex-wrap items-center gap-1 mb-1.5">
                                    <span className="text-[10px] text-slate-500">Tag:</span>
                                    {people.map((pp) => {
                                      const on = replyMentions.has(String(pp.userId));
                                      return (
                                        <button key={pp.userId} type="button" onClick={() => toggleMention(pp.userId)}
                                          className={`text-[10px] px-1.5 py-0.5 rounded border ${on ? 'bg-indigo-600 border-indigo-400 text-white' : 'bg-slate-800 border-slate-600 text-slate-300 hover:border-slate-500'}`}>
                                          @{pp.name}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ) : null;
                              })()}
                              <div className="flex gap-1.5 items-end">
                                <textarea value={replyText} onChange={(e) => setReplyText(e.target.value)} rows={2}
                                  placeholder={`Comment to ${p.board_name}…`}
                                  className="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-[12px] text-white resize-y focus:outline-none focus:border-indigo-500/60" />
                                <button type="button" disabled={posting || (!replyText.trim() && replyMentions.size === 0)}
                                  onClick={() => postComment(bid, p.board_name)}
                                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold flex-shrink-0">
                                  {posting ? '…' : 'Send'}
                                </button>
                              </div>
                            </div>
                            {/* Delete this push: removes the item from the partner's
                                Monday board and clears it here so you can re-push. */}
                            <div className="mt-2 pt-2 border-t border-slate-700/60 flex items-center justify-between gap-2">
                              {confirmDelBoard === bid ? (
                                <span className="text-[10px] text-rose-300">Remove from {p.board_name}'s Monday and here?</span>
                              ) : (
                                <span className="text-[10px] text-slate-500">Pushed to this partner's Monday board.</span>
                              )}
                              <span className="flex items-center gap-2 flex-shrink-0">
                                {confirmDelBoard === bid && (
                                  <button type="button" onClick={() => setConfirmDelBoard(null)} disabled={deleting}
                                    className="text-[10px] text-slate-400 hover:text-slate-200 disabled:opacity-50">Cancel</button>
                                )}
                                <button type="button" onClick={() => deletePush(bid, p.board_name)} disabled={deleting}
                                  className={`text-[10px] px-2 py-1 rounded border disabled:opacity-50 ${confirmDelBoard === bid ? 'bg-rose-600 border-rose-400 text-white hover:bg-rose-500' : 'border-rose-500/40 text-rose-300 hover:bg-rose-500/10'}`}>
                                  {deleting ? 'Deleting…' : confirmDelBoard === bid ? 'Yes, delete' : 'Delete from Monday'}
                                </button>
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {/* Partner picker */}
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">Send to</span>
                {loading && <div className="text-xs text-slate-400">Loading partners…</div>}
                {!loading && boards.length === 0 && <div className="text-xs text-slate-400">No partner boards found</div>}
                <div className="flex flex-wrap gap-1.5">
                  {boards.map((b) => {
                    const checked = selectedBoards.has(String(b.id));
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => toggleBoard(b.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${checked ? 'bg-indigo-600 border-indigo-400 text-white' : 'bg-slate-900/60 border-slate-600 text-slate-300 hover:border-slate-500'}`}
                      >
                        <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${checked ? 'border-white' : 'border-slate-500'}`}>
                          {checked && <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>}
                        </span>
                        {b.name}
                        {sentIds.has(String(b.id)) && <span className="text-[9px] opacity-70">update</span>}
                      </button>
                    );
                  })}
                </div>
                {/* Reset: push as a brand-new lead (recreate on the partner board). */}
                <label className="mt-2 flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={forceNew} onChange={(e) => setForceNew(e.target.checked)} className="mt-0.5 w-3.5 h-3.5 accent-indigo-500" />
                  <span>Push as a <b className="text-indigo-300">new lead</b> (recreate a fresh item with the map. Use if the partner deleted it, or you want a clean re-push.)</span>
                </label>
              </div>

              {/* Note editor */}
              <div>
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">The note</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={generateSummary}
                      disabled={generating}
                      title={summary.trim() ? 'Clean up and improve what you wrote. Adds nothing new.' : 'Draft the note from this lead’s logged notes and texts'}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-cyan-600/20 hover:bg-cyan-600/40 disabled:opacity-50 text-cyan-300 text-[11px] font-semibold"
                    >
                      <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2l1.9 5.8L20 9.7l-4.7 3.7L16.9 20 12 16.3 7.1 20l1.6-6.6L4 9.7l6.1-1.9L12 2z" /></svg>
                      {generating ? 'Writing…' : summary.trim() ? 'Clean up' : 'Generate'}
                    </button>
                    {whySelling && (
                      <button
                        type="button"
                        onClick={addSellingReason}
                        title="Put the seller's reason for selling on top of the note"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-700/70 hover:bg-slate-600 text-slate-200 text-[11px] font-semibold"
                      >
                        + Selling reason
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  rows={expanded ? 16 : 7}
                  placeholder="Write or paste the note, or hit Generate. This is what the partner sees."
                  className="w-full resize-none bg-slate-900/70 border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500/60"
                />
              </div>

              {/* Coordinates (optional) */}
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">Coordinates (optional)</span>
                <input
                  value={coords}
                  onChange={(e) => setCoords(e.target.value)}
                  placeholder="e.g. 30.2672, -97.7431"
                  className="w-full bg-slate-900/70 border border-slate-700 rounded-md px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500/60"
                />
              </div>

              {/* Attachments: push a new map or any document to the partner's item. */}
              <div>
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Attachments (map, docs)</span>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploadingFiles}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-700/70 hover:bg-slate-600 disabled:opacity-50 text-slate-200 text-[11px] font-semibold"
                  >
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" /></svg>
                    {uploadingFiles ? 'Uploading…' : 'Attach file(s)'}
                  </button>
                  <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => handleAttach(e.target.files)} />
                </div>
                {attachments.length === 0 ? (
                  <p className="text-[11px] text-slate-500">Attach a new map or a document to send to the partner. Works on a first push or an update.</p>
                ) : (
                  <div className="space-y-1">
                    {attachments.map((a) => (
                      <div key={a.url} className="flex items-center justify-between gap-2 bg-slate-900/60 border border-slate-700 rounded-md px-2.5 py-1.5">
                        <span className="text-[11px] text-slate-200 truncate">{a.name}</span>
                        <button type="button" onClick={() => removeAttachment(a.url)} className="text-slate-400 hover:text-red-400 text-xs flex-shrink-0">Remove</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer: send */}
            <div className="px-4 py-3 border-t border-slate-700 flex-shrink-0 flex items-center gap-2">
              <button
                type="button"
                onClick={closeComposer}
                className="px-3 py-2 rounded-md text-slate-300 hover:bg-slate-700 text-sm font-medium"
              >
                Close
              </button>
              <button
                type="button"
                onClick={send}
                disabled={selectedBoards.size === 0 || pushingMany}
                className="flex-1 px-3 py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold"
              >
                {pushingMany
                  ? 'Sending…'
                  : selectedBoards.size
                    ? `Send to ${selectedBoards.size} ${selectedBoards.size === 1 ? 'partner' : 'partners'}`
                    : 'Pick a partner to send'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
