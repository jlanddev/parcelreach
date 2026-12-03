'use client';
import { useState, useEffect, useRef } from 'react';
import AgentsManager from '@/components/AgentsManager';

// Per-property "Tour Booked" message sequence editor. Lives in the Campaigns tab
// and on each property's Dispo tab. Loads/saves via /api/tour-sequence; the send
// paths (buyer-book, pb/webhook, campaigns/run) all read what's saved here, so
// nothing is hardcoded. Pass propertyKey + lockProperty to pin it to one property
// (Dispo tab); omit to show the property picker (Campaigns tab).

const TRIGGERS = [
  { value: 'on_booking', label: 'Buyer: right after booking' },
  { value: 'on_reschedule', label: 'Buyer: when rescheduled' },
  { value: 'on_reply', label: 'Buyer: on first reply' },
  { value: 'before_tour', label: 'Buyer: hours before the tour' },
  { value: 'after_tour', label: 'Buyer: hours after the tour' },
  { value: 'guide_booking', label: 'Guide: new tour booked' },
  { value: 'guide_change', label: 'Guide: reschedule or cancel' },
];
const TOKENS = ['first_name', 'property', 'tour_date', 'tour_time', 'guide_name', 'tour_link', 'buyer_name', 'buyer_phone', 'buyer_email', 'budget', 'down_payment', 'timeline'];

