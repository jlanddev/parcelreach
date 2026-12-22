'use client';

import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import TourSequenceEditor from '@/components/TourSequenceEditor';
import AgentsManager from '@/components/AgentsManager';
import TourBooker from '@/components/TourBooker';

// Dispo Center: the BUYER side. Buyers are real `leads` rows (source =
// 'dispo-buyer'), so each one renders with the EXACT same lead card as the
// seller board (renderCard, passed from LandApp) and every function works and
// persists. They're walled off from the seller pipeline/Google at the fetch
// layer. This component adds the property tabs, the buyer STAGE tabs
// (Tour Booked -> Confirmed -> Info Packet Sent -> Offer Received -> Won, plus
// Follow-Up and Dispo Archive), search, and the grid.

const propOf = (b) => b?.form_data?.property || null;
const propKey = (p) => (p?.slug || p?.title || '').toLowerCase().trim();

// Fallback stages if the parent didn't pass them (keeps the board working alone).
const DEFAULT_STAGES = [
  { value: 'NEW', label: 'New Inquiry' },
  { value: 'TOUR_BOOKED', label: 'Tour Booked' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'INFO_PACKET_SENT', label: 'Info Packet Sent' },
  { value: 'OFFER_RECEIVED', label: 'Offer Received' },
  { value: 'WON', label: 'Won' },
  { value: 'FOLLOW_UP', label: 'Follow-Up' },
  { value: 'DISPO_ARCHIVE', label: 'Dispo Archive' },
];

