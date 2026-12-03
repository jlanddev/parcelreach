'use client';
import { useState, useEffect } from 'react';

// Create / edit / delete agent profiles. Each agent's cell is where booking
// notifications go; a property assigns one agent in the tour-sequence editor.
export default function AgentsManager({ onClose, onChange }) {
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState('');
  const [confirmDel, setConfirmDel] = useState('');

  const load = () => { fetch('/api/agents').then((r) => r.json()).then((j) => { if (j.ok) setAgents(j.agents || []); setLoading(false); }).catch(() => setLoading(false)); };
  useEffect(load, []);

  const upd = (i, patch) => setAgents((a) => a.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  const addNew = () => setAgents((a) => [...a, { name: '', phone: '', email: '', title: 'Sales agent', active: true, properties: [], _new: true }]);

  const save = async (a) => {
    if (!a.name.trim()) return;
    setSavingId(a.id || 'new');
    try {
      await fetch('/api/agents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) });
      load(); onChange && onChange();
    } catch { /* ignore */ }
    setSavingId('');
  };
  const del = async (a, i) => {
    if (!a.id) { setAgents((x) => x.filter((_, idx) => idx !== i)); return; }
    if (confirmDel !== a.id) { setConfirmDel(a.id); return; }
    setConfirmDel('');
    try { await fetch('/api/agents?id=' + a.id, { method: 'DELETE' }); load(); onChange && onChange(); } catch { /* ignore */ }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-2xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-lg font-bold text-white">Agents</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>
        <p className="text-sm text-slate-400 mb-4">Each agent's cell gets the booking texts for the properties they're assigned to.</p>

        {loading ? <div className="text-slate-400 py-6 text-center">Loading…</div> : (
          <div className="space-y-3">
            {agents.map((a, i) => (
              <div key={a.id || i} className="rounded-xl border border-slate-700 bg-slate-800/40 p-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input value={a.name} onChange={(e) => upd(i, { name: e.target.value })} placeholder="Name" className="bg-slate-900 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white" />
                  <input value={a.phone} onChange={(e) => upd(i, { phone: e.target.value })} placeholder="Cell (gets booking texts)" className="bg-slate-900 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white" />
                  <input value={a.email} onChange={(e) => upd(i, { email: e.target.value })} placeholder="Email" className="bg-slate-900 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white" />
                  <input value={a.title || ''} onChange={(e) => upd(i, { title: e.target.value })} placeholder="Title (Sales agent)" className="bg-slate-900 border border-slate-600 rounded-lg px-3 py-1.5 text-sm text-white" />
                </div>
                <div className="flex items-center gap-3 mt-2 flex-wrap">
                  <span className="text-xs text-slate-400">
                    {a.properties && a.properties.length ? ('Gets texts for: ' + a.properties.map((p) => p.name || p.key).join(', ')) : 'Not assigned to a property'}
                  </span>
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={a.active !== false} onChange={(e) => upd(i, { active: e.target.checked })} /> Active
                  </label>
                  <div className="ml-auto flex items-center gap-2">
                    <button onClick={() => save(a)} disabled={savingId === (a.id || 'new')} className="text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-lg px-3 py-1.5">{savingId === (a.id || 'new') ? 'Saving…' : 'Save'}</button>
                    <button onClick={() => del(a, i)} className={`text-xs font-semibold rounded-lg px-3 py-1.5 ${confirmDel === a.id ? 'bg-red-600 text-white' : 'text-red-400 hover:text-red-300'}`}>{confirmDel === a.id ? 'Confirm delete' : 'Delete'}</button>
                  </div>
                </div>
              </div>
            ))}
            <button onClick={addNew} className="text-sm font-semibold text-blue-300 hover:text-blue-200 border border-blue-500/40 rounded-lg px-3 py-2">+ Add agent</button>
          </div>
        )}
      </div>
    </div>
  );
}