export default function TourSequenceEditor({ propertyKey: initialKey = '', lockProperty = false }) {
  const [properties, setProperties] = useState([]);
  const [key, setKey] = useState(initialKey);
  const [seq, setSeq] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [agents, setAgents] = useState([]);
  const [manageOpen, setManageOpen] = useState(false);
  const textRefs = useRef({});

  const loadAgents = () => { fetch('/api/agents').then((r) => r.json()).then((j) => { if (j.ok) setAgents(j.agents || []); }).catch(() => {}); };
  useEffect(loadAgents, []);

  useEffect(() => {
    if (lockProperty) return;
    fetch('/api/tour-sequence').then((r) => r.json()).then((j) => {
      if (j.ok) { setProperties(j.properties || []); if (!key && j.properties?.[0]) setKey(j.properties[0].property_key); }
    }).catch(() => {});
  }, []); // eslint-disable-line

  useEffect(() => { if (lockProperty && initialKey) setKey(initialKey); }, [initialKey, lockProperty]);

  useEffect(() => {
    if (!key) return;
    setLoading(true);
    fetch('/api/tour-sequence?property=' + encodeURIComponent(key)).then((r) => r.json()).then((j) => {
      if (j.ok) setSeq(j.sequence);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [key]);

  const updateStep = (i, patch) => setSeq((s) => ({ ...s, steps: s.steps.map((st, idx) => (idx === i ? { ...st, ...patch } : st)) }));
  const move = (i, dir) => setSeq((s) => { const a = [...s.steps]; const j = i + dir; if (j < 0 || j >= a.length) return s; [a[i], a[j]] = [a[j], a[i]]; return { ...s, steps: a }; });
  const removeStep = (i) => setSeq((s) => ({ ...s, steps: s.steps.filter((_, idx) => idx !== i) }));
  const addStep = () => setSeq((s) => ({ ...s, steps: [...(s.steps || []), { id: 's' + Date.now().toString(36), trigger: 'on_booking', sender: 'Anthony', enabled: true, hours: 24, text: '' }] }));
  const insertToken = (i, tok) => {
    const el = textRefs.current[i];
    const t = '{' + tok + '}';
    if (el) {
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const nv = el.value.slice(0, start) + t + el.value.slice(end);
      updateStep(i, { text: nv });
      setTimeout(() => { try { el.focus(); el.selectionStart = el.selectionEnd = start + t.length; } catch { /* ignore */ } }, 0);
    } else { updateStep(i, { text: (seq.steps[i].text || '') + t }); }
  };
  const save = async () => {
    setSaving(true); setStatus('');
    try {
      const r = await fetch('/api/tour-sequence', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(seq) });
      const j = await r.json();
      setStatus(j.ok ? 'Saved' : 'Save failed: ' + (j.error || ''));
      if (j.ok) setTimeout(() => setStatus(''), 2500);
    } catch { setStatus('Save failed'); }
    setSaving(false);
  };

  const triggerLabel = (t) => TRIGGERS.find((x) => x.value === t)?.label || t;

  return (
    <div className="text-slate-200">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div>
          <h3 className="text-lg font-bold text-white">Tour Booked sequence</h3>
          <p className="text-sm text-slate-400">The texts a buyer gets after booking a tour. Edit them here — nothing is hardcoded.</p>
        </div>
        {!lockProperty && properties.length > 0 && (
          <select value={key} onChange={(e) => setKey(e.target.value)} className="bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white">
            {properties.map((p) => <option key={p.property_key} value={p.property_key}>{p.property_name}{p.saved ? '' : ' (default)'}</option>)}
          </select>
        )}
      </div>

      {loading || !seq ? (
        <div className="text-slate-400 py-8 text-center">Loading…</div>
      ) : (
        <>
          <div className="mb-4 flex items-center gap-x-5 gap-y-2 flex-wrap">
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Sender name</label>
              <input value={seq.sender_name || ''} onChange={(e) => setSeq((s) => ({ ...s, sender_name: e.target.value }))}
                placeholder="Anthony" className="bg-slate-800 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white w-36" />
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Sales agent</label>
              <select value={seq.agent_id || ''} onChange={(e) => setSeq((s) => ({ ...s, agent_id: e.target.value || null }))}
                className="bg-slate-800 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white">
                <option value="">— none —</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <button type="button" onClick={() => setManageOpen(true)} className="text-xs text-blue-300 hover:text-blue-200 underline">Manage agents</button>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Gate pin</label>
              <input value={seq.gate_pin || ''} onChange={(e) => setSeq((s) => ({ ...s, gate_pin: e.target.value }))}
                placeholder="30.251906, -96.129921" className="bg-slate-800 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white w-52" />
              <span className="text-xs text-slate-500">Navigate button goes here</span>
            </div>
          </div>
          {(() => { const a = agents.find((x) => x.id === seq.agent_id); return a ? (
            <div className="mb-4 -mt-1 text-xs text-slate-400">Booking texts go to <span className="text-slate-200 font-semibold">{a.name}</span> at {a.phone || '(no cell set)'}</div>
          ) : null; })()}

          <div className="space-y-3">
            {(seq.steps || []).map((step, i) => (
              <div key={step.id || i} className={`rounded-xl border p-4 ${step.enabled !== false ? 'border-slate-700 bg-slate-800/40' : 'border-slate-800 bg-slate-800/20 opacity-70'}`}>
                <div className="flex items-center gap-2 flex-wrap mb-3">
                  <span className="text-xs font-bold text-slate-500">#{i + 1}</span>
                  <select value={step.trigger} onChange={(e) => updateStep(i, { trigger: e.target.value })}
                    className="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white">
                    {TRIGGERS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  {(step.trigger === 'before_tour' || step.trigger === 'after_tour') && (
                    <span className="flex items-center gap-1 text-sm text-slate-300">
                      <input type="number" min="0" max="336" value={step.hours ?? 24} onChange={(e) => updateStep(i, { hours: Number(e.target.value) })}
                        className="bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white w-20" />
                      hours {step.trigger === 'before_tour' ? 'before' : 'after'}
                    </span>
                  )}
                  <label className="flex items-center gap-1.5 text-sm text-slate-300 cursor-pointer select-none ml-auto">
                    <input type="checkbox" checked={step.enabled !== false} onChange={(e) => updateStep(i, { enabled: e.target.checked })} />
                    {step.enabled !== false ? 'On' : 'Off'}
                  </label>
                </div>

                <textarea
                  ref={(el) => { textRefs.current[i] = el; }}
                  value={step.text || ''}
                  onChange={(e) => updateStep(i, { text: e.target.value })}
                  rows={4}
                  placeholder="Message text…"
                  className="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white font-mono leading-relaxed resize-y"
                />

                <div className="flex items-center gap-1.5 flex-wrap mt-2">
                  <span className="text-xs text-slate-500">Insert:</span>
                  {TOKENS.map((tok) => (
                    <button key={tok} type="button" onClick={() => insertToken(i, tok)}
                      className="text-xs font-mono bg-slate-700/60 hover:bg-slate-600 text-slate-200 rounded px-1.5 py-0.5">{'{' + tok + '}'}</button>
                  ))}
                  <div className="ml-auto flex items-center gap-1">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="text-slate-400 hover:text-white disabled:opacity-30 px-1" title="Move up">↑</button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === seq.steps.length - 1} className="text-slate-400 hover:text-white disabled:opacity-30 px-1" title="Move down">↓</button>
                    <button type="button" onClick={() => removeStep(i)} className="text-red-400 hover:text-red-300 px-1 text-sm" title="Remove">✕</button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-3 mt-4 flex-wrap">
            <button type="button" onClick={addStep} className="text-sm font-semibold text-blue-300 hover:text-blue-200 border border-blue-500/40 rounded-lg px-3 py-2">+ Add message</button>
            <button type="button" onClick={save} disabled={saving}
              className="text-sm font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-lg px-5 py-2 ml-auto">
              {saving ? 'Saving…' : 'Save sequence'}
            </button>
            {status && <span className={`text-sm font-semibold ${status === 'Saved' ? 'text-emerald-400' : 'text-red-400'}`}>{status}</span>}
          </div>

          <p className="text-xs text-slate-500 mt-4 leading-relaxed">
            Always-on rules (not editable): any reply exits a buyer from follow-up, the link is one short https link on its own line, and texts send through Project Blue only. Fill-in fields: {TOKENS.map((t) => '{' + t + '}').join(', ')}.
          </p>
        </>
      )}
      {manageOpen && <AgentsManager onClose={() => setManageOpen(false)} onChange={loadAgents} />}
    </div>
  );
}