export default function DispoCenter({ buyers = [], renderCard, onReload, stages, isFromFacebook, onSetStage, onOpenLead, onCancelTour, seen, onSeenChange, prop, onPropChange, search: searchProp, onSearchChange }) {
  // Property tab + search can be controlled by the parent (so they persist in the
  // URL); fall back to local state when not wired.
  const [localProp, setLocalProp] = useState('__all__');
  const [localSearch, setLocalSearch] = useState('');
  const activeProp = prop !== undefined ? prop : localProp;
  const setActiveProp = onPropChange || setLocalProp;
  const search = searchProp !== undefined ? searchProp : localSearch;
  const setSearch = onSearchChange || setLocalSearch;
  const [activeStage, setActiveStage] = useState('__all__');
  const [sort, setSort] = useState('newest');
  const [adding, setAdding] = useState(false);
  const [texting, setTexting] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [checked, setChecked] = useState({});      // lead id -> true (which flagged buyers to archive)
  const [confirming, setConfirming] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [showSeq, setShowSeq] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [tourCalMonth, setTourCalMonth] = useState(() => new Date()); // property tour calendar
  const [tourCalDay, setTourCalDay] = useState(null);   // selected day in the tour calendar (key 'YYYY-M-D')
  const [reschedLead, setReschedLead] = useState(null); // buyer whose tour we're moving on the calendar
  // "New since you last looked" for buyer replies: a seen map (buyerId -> the
  // last_contact_at they've already acknowledged). A reply hides once seen; a
  // NEWER reply from the same buyer re-surfaces. Mirrors the PPC Inflow tab-seen
  // behavior. The parent (LandApp) owns this so the Dispo tab's red dot stays in
  // sync; we fall back to internal state + localStorage when used standalone.
  const [seenInternal, setSeenInternal] = useState({});
  useEffect(() => { if (seen !== undefined) return; try { const r = localStorage.getItem('dispo_needs_seen'); if (r) setSeenInternal(JSON.parse(r) || {}); } catch {} }, [seen]);
  const seenReplies = seen !== undefined ? seen : seenInternal;
  const markRepliesSeen = (ids) => {
    const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
    if (!list.length) return;
    const next = { ...seenReplies };
    list.forEach((id) => { const b = buyers.find((x) => x.id === id); next[id] = (b && b.last_contact_at) || new Date().toISOString(); });
    try { localStorage.setItem('dispo_needs_seen', JSON.stringify(next)); } catch {}
    if (onSeenChange) onSeenChange(next); else setSeenInternal(next);
  };

  const STAGES = (stages && stages.length) ? stages : DEFAULT_STAGES;
  const STAGE_VALUES = STAGES.map((s) => s.value);
  const stageLabel = (v) => STAGES.find((s) => s.value === v)?.label || v;
  const fromFb = typeof isFromFacebook === 'function' ? isFromFacebook : () => true;

  // Which stage bucket a buyer sits in. Unknown/legacy terminal statuses fold
  // into Dispo Archive; anything else early folds into New.
  const stageKey = (b) => {
    const s = String(b?.pipeline_status || b?.status || 'NEW').toUpperCase();
    if (STAGE_VALUES.includes(s)) return s;
    if (['ARCHIVED', 'DEAD', 'LOST', 'NURTURE', 'WE_PASSED'].includes(s)) return 'DISPO_ARCHIVE';
    return 'NEW';
  };

  const isArchived = (b) => stageKey(b) === 'DISPO_ARCHIVE';

  // Property tabs from each buyer's interested property. Archived buyers are kept
  // out of the working counts (they live only under the Dispo Archive stage tab),
  // so pressing "Archive non-Facebook" visibly shrinks the board.
  const propIndex = {};
  let noProp = 0;
  buyers.forEach((b) => {
    if (isArchived(b)) return;
    const p = propOf(b);
    const k = propKey(p);
    if (!k) { noProp++; return; }
    if (!propIndex[k]) propIndex[k] = { label: p.title || p.slug, count: 0 };
    propIndex[k].count++;
  });
  const propList = Object.entries(propIndex).sort((a, b) => b[1].count - a[1].count);

  const inProp = (b) => {
    if (activeProp === '__all__') return true;
    if (activeProp === '__none__') return !propKey(propOf(b));
    return propKey(propOf(b)) === activeProp;
  };
  const q = search.trim().toLowerCase();
  const matchSearch = (b) => {
    if (!q) return true;
    const hay = [b.full_name, b.name, b.phone, b.email, b.city, b.county, b.state].join(' ').toLowerCase();
    return hay.includes(q);
  };

  // Buyers scoped by property + search (stage tabs count against this set).
  const scoped = buyers.filter(inProp).filter(matchSearch);

  // Count per stage for the stage-tab badges.
  const stageCounts = {};
  STAGE_VALUES.forEach((v) => { stageCounts[v] = 0; });
  scoped.forEach((b) => { const k = stageKey(b); stageCounts[k] = (stageCounts[k] || 0) + 1; });

  // "All stages" shows the active board WITHOUT archived leads; the Dispo Archive
  // tab is the only place archived buyers appear.
  const inStage = (b) => activeStage === '__all__' ? !isArchived(b) : stageKey(b) === activeStage;
  const activeCount = scoped.filter((b) => !isArchived(b)).length;

  const visible = scoped.filter(inStage).sort((a, b) => {
    const ta = new Date(a.last_activity_at || a.created_at || 0).getTime();
    const tb = new Date(b.last_activity_at || b.created_at || 0).getTime();
    return sort === 'oldest' ? ta - tb : tb - ta;
  });

  // Buyers not confirmed from Facebook, still active: candidates for the Dispo
  // Archive. We NEVER archive these blind. Each is shown with the reason it's
  // flagged, and only the ones that get checked are archived.
  const trackingOf = (b) => {
    const t = b?.form_data?.tracking;
    return (t && typeof t === 'object' && !Array.isArray(t)) ? t : null;
  };
  // Why a buyer is flagged. A lead with NO tracking at all predates the Facebook
  // tracking fix: we can't say it wasn't an ad, so it's "unknown", not "not
  // Facebook", and should not be archived on a hunch.
  const flagReason = (b) => {
    const t = trackingOf(b);
    if (!t || Object.keys(t).length === 0) return { label: 'Source unknown (before tracking fix)', tone: 'unknown' };
    const src = String(t.utm_source || '').trim();
    if (src) return { label: `Source: ${src} (not Facebook)`, tone: 'other' };
    return { label: 'No Facebook click or UTM on their visit', tone: 'nofb' };
  };
  // Dismissed = Jordan reviewed it and chose to keep it (not archive). Durable flag
  // in form_data so it NEVER flags again - "Clear"/"Hide" used to forget on reload.
  const isDismissed = (b) => b?.form_data?.archive_review_dismissed === true;
  const flagged = scoped.filter((b) => !fromFb(b) && !isArchived(b) && !isDismissed(b));
  const checkedIds = flagged.filter((b) => checked[b.id]).map((b) => b.id);

  // Mark flagged buyers as reviewed-and-kept so the banner clears for good.
  const dismissFlags = async (ids) => {
    const list = (ids || []).filter(Boolean);
    if (!list.length) return;
    setDismissing(true);
    try {
      for (const id of list) {
        const b = buyers.find((x) => x.id === id);
        const fd = { ...(b?.form_data || {}), archive_review_dismissed: true, archive_review_dismissed_at: new Date().toISOString() };
        await supabase.from('leads').update({ form_data: fd }).eq('id', id);
      }
    } finally {
      setDismissing(false);
      setChecked({});
      setReviewOpen(false);
      if (onReload) onReload();
    }
  };

  // Buyers who texted us back and haven't been answered: their last contact is
  // inbound. Surfaced at the top of the tab so a reply never gets missed.
  const needsResponse = scoped.filter((b) => !isArchived(b)
    && String(b.last_contact_dir || '').toLowerCase() === 'inbound'
    && (!seenReplies[b.id] || String(seenReplies[b.id]) < String(b.last_contact_at || '')));

  const archiveSelected = async () => {
    if (!checkedIds.length || !onSetStage) return;
    setArchiving(true);
    try {
      for (const id of checkedIds) await onSetStage(id, 'DISPO_ARCHIVE');
    } finally {
      setArchiving(false);
      setConfirming(false);
      setReviewOpen(false);
      setChecked({});
      if (onReload) onReload();
    }
  };

  const total = buyers.filter((b) => !isArchived(b)).length;
  const headerLabel = activeProp === '__all__' ? 'All Buyers'
    : activeProp === '__none__' ? 'No property'
    : (propIndex[activeProp]?.label || 'Property');

  const tabBtn = (key, label, count, active, onClick) => (
    <button key={key} onClick={onClick}
      className={`px-4 py-3 font-medium border-b-2 transition whitespace-nowrap ${active ? 'border-blue-500 text-blue-400' : 'border-transparent text-slate-400 hover:text-white'}`}>
      {label}{typeof count === 'number' ? ` (${count})` : ''}
    </button>
  );

  const stageChip = (key, label, count, active) => (
    <button key={key} onClick={() => setActiveStage(key)}
      className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition whitespace-nowrap ${
        active ? 'bg-blue-500/20 text-blue-300 border-blue-500/60' : 'bg-slate-800/60 text-slate-300 border-slate-700 hover:border-slate-500'
      }`}>
      {label}{typeof count === 'number' ? ` ${count}` : ''}
    </button>
  );

  return (
    <div>
      {/* PROPERTY TABS */}
      <div className="bg-slate-800/30 border-b border-slate-700/50 -mx-6 px-6 mb-3">
        <div className="flex items-center gap-2 overflow-x-auto">
          {tabBtn('__all__', 'All Buyers', total, activeProp === '__all__', () => setActiveProp('__all__'))}
          {propList.map(([key, info]) => tabBtn(key, info.label, info.count, activeProp === key, () => setActiveProp(key)))}
          {noProp > 0 && tabBtn('__none__', 'No property', noProp, activeProp === '__none__', () => setActiveProp('__none__'))}
        </div>
      </div>

      {/* STAGE TABS (buyer pipeline) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 mb-4">
        {stageChip('__all__', 'All stages', activeCount, activeStage === '__all__')}
        {STAGES.map((s) => stageChip(s.value, s.label, stageCounts[s.value] || 0, activeStage === s.value))}
      </div>

      {/* HEADER: which property this is for */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="text-2xl font-bold text-white">{headerLabel}</h2>
          <p className="text-sm text-slate-400 mt-0.5">
            {visible.length} buyer{visible.length === 1 ? '' : 's'}
            {activeStage !== '__all__' ? ` · ${stageLabel(activeStage)}` : ''}
            {activeProp !== '__all__' && activeProp !== '__none__' ? ' · this property' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, email…"
            className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white w-56 outline-none focus:border-blue-500" />
          <select value={sort} onChange={(e) => setSort(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-sm text-slate-200 outline-none">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
          <button onClick={() => onReload && onReload()} className="px-3 py-2 text-sm font-semibold rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200">Refresh</button>
          {activeProp !== '__all__' && activeProp !== '__none__' && (
            <button onClick={() => setTexting(true)} className="px-3 py-2 text-sm font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white">Text these buyers</button>
          )}
          <button onClick={() => setAgentsOpen(true)} className="px-3 py-2 text-sm font-semibold rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200">Agents</button>
          <button onClick={() => setAdding(true)} className="px-3 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white">+ Add Buyer</button>
        </div>
      </div>
      {agentsOpen && <AgentsManager onClose={() => setAgentsOpen(false)} />}

      {/* Per-property tour message editor (same editor as the Campaigns tab). */}
      {activeProp !== '__all__' && activeProp !== '__none__' && (
        <div className="mb-5">
          <button onClick={() => setShowSeq((v) => !v)} className="text-sm font-semibold text-blue-300 hover:text-blue-200 border border-blue-500/40 rounded-lg px-3 py-2">
            {showSeq ? 'Hide tour messages' : 'Edit tour messages for this property'}
          </button>
          {showSeq && (
            <div className="mt-3 bg-slate-900/40 border border-slate-700/60 rounded-2xl p-5">
              <TourSequenceEditor propertyKey={activeProp} lockProperty />
            </div>
          )}
        </div>
      )}

      {/* PROPERTY TOUR CALENDAR: click a day to see that day's tours on the side,
          then open / reschedule / cancel each one right there. Works like the
          seller Appointment Set calendar. Green = confirmed, orange = not yet. */}
      {activeProp !== '__all__' && activeProp !== '__none__' && (() => {
        const CT = 'America/Chicago';
        const tours = buyers.filter(inProp).map((b) => {
          const fd = b.form_data || {};
          if (!fd.tour_at) return null;
          const d = new Date(fd.tour_at);
          if (isNaN(d.getTime())) return null;
          const parts = new Intl.DateTimeFormat('en-US', { timeZone: CT, year: 'numeric', month: '2-digit', day: '2-digit' })
            .formatToParts(d).reduce((o, p) => (o[p.type] = p.value, o), {});
          return {
            b, name: b.full_name || b.name || 'Buyer',
            y: Number(parts.year), mo: Number(parts.month), dy: Number(parts.day),
            at: d.getTime(),
            confirmed: fd.tour_pending_info === false,
            timeLabel: d.toLocaleTimeString('en-US', { timeZone: CT, hour: 'numeric', minute: '2-digit' }),
          };
        }).filter(Boolean);
        const byDay = {};
        tours.forEach((t) => { const k = `${t.y}-${t.mo}-${t.dy}`; (byDay[k] = byDay[k] || []).push(t); });
        const year = tourCalMonth.getFullYear();
        const month = tourCalMonth.getMonth(); // 0-based
        const monthLabel = tourCalMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        const firstDow = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < firstDow; i++) cells.push(null);
        for (let d = 1; d <= daysInMonth; d++) cells.push(d);
        const inMonth = tours.filter((t) => t.y === year && t.mo === month + 1);
        const confCount = inMonth.filter((t) => t.confirmed).length;
        const pendCount = inMonth.length - confCount;
        const nowP = new Intl.DateTimeFormat('en-US', { timeZone: CT, year: 'numeric', month: '2-digit', day: '2-digit' })
          .formatToParts(new Date()).reduce((o, p) => (o[p.type] = p.value, o), {});
        const todayKey = `${Number(nowP.year)}-${Number(nowP.month)}-${Number(nowP.day)}`;
        // The selected day: whatever was clicked, else today (so there's always a
        // side panel to read). Clamp to the shown month's keys only for the label.
        const selKey = tourCalDay || todayKey;
        const selList = (byDay[selKey] || []).slice().sort((a, b) => a.at - b.at);
        const [sy, smo, sdy] = selKey.split('-').map(Number);
        const selLabel = new Date(sy, smo - 1, sdy).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
        return (
          <div className="mb-5 bg-slate-900/40 border border-slate-700/60 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <button onClick={() => setTourCalMonth(new Date(year, month - 1, 1))} className="w-7 h-7 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-700/50">‹</button>
                <div className="font-bold text-white">{monthLabel} · tours</div>
                <button onClick={() => setTourCalMonth(new Date(year, month + 1, 1))} className="w-7 h-7 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-700/50">›</button>
                <button onClick={() => { setTourCalMonth(new Date()); setTourCalDay(todayKey); }} className="ml-1 text-xs text-slate-400 hover:text-white underline">Today</button>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-emerald-300"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Confirmed {confCount}</span>
                <span className="inline-flex items-center gap-1.5 text-amber-300"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Not confirmed {pendCount}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
              {/* Month grid: click a day to select it. */}
              <div className="lg:col-span-3">
                <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-500 mb-1">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {cells.map((d, i) => {
                    if (d === null) return <div key={'e' + i} />;
                    const key = `${year}-${month + 1}-${d}`;
                    const list = (byDay[key] || []).slice().sort((a, b) => a.at - b.at);
                    const isToday = key === todayKey;
                    const isSel = key === selKey;
                    return (
                      <button key={d} onClick={() => setTourCalDay(key)}
                        className={`min-h-[64px] w-full text-left rounded-lg border p-1 transition flex flex-col ${isSel ? 'border-blue-500 bg-blue-500/15' : isToday ? 'border-blue-500/50 bg-blue-500/5' : 'border-slate-700/50 bg-slate-800/30 hover:bg-slate-700/40'}`}>
                        <div className={`text-[10px] mb-0.5 ${isSel ? 'text-blue-200 font-bold' : isToday ? 'text-blue-300 font-bold' : 'text-slate-500'}`}>{d}</div>
                        <div className="space-y-0.5 overflow-hidden">
                          {list.slice(0, 3).map((t, j) => (
                            <span key={j} title={`${t.name} · ${t.timeLabel}${t.confirmed ? ' · Confirmed' : ' · Not confirmed'}`}
                              className={`block truncate text-[10px] leading-tight px-1 py-0.5 rounded border ${t.confirmed ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200' : 'bg-amber-500/20 border-amber-500/40 text-amber-200'}`}>
                              {t.timeLabel} {t.name.split(/\s+/)[0]}
                            </span>
                          ))}
                          {list.length > 3 && <span className="block text-[9px] text-slate-500 pl-1">+{list.length - 3} more</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected day's tours: open / reschedule / cancel each one. */}
              <div className="lg:col-span-2">
                <div className="font-bold text-white mb-2">{selLabel}</div>
                {selList.length === 0 ? (
                  <div className="text-xs text-slate-500 rounded-lg border border-slate-700/50 bg-slate-800/30 px-3 py-4 text-center">No tours this day. Pick another day on the calendar.</div>
                ) : (
                  <div className="space-y-2">
                    {selList.map((t) => (
                      <div key={t.b.id} className={`rounded-lg border px-3 py-2 ${t.confirmed ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-amber-500/40 bg-amber-500/10'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">{t.name}</div>
                            <div className="text-xs text-slate-300">{t.timeLabel} CT · {t.confirmed ? <span className="text-emerald-300">Confirmed</span> : <span className="text-amber-300">Not confirmed</span>}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 mt-2 text-xs font-semibold">
                          <button onClick={() => onOpenLead && onOpenLead(t.b)} className="text-blue-300 hover:text-blue-200">Open</button>
                          <button onClick={() => setReschedLead(t.b)} className="text-indigo-300 hover:text-indigo-200">Reschedule</button>
                          {onCancelTour && (
                            <button onClick={() => { if (confirm(`Cancel ${t.name}'s tour? This reopens the slot.`)) onCancelTour(t.b); }} className="text-rose-400 hover:text-rose-300">Cancel</button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {tours.length === 0 && <div className="text-xs text-slate-500 mt-3">No tours booked for this property yet.</div>}
              </div>
            </div>

            {/* Reschedule modal: pick a new day/time, same booker as the lead card. */}
            {reschedLead && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setReschedLead(null)}>
                <div className="w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
                  <TourBooker lead={reschedLead} onClose={() => setReschedLead(null)} onBooked={() => { setReschedLead(null); if (onReload) onReload(); }} />
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* NEW SINCE YOU LAST LOOKED: buyers who texted back and are waiting on us.
          Shows their actual message, opening a card clears it, and "Mark all seen"
          clears the lot (same behavior as the PPC Inflow tab). A newer reply from
          the same buyer re-surfaces on its own. */}
      {needsResponse.length > 0 && (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3">
          <div className="flex items-center justify-between gap-3 mb-2">
            <div className="text-sm font-semibold text-rose-200">
              New since you last looked · {needsResponse.length} buyer{needsResponse.length === 1 ? '' : 's'} replied
            </div>
            <button onClick={() => markRepliesSeen(needsResponse.map((b) => b.id))}
              className="text-xs font-semibold text-rose-200/90 hover:text-white border border-rose-500/40 rounded-lg px-2.5 py-1 whitespace-nowrap">
              Mark all seen
            </button>
          </div>
          <div className="space-y-1.5">
            {needsResponse.map((b) => {
              const when = b.last_contact_at ? new Date(b.last_contact_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
              const msg = b.last_contact_preview || '';
              return (
                <div key={b.id} className="flex items-start gap-2 rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2">
                  <button onClick={() => { markRepliesSeen([b.id]); onOpenLead && onOpenLead(b); }} className="min-w-0 flex-1 text-left">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-rose-100 truncate">{b.full_name || b.name || 'Buyer'}</span>
                      {when && <span className="text-[11px] text-rose-200/60 whitespace-nowrap">{when}</span>}
                    </div>
                    {msg && <div className="text-xs text-rose-100/80 mt-0.5 line-clamp-2">“{msg}”</div>}
                    <div className="text-[11px] text-rose-300/80 mt-0.5 font-semibold">Open to reply →</div>
                  </button>
                  <button onClick={() => markRepliesSeen([b.id])} title="Clear this one (marks it seen)"
                    className="flex-shrink-0 text-rose-200/70 hover:text-white text-sm leading-none px-1.5 py-1 rounded hover:bg-rose-500/20">✕</button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* DISPO ARCHIVE review: never archive blind. Open the list, pick who to archive. */}
      {flagged.length > 0 && onSetStage && (
        <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 overflow-hidden">
          <div className="w-full flex items-center justify-between gap-3 px-4 py-3">
            <button onClick={() => setReviewOpen((v) => !v)} className="flex-1 text-left text-sm text-amber-200">
              <span className="font-semibold">{flagged.length}</span> buyer{flagged.length === 1 ? '' : 's'} not confirmed from a Facebook campaign.
              <span className="text-amber-300/80"> Review before archiving. Nothing archives automatically.</span>
            </button>
            <div className="flex items-center gap-3 whitespace-nowrap">
              <button onClick={() => setReviewOpen((v) => !v)} className="text-amber-300 text-xs font-semibold hover:text-amber-200">{reviewOpen ? 'Hide' : 'Review'}</button>
              <button onClick={() => dismissFlags(flagged.map((b) => b.id))} disabled={dismissing}
                title="Reviewed - keep these buyers and stop flagging them. This won't delete or archive anyone."
                className="text-slate-300 text-xs font-semibold hover:text-white disabled:opacity-50">{dismissing ? 'Clearing…' : 'Dismiss ✕'}</button>
            </div>
          </div>
          {reviewOpen && (
            <div className="border-t border-amber-500/20 px-4 py-3">
              <div className="space-y-2">
                {flagged.map((b) => {
                  const r = flagReason(b);
                  const p = propOf(b);
                  const when = b.created_at ? new Date(b.created_at).toLocaleDateString() : '';
                  const toneCls = r.tone === 'other' ? 'text-amber-200' : r.tone === 'unknown' ? 'text-slate-400' : 'text-slate-300';
                  return (
                    <label key={b.id} className="flex items-start gap-3 rounded-lg bg-slate-900/40 border border-slate-700/60 px-3 py-2 cursor-pointer">
                      <input type="checkbox" checked={!!checked[b.id]}
                        onChange={(e) => setChecked((s) => ({ ...s, [b.id]: e.target.checked }))}
                        className="mt-1 h-4 w-4 accent-amber-500" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-white text-sm">{b.full_name || b.name || 'Buyer'}</span>
                          <span className="text-xs text-slate-400">{p?.title || p?.slug || 'No property'}</span>
                          {when && <span className="text-xs text-slate-500">· came in {when}</span>}
                        </div>
                        <div className={`text-xs mt-0.5 ${toneCls}`}>{r.label}</div>
                      </div>
                      <div className="flex items-center gap-3 whitespace-nowrap mt-0.5">
                        {onOpenLead && (
                          <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); onOpenLead(b); }}
                            className="text-xs font-semibold text-blue-300 hover:text-blue-200">Open card</button>
                        )}
                        <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); dismissFlags([b.id]); }} disabled={dismissing}
                          title="Reviewed - keep this buyer and stop flagging them"
                          className="text-xs font-semibold text-slate-400 hover:text-white disabled:opacity-50">Keep</button>
                      </div>
                    </label>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-3 mt-3">
                <div className="text-xs text-slate-400">{checkedIds.length} selected</div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setChecked({})} className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200">Clear</button>
                  <button onClick={() => setConfirming(true)} disabled={!checkedIds.length || archiving}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50">
                    Archive selected ({checkedIds.length})
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Confirm step: show the names before archiving */}
      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setConfirming(false)}>
          <div className="w-full max-w-md bg-slate-800 border border-slate-700 rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="text-lg font-bold text-white mb-2">Move to Dispo Archive?</div>
            <div className="text-sm text-slate-300 mb-3">These {checkedIds.length} buyer{checkedIds.length === 1 ? '' : 's'} move to the Dispo Archive. They are not deleted and can be moved back anytime.</div>
            <ul className="text-sm text-slate-200 space-y-1 mb-4 max-h-48 overflow-y-auto">
              {flagged.filter((b) => checked[b.id]).map((b) => (
                <li key={b.id}>· {b.full_name || b.name || 'Buyer'} <span className="text-slate-500 text-xs">({propOf(b)?.title || 'No property'})</span></li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirming(false)} className="px-3 py-2 text-sm font-semibold rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200">Cancel</button>
              <button onClick={archiveSelected} disabled={archiving} className="px-4 py-2 text-sm font-semibold rounded-lg bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-60">{archiving ? 'Archiving…' : `Archive ${checkedIds.length}`}</button>
            </div>
          </div>
        </div>
      )}

      {total === 0 ? (
        <EmptyState onAdd={() => setAdding(true)} />
      ) : visible.length === 0 ? (
        <div className="text-slate-400 text-sm py-10 text-center border border-slate-700 rounded-xl bg-slate-800/40">No buyers in this view.</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {visible.map((b) => (renderCard ? renderCard(b) : null))}
        </div>
      )}

      {adding && (
        <AddBuyer
          propLabel={activeProp !== '__all__' && activeProp !== '__none__' ? propIndex[activeProp]?.label : ''}
          propSlug={activeProp !== '__all__' && activeProp !== '__none__' ? activeProp : ''}
          onClose={() => setAdding(false)}
          onSaved={() => { setAdding(false); onReload && onReload(); }}
        />
      )}

      {texting && activeProp !== '__all__' && activeProp !== '__none__' && (
        <TextBuyers
          propLabel={propIndex[activeProp]?.label || 'this property'}
          buyers={buyers.filter(inProp)}
          onClose={() => setTexting(false)}
          onSent={() => onReload && onReload()}
        />
      )}
    </div>
  );
}

// ---- Bulk buyer texter ------------------------------------------------------
// Sends a per-property drip to that property's NEW buyers through Project Blue
// (the same line Anthony texts from), one text every 2-4 min, 10am-8pm Central,
// paused when outside the window. Nothing sends until "Start sending" is clicked;
// a test to any phone is available first. Separate from the seller campaigns and
// not affected by the seller drip hard stop.
const STAGE_BOOKED = ['TOUR_BOOKED', 'CONFIRMED', 'INFO_PACKET_SENT', 'OFFER_RECEIVED', 'WON'];
const firstNameOf = (b) => String(b.full_name || b.name || '').trim().split(/\s+/)[0] || '';
const fillMsg = (tmpl, b) => String(tmpl || '').replace(/\{\s*first[\s_]*name\s*\}|\{\s*first\s*\}|\{\s*name\s*\}/gi, firstNameOf(b) || 'there');
const centralHour = () => { try { return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false, hourCycle: 'h23' }).formatToParts(new Date()).find((p) => p.type === 'hour').value) % 24; } catch { return -1; } };
const inSendWindow = () => { const h = centralHour(); return h >= 10 && h < 20; };      // preferred 10am-8pm Central
const inLegalWindow = () => { const h = centralHour(); return h >= 8 && h < 21; };       // hard TCPA limit 8am-9pm, never overridable
// Skip reasons a human can override and send anyway. Opt-out (STOP) and no phone
// are NEVER overridable.
const OVERRIDABLE_SKIPS = ['Tour already booked', 'Replied in last 48h', 'Texted in last 24h', 'Archived'];

// Skip reason for a buyer in the bulk texter, or null if they're eligible.
const buyerSkipReason = (b) => {
  const stage = String(b.pipeline_status || b.status || 'NEW').toUpperCase();
  if (stage === 'DISPO_ARCHIVE') return 'Archived';
  if (STAGE_BOOKED.includes(stage)) return 'Tour already booked';
  if (!b.phone) return 'No phone number';
  if (b.sms_opt_out) return 'Opted out (STOP)';
  const last = b.last_contact_at ? new Date(b.last_contact_at).getTime() : 0;
  const hrs = last ? (Date.now() - last) / 3600000 : Infinity;
  const dir = String(b.last_contact_dir || '').toLowerCase();
  if (dir === 'inbound' && hrs <= 48) return 'Replied in last 48h';
  if (dir === 'outbound' && hrs <= 24) return 'Texted in last 24h';
  return null;
};

const templateFor = (label) => {
  const l = String(label || '').toLowerCase();
  if (l.includes('oak')) return "Hi {first name}, this is Anthony with Oak Hill Reserve. You reached out about our homesites near Chappell Hill. Let's get your tour on the calendar. When's a good time today for a quick call so I can send you the info and get you scheduled? Reply STOP to opt out.";
  if (l.includes('gilbert')) return "Hi {first name}, this is Anthony with Gilbert Ranch. You reached out about our ranchettes near Lovelady. Let's get your tour on the calendar. When's a good time today for a quick call so I can send you the info and get you scheduled? Reply STOP to opt out.";
  return `Hi {first name}, this is Anthony with ${label}. You reached out about our property. Let's get your tour on the calendar. When's a good time today for a quick call so I can send you the info and get you scheduled? Reply STOP to opt out.`;
};

function TextBuyers({ propLabel, buyers, onClose, onSent }) {
  const eligible = buyers.filter((b) => buyerSkipReason(b) === null);
  const skipped = buyers.map((b) => ({ b, reason: buyerSkipReason(b) })).filter((x) => x.reason);

  const [message, setMessage] = useState(templateFor(propLabel));
  // Default: every eligible buyer checked.
  const [checked, setChecked] = useState(() => { const init = {}; eligible.forEach((b) => { init[b.id] = true; }); return init; });
  const [include, setInclude] = useState({});    // overridden skipped buyers to add back in
  const [sendAnyway, setSendAnyway] = useState(false);
  const [confirmAnyway, setConfirmAnyway] = useState(false);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);         // snapshot of how many this run will send
  const [log, setLog] = useState([]);            // {name, ok}
  const [status, setStatus] = useState('');
  const [testTo, setTestTo] = useState('');
  const [testState, setTestState] = useState('');
  const stopRef = useRef(false);
  const timerRef = useRef(null);

  // Buyers pulled back in from the skipped list (only overridable reasons).
  const overrideList = skipped.filter((x) => OVERRIDABLE_SKIPS.includes(x.reason) && include[x.b.id]).map((x) => x.b);
  const selected = eligible.filter((b) => checked[b.id]).concat(overrideList);

  useEffect(() => () => { stopRef.current = true; if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const sendOne = async (to, msg, leadId) => {
    try {
      const res = await fetch('/api/pb/send-sms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, message: msg, leadId }) });
      return res.ok;
    } catch { return false; }
  };

  const sendTest = async () => {
    const to = testTo.trim();
    if (!to) { setTestState('Enter a phone number first.'); return; }
    setTestState('Sending test…');
    const ok = await sendOne(to, fillMsg(message, { full_name: 'Jordan' }), null);
    setTestState(ok ? 'Test sent. Check your phone.' : 'Test failed to send.');
  };

  // anyway = true means the human chose "Send now anyway" outside 10am-8pm. Even
  // then, sending is hard-capped to the 8am-9pm legal window and can never pass it.
  const start = (anyway) => {
    const windowOk = () => (anyway ? inLegalWindow() : inSendWindow());
    if (!selected.length || !windowOk()) return;
    setSendAnyway(!!anyway); setConfirmAnyway(false);
    const queue = [...selected];
    stopRef.current = false; setRunning(true); setDone(0); setTotal(queue.length); setLog([]); setStatus('Sending…');
    let i = 0;
    const step = async () => {
      if (stopRef.current || i >= queue.length) { setRunning(false); setStatus(stopRef.current ? 'Stopped.' : 'All done.'); onSent && onSent(); return; }
      if (!windowOk()) { setStatus(anyway ? 'Paused: outside the 8am-9pm legal window.' : 'Paused: outside 10am-8pm Central. Will resume when the window opens.'); timerRef.current = setTimeout(step, 60000); return; }
      const b = queue[i];
      const ok = await sendOne(b.phone, fillMsg(message, b), b.id);
      setLog((l) => [...l, { name: b.full_name || b.name || 'Buyer', ok }]);
      setDone((d) => d + 1);
      i += 1;
      if (!stopRef.current && i < queue.length) {
        const gap = (120 + Math.random() * 120) * 1000; // 2-4 min
        setStatus(`Next in ${Math.round(gap / 60000 * 10) / 10} min…`);
        timerRef.current = setTimeout(step, gap);
      } else {
        setRunning(false); setStatus('All done.'); onSent && onSent();
      }
    };
    step();
  };

  const stop = () => { stopRef.current = true; if (timerRef.current) clearTimeout(timerRef.current); setRunning(false); setStatus('Stopped.'); };

  const windowOpen = inSendWindow();
  const legalOpen = inLegalWindow();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={running ? undefined : onClose}>
      <div className="w-full max-w-2xl bg-slate-800 border border-slate-700 rounded-2xl p-5 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <div className="text-lg font-bold text-white">Text {propLabel} buyers</div>
          <button onClick={running ? undefined : onClose} disabled={running} className="text-slate-400 hover:text-white disabled:opacity-40 text-xl leading-none">×</button>
        </div>

        <label className="block text-xs text-slate-400 mb-1">Message (use {'{first name}'})</label>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} disabled={running}
          className="w-full text-sm bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 outline-none focus:border-indigo-500 disabled:opacity-60" />

        {/* Test to a phone first */}
        <div className="mt-3 flex items-center gap-2 flex-wrap">
          <input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="Your phone for a test"
            className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white w-48 outline-none focus:border-indigo-500" />
          <button onClick={sendTest} disabled={running} className="px-3 py-2 text-sm font-semibold rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-60">Send test</button>
          {testState && <span className="text-xs text-slate-400">{testState}</span>}
        </div>

        {!windowOpen && legalOpen && (
          <div className="mt-3 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 text-sm">
            Outside the usual 10am-8pm Central window. You can still send now (it's within the 8am-9pm legal window) using "Send now anyway".
          </div>
        )}
        {!legalOpen && (
          <div className="mt-3 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 text-sm">
            Sending is closed. It's before 8am or after 9pm Central, the legal limit, so nothing can go out, not even with an override.
          </div>
        )}

        {/* Recipients preview */}
        <div className="mt-4">
          <div className="text-sm font-semibold text-white mb-1">{selected.length} will be texted{eligible.length !== selected.length ? ` (of ${eligible.length} eligible)` : ''}</div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {eligible.map((b) => (
              <label key={b.id} className="flex items-start gap-2 rounded-lg bg-slate-900/40 border border-slate-700/60 px-3 py-2 cursor-pointer">
                <input type="checkbox" checked={!!checked[b.id]} disabled={running} onChange={(e) => setChecked((s) => ({ ...s, [b.id]: e.target.checked }))} className="mt-0.5 h-4 w-4 accent-indigo-500" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-white font-medium">{b.full_name || b.name || 'Buyer'} <span className="text-xs text-slate-500">{b.phone || 'no phone'}</span></div>
                  <div className="text-xs text-slate-400 mt-0.5">{fillMsg(message, b)}</div>
                </div>
              </label>
            ))}
            {!eligible.length && <div className="text-sm text-slate-400">No eligible buyers for this property right now.</div>}
          </div>
        </div>

        {/* Skipped (with override) */}
        {skipped.length > 0 && (
          <details className="mt-3" open={overrideList.length > 0}>
            <summary className="text-xs text-slate-400 cursor-pointer">{skipped.length} skipped — check "Include anyway" to add one back</summary>
            <div className="mt-2 space-y-1.5">
              {skipped.map(({ b, reason }) => {
                const canOverride = OVERRIDABLE_SKIPS.includes(reason);
                return (
                  <div key={b.id} className="flex items-center justify-between gap-2 text-xs rounded-lg bg-slate-900/40 border border-slate-700/50 px-2.5 py-1.5">
                    <div className="min-w-0">
                      <span className="text-slate-200">{b.full_name || b.name || 'Buyer'}</span>
                      <span className="text-slate-500"> · {reason}</span>
                    </div>
                    {canOverride ? (
                      <label className="flex items-center gap-1.5 text-slate-300 whitespace-nowrap cursor-pointer">
                        <input type="checkbox" checked={!!include[b.id]} disabled={running} onChange={(e) => setInclude((s) => ({ ...s, [b.id]: e.target.checked }))} className="h-3.5 w-3.5 accent-indigo-500" />
                        Include anyway
                      </label>
                    ) : (
                      <span className="text-slate-600 whitespace-nowrap">Locked</span>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        )}

        {/* Progress / controls */}
        {running || done > 0 ? (
          <div className="mt-4">
            <div className="h-2 rounded-full bg-slate-700 overflow-hidden">
              <div className="h-full bg-indigo-500 transition-all" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
            </div>
            <div className="text-xs text-slate-400 mt-1">{done} of {total} sent{status ? ` · ${status}` : ''}</div>
          </div>
        ) : null}

        <div className="flex justify-end gap-2 mt-5">
          {running ? (
            <button onClick={stop} className="px-4 py-2 text-sm font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white">Stop</button>
          ) : (
            <>
              <button onClick={onClose} className="px-3 py-2 text-sm font-semibold rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200">Close</button>
              {windowOpen ? (
                <button onClick={() => start(false)} disabled={!selected.length} className="px-4 py-2 text-sm font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50">
                  Start sending ({selected.length})
                </button>
              ) : (
                <button onClick={() => setConfirmAnyway(true)} disabled={!selected.length || !legalOpen} className="px-4 py-2 text-sm font-semibold rounded-lg bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50">
                  Send now anyway ({selected.length})
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Confirm sending outside the usual window */}
      {confirmAnyway && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" onClick={() => setConfirmAnyway(false)}>
          <div className="w-full max-w-sm bg-slate-800 border border-slate-700 rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="text-base font-bold text-white mb-2">Send outside 10am-8pm?</div>
            <div className="text-sm text-slate-300 mb-4">It's outside the usual window but still within the 8am-9pm legal window. This will start the drip to {selected.length} buyer{selected.length === 1 ? '' : 's'} now.</div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmAnyway(false)} className="px-3 py-2 text-sm font-semibold rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200">Cancel</button>
              <button onClick={() => start(true)} className="px-4 py-2 text-sm font-semibold rounded-lg bg-amber-600 hover:bg-amber-500 text-white">Send now</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyState({ onAdd }) {
  return (
    <div className="border border-slate-700 rounded-xl bg-slate-800/40 py-14 px-6 text-center">
      <div className="text-slate-200 font-semibold">No buyers yet</div>
      <div className="text-slate-400 text-sm mt-1 max-w-md mx-auto">Buyers show up here as they inquire from your property pages, or add one by hand.</div>
      <button onClick={onAdd} className="mt-4 px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white">+ Add your first buyer</button>
    </div>
  );
}

function AddBuyer({ propLabel, propSlug, onClose, onSaved }) {
  const [f, setF] = useState({ full_name: '', phone: '', email: '', property: propLabel || '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  const save = async () => {
    if (!f.phone.trim() && !f.email.trim()) { setErr('Add a phone or email.'); return; }
    setSaving(true); setErr('');
    const now = new Date().toISOString();
    const row = {
      full_name: f.full_name.trim() || null,
      name: f.full_name.trim() || null,
      phone: f.phone.trim() || null,
      email: f.email.trim() || null,
      source: 'dispo-buyer',
      status: 'new',
      pipeline_status: 'NEW',
      address: f.property.trim() ? `Buyer interest: ${f.property.trim()}` : 'Buyer (no property)',
      last_activity_at: now,
      form_data: {
        buyer: true,
        property: f.property.trim() ? { slug: propSlug || null, title: f.property.trim() } : null,
      },
    };
    const { error } = await supabase.from('leads').insert([row]);
    setSaving(false);
    if (error) { setErr(error.message); return; }
    onSaved();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-md bg-slate-800 border border-slate-700 rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="text-lg font-bold text-white mb-3">Add Buyer{propLabel ? ` to ${propLabel}` : ''}</div>
        {err && <div className="mb-3 px-3 py-2 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-sm">{err}</div>}
        <div className="space-y-2.5">
          {[['full_name', 'Full name'], ['phone', 'Phone'], ['email', 'Email'], ['property', 'Interested in (property)']].map(([k, label]) => (
            <div key={k}>
              <label className="block text-xs text-slate-400 mb-1">{label}</label>
              <input value={f[k]} onChange={set(k)}
                className="w-full text-sm bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 outline-none focus:border-emerald-500" />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="px-3 py-2 text-sm font-semibold rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200">Cancel</button>
          <button onClick={save} disabled={saving} className="px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-60">{saving ? 'Saving…' : 'Add Buyer'}</button>
        </div>
      </div>
    </div>
  );
}
