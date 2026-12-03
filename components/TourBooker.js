'use client';
import { useState, useEffect } from 'react';

// Manual tour booking from the CRM. Pick an open day/time for a buyer; it books
// through the same engine as the public form (locks the slot, marks Tour Booked,
// texts the property's guide), with a toggle for whether to also text the buyer.
export default function TourBooker({ lead, onClose, onBooked }) {
  const [byDay, setByDay] = useState([]);
  const [selDay, setSelDay] = useState(-1);
  const [loading, setLoading] = useState(true);
  const [textBuyer, setTextBuyer] = useState(true);
  const [booking, setBooking] = useState(false);
  const [status, setStatus] = useState('');

  const propSlug = (lead?.form_data?.property?.slug) || 'oak-hill-reserve';
  const propName = (lead?.form_data?.property?.title) || propSlug;
  const existing = lead?.form_data?.tour_at;

  const loadSlots = () => {
    setLoading(true);
    fetch('/api/book/slots?property=' + encodeURIComponent(propSlug)).then((r) => r.json()).then((j) => {
      const s = (j.ok && j.slots) ? j.slots : [];
      const m = {}; const order = [];
      s.forEach((x) => {
        const d = new Date(x.start_at);
        const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric' }).formatToParts(d).reduce((a, y) => { a[y.type] = y.value; return a; }, {});
        const k = p.month + ' ' + p.day;
        if (!m[k]) { m[k] = { dw: p.weekday, dn: p.day, dm: p.month, slots: [] }; order.push(k); }
        m[k].slots.push({ iso: x.start_at, label: new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', hour12: true }).format(d) });
      });
      setByDay(order.map((k) => m[k])); setSelDay(-1); setLoading(false);
    }).catch(() => setLoading(false));
  };
  useEffect(() => { if (lead) loadSlots(); }, [lead?.id]); // eslint-disable-line

  const book = async (iso) => {
    setBooking(true); setStatus('Booking…');
    try {
      const r = await fetch('/api/buyer-book', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId: lead.id, property: propSlug, start_at: iso, send_texts: textBuyer, notify_guide: true }),
      });
      const j = await r.json();
      if (j.taken) { setStatus('That time was just taken. Pick another.'); setBooking(false); loadSlots(); return; }
      if (!j.ok) { setStatus('Failed: ' + (j.error || '')); setBooking(false); return; }
      setStatus('Booked! ' + (j.tour_label || ''));
      setTimeout(() => { onBooked && onBooked(); }, 600);
    } catch { setStatus('Failed'); setBooking(false); }
  };

  if (!lead) return null;
  return (
    <div className="fixed inset-0 z-[100] bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-md max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-lg font-bold text-white">{existing ? 'Reschedule tour' : 'Book a tour'}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
        </div>
        <p className="text-sm text-slate-400 mb-4">{lead.full_name || lead.name || 'Buyer'} · {propName}</p>

        {loading ? (
          <div className="text-slate-400 py-6 text-center">Loading times…</div>
        ) : byDay.length === 0 ? (
          <div className="text-slate-400 py-6 text-center">No open tour times for this property.</div>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-2 mb-3">
              {byDay.map((d, i) => (
                <button key={i} onClick={() => setSelDay(i)}
                  className={`rounded-lg border p-2 flex flex-col items-center ${selDay === i ? 'border-blue-400 bg-blue-500/20' : 'border-slate-700 bg-slate-800 hover:border-slate-500'}`}>
                  <span className="text-[11px] uppercase text-slate-400">{d.dw}</span>
                  <span className="text-lg font-bold text-white leading-none">{d.dn}</span>
                  <span className="text-[11px] text-slate-400">{d.dm}</span>
                </button>
              ))}
            </div>
            {selDay >= 0 && (
              <div className="grid grid-cols-2 gap-2 mb-4">
                {byDay[selDay].slots.map((s, j) => (
                  <button key={j} disabled={booking} onClick={() => book(s.iso)}
                    className="rounded-lg border border-slate-700 bg-slate-800 hover:border-blue-400 text-white font-semibold py-3 disabled:opacity-50">{s.label}</button>
                ))}
              </div>
            )}
            <label className="flex items-center gap-2 text-sm text-slate-300 mb-2 cursor-pointer select-none">
              <input type="checkbox" checked={textBuyer} onChange={(e) => setTextBuyer(e.target.checked)} />
              Also text the buyer the confirmation
            </label>
            <p className="text-xs text-slate-500">The {propName} guide gets the booking text automatically.</p>
          </>
        )}
        {status && <p className="text-sm font-semibold text-emerald-400 mt-3">{status}</p>}
      </div>
    </div>
  );
}
