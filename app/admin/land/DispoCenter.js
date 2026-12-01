'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';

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

export default function DispoCenter({ buyers = [], renderCard, onReload, stages, isFromFacebook, onSetStage }) {
  const [activeProp, setActiveProp] = useState('__all__');
  const [activeStage, setActiveStage] = useState('__all__');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [adding, setAdding] = useState(false);
  const [archiving, setArchiving] = useState(false);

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

  // Non-Facebook buyers that aren't archived yet: the Dispo Archive is for leads
  // that did NOT come from a Facebook campaign, so we can remarket to them later.
  const nonFbUnarchived = scoped.filter((b) => !fromFb(b) && stageKey(b) !== 'DISPO_ARCHIVE');

  const archiveNonFacebook = async () => {
    if (!nonFbUnarchived.length || !onSetStage) return;
    setArchiving(true);
    try {
      for (const b of nonFbUnarchived) {
        await onSetStage(b.id, 'DISPO_ARCHIVE');
      }
    } finally {
      setArchiving(false);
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
          <button onClick={() => setAdding(true)} className="px-3 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white">+ Add Buyer</button>
        </div>
      </div>

      {/* DISPO ARCHIVE helper: sweep non-Facebook buyers into the Archive to remarket later */}
      {nonFbUnarchived.length > 0 && onSetStage && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          <div className="text-sm text-amber-200">
            <span className="font-semibold">{nonFbUnarchived.length}</span> buyer{nonFbUnarchived.length === 1 ? '' : 's'} not from a Facebook campaign.
            <span className="text-amber-300/80"> Move them to the Dispo Archive to remarket later.</span>
          </div>
          <button onClick={archiveNonFacebook} disabled={archiving}
            className="px-3 py-1.5 text-sm font-semibold rounded-lg bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-60 whitespace-nowrap">
            {archiving ? 'Archiving…' : `Archive ${nonFbUnarchived.length} non-Facebook`}
          </button>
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
