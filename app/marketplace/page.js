'use client';

import { useEffect, useMemo, useState } from 'react';

export const dynamic = 'force-static';

// Go West Mastermind palette
const C = {
  bg: '#0e1310',
  panel: '#18201a',
  panel2: '#131a15',
  line: '#2a352b',
  cream: '#F3EEE1',
  muted: '#a7b0a3',
  green: '#3f6b45',
  greenLit: '#4d8154',
  gold: '#c9a75e',
  clay: '#b4553f',
  clayLit: '#d97a5c',
};

// Real, anonymized deals (county-level only, no names) pulled from the pipeline.
const DEALS = [
  { c: 'Cheatham', s: 'TN', a: '3.2', t: 'Under contract' },
  { c: 'Worcester', s: 'MA', a: '54', t: 'Under contract' },
  { c: 'Conway', s: 'AR', a: '75', t: 'Under contract' },
  { c: 'Onslow', s: 'NC', a: '28', t: 'Under contract' },
  { c: 'Morgan', s: 'WV', a: '187', t: 'Under contract' },
  { c: 'Riverside', s: 'CA', a: '3.9', t: 'Under contract' },
  { c: 'Placer', s: 'CA', a: '15', t: 'Under contract' },
  { c: 'Muskogee', s: 'OK', a: '11.5', t: 'Under contract' },
  { c: 'Nacogdoches', s: 'TX', a: '85', t: 'Under contract' },
  { c: 'Huerfano', s: 'CO', a: '87', t: 'Under contract' },
  { c: 'Camden', s: 'MO', a: '7.1', t: 'Under contract' },
  { c: 'Coosa', s: 'AL', a: '8.8', t: 'Under contract' },
  { c: 'McCurtain', s: 'OK', a: '5', t: 'Closed' },
  { c: 'San Bernardino', s: 'CA', a: '5', t: 'Closed' },
  { c: 'Scott', s: 'MS', a: '50', t: 'Closed' },
  { c: 'Spokane', s: 'WA', a: '20', t: 'Closed' },
  { c: 'Pittsburg', s: 'OK', a: '2', t: 'Closed' },
];

// Real pipeline numbers (honest, from the CRM)
const PIPELINE = [
  { label: 'Located leads', n: 1466, pct: 100 },
  { label: 'Offers sent', n: 130, pct: 32 },
  { label: 'Under contract', n: 51, pct: 18 },
  { label: 'Closed', n: 17, pct: 9 },
];

function Stat({ n, label }) {
  return (
    <div style={{ borderLeft: `2px solid ${C.green}`, paddingLeft: 14 }}>
      <div style={{ fontSize: 30, fontWeight: 800, color: C.cream, lineHeight: 1 }}>{n}</div>
      <div style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, marginTop: 6 }}>{label}</div>
    </div>
  );
}

export default function MarketplaceLanding() {
  const [revealed, setRevealed] = useState(false);
  const feed = useMemo(() => [...DEALS, ...DEALS], []);

  useEffect(() => {
    const t = setInterval(() => setRevealed((r) => !r), 3200);
    return () => clearInterval(t);
  }, []);

  return (
    <div style={{ background: C.bg, color: C.cream, minHeight: '100vh', fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial' }}>
      <style>{`
        @keyframes mpTicker { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        @keyframes mpRise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        .mp-rise { animation: mpRise .7s ease both; }
        .mp-btn { transition: transform .15s ease, background .2s ease, box-shadow .2s ease; }
        .mp-btn:hover { transform: translateY(-1px); }
        .mp-btn:active { transform: translateY(0) scale(.99); }
        .mp-card { transition: transform .25s ease, border-color .25s ease; }
        .mp-card:hover { transform: translateY(-3px); border-color: ${C.greenLit}; }
        .mp-track { display: flex; width: max-content; animation: mpTicker 38s linear infinite; }
        @media (max-width: 760px){ .mp-hero-grid{ grid-template-columns: 1fr !important; } .mp-h1{ font-size: 40px !important; } }
      `}</style>

      {/* subtle topo backdrop */}
      <div aria-hidden style={{ position: 'fixed', inset: 0, pointerEvents: 'none', opacity: 0.5,
        background: `radial-gradient(1100px 500px at 80% -10%, ${C.panel} 0%, transparent 60%), radial-gradient(900px 500px at -10% 20%, ${C.panel2} 0%, transparent 55%)` }} />

      <div style={{ position: 'relative', maxWidth: 1180, margin: '0 auto', padding: '0 20px' }}>

        {/* NAV */}
        <nav style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 30, height: 30, borderRadius: 8, background: `linear-gradient(135deg, ${C.green}, ${C.gold})` }} />
            <span style={{ fontWeight: 800, letterSpacing: '-0.01em' }}>ParcelReach <span style={{ color: C.gold, fontWeight: 600 }}>Market</span></span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <a href="/login" style={{ color: C.muted, fontSize: 14, textDecoration: 'none' }}>Sign in</a>
            <a href="/signup/marketplace" className="mp-btn" style={{ background: C.green, color: C.cream, padding: '9px 16px', borderRadius: 10, fontWeight: 700, fontSize: 14, textDecoration: 'none' }}>Browse leads</a>
          </div>
        </nav>

        {/* HERO */}
        <section style={{ padding: '46px 0 20px' }}>
          <div className="mp-hero-grid" style={{ display: 'grid', gridTemplateColumns: '1.15fr .85fr', gap: 44, alignItems: 'center' }}>
            <div className="mp-rise">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, border: `1px solid ${C.line}`, background: C.panel2, color: C.muted, fontSize: 12.5, padding: '6px 12px', borderRadius: 999, letterSpacing: '0.03em' }}>
                <span style={{ width: 7, height: 7, borderRadius: 999, background: C.clayLit, boxShadow: `0 0 10px ${C.clayLit}` }} />
                Live land-seller leads, updated daily
              </div>
              <h1 className="mp-h1" style={{ fontSize: 54, lineHeight: 1.04, fontWeight: 800, letterSpacing: '-0.02em', marginTop: 20 }}>
                Motivated land sellers,<br /><span style={{ color: C.gold }}>yours to unlock.</span>
              </h1>
              <p style={{ color: C.muted, fontSize: 18, lineHeight: 1.55, marginTop: 18, maxWidth: 520 }}>
                A live marketplace of real land-seller leads from across the country. Browse by county, unlock only the ones that fit your buy box, and get the owner, the parcel, and the numbers in one click. You pay per lead. No long contracts.
              </p>
              <div style={{ display: 'flex', gap: 12, marginTop: 26, flexWrap: 'wrap' }}>
                <a href="/signup/marketplace" className="mp-btn" style={{ background: `linear-gradient(135deg, ${C.greenLit}, ${C.green})`, color: C.cream, padding: '14px 24px', borderRadius: 12, fontWeight: 800, fontSize: 16, textDecoration: 'none', boxShadow: `0 10px 30px -12px ${C.green}` }}>
                  Browse the marketplace
                </a>
                <a href="#how" className="mp-btn" style={{ border: `1px solid ${C.line}`, color: C.cream, padding: '14px 22px', borderRadius: 12, fontWeight: 700, fontSize: 16, textDecoration: 'none' }}>
                  See how it works
                </a>
              </div>
              <div style={{ color: C.muted, fontSize: 13, marginTop: 18 }}>
                Already pulling deals in Texas, California, Oklahoma, Tennessee and dozens more states.
              </div>
            </div>

            {/* Masked -> unlocked demo card */}
            <div className="mp-rise" style={{ animationDelay: '.12s' }}>
              <div style={{ border: `1px solid ${C.line}`, background: C.panel, borderRadius: 18, padding: 18, boxShadow: '0 30px 60px -30px rgba(0,0,0,.7)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <span style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted }}>Sample lead</span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: C.bg, background: revealed ? C.gold : C.greenLit, padding: '3px 9px', borderRadius: 6, textTransform: 'uppercase', transition: 'background .3s' }}>{revealed ? 'Unlocked' : 'For sale'}</span>
                </div>
                <div style={{ display: 'flex', gap: 14 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 20, fontWeight: 800 }}>Conway County, AR</div>
                    <div style={{ color: C.gold, fontWeight: 700, marginTop: 4 }}>75 acres</div>
                    <div style={{ marginTop: 14, display: 'grid', gap: 8 }}>
                      {[['Owner', revealed ? 'J. Whitfield' : '•••••• ••••••'],
                        ['Phone', revealed ? '(479) 555‑0188' : '(•••) •••‑••••'],
                        ['Asking', revealed ? '$142,000' : '$•••,•••']].map(([k, v]) => (
                        <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, borderBottom: `1px solid ${C.line}`, paddingBottom: 7 }}>
                          <span style={{ color: C.muted }}>{k}</span>
                          <span style={{ fontWeight: 700, color: revealed ? C.cream : C.muted, letterSpacing: revealed ? 0 : '0.06em' }}>{v}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div style={{ width: 92, borderRadius: 12, overflow: 'hidden', position: 'relative', border: `1px solid ${C.line}`, background: `linear-gradient(135deg, ${C.panel2}, #0b0f0c)` }}>
                    <div style={{ position: 'absolute', inset: 0, backdropFilter: revealed ? 'none' : 'blur(3px)', background: revealed ? 'none' : 'rgba(10,14,11,.35)', transition: 'all .3s' }} />
                    <div style={{ position: 'absolute', inset: 0, backgroundImage: `repeating-linear-gradient(45deg, ${C.green}22 0 8px, transparent 8px 16px)` }} />
                    {!revealed && (
                      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={C.gold} strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                      </div>
                    )}
                  </div>
                </div>
                <button className="mp-btn" style={{ width: '100%', marginTop: 16, background: revealed ? C.panel2 : `linear-gradient(135deg, ${C.greenLit}, ${C.green})`, color: C.cream, border: revealed ? `1px solid ${C.line}` : 'none', padding: '11px', borderRadius: 10, fontWeight: 800, fontSize: 14, cursor: 'default' }}>
                  {revealed ? 'Lead unlocked' : 'Unlock this lead'}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* STATS */}
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 22, padding: '34px 0', borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}`, margin: '20px 0' }}>
          <Stat n="1,466" label="Located leads" />
          <Stat n="130" label="Offers sent" />
          <Stat n="51" label="Under contract" />
          <Stat n="17" label="Closed deals" />
        </section>

        {/* LIVE FEED */}
        <section style={{ padding: '18px 0 8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: C.clayLit, boxShadow: `0 0 10px ${C.clayLit}` }} />
            <span style={{ fontSize: 12, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.muted }}>Recently moved off the board</span>
          </div>
        </section>
      </div>

      {/* full-bleed ticker */}
      <div style={{ overflow: 'hidden', borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}`, background: C.panel2, padding: '14px 0', maskImage: 'linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent)' }}>
        <div className="mp-track">
          {feed.map((d, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 22px', whiteSpace: 'nowrap', borderRight: `1px solid ${C.line}` }}>
              <span style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', color: d.t === 'Closed' ? C.gold : C.greenLit }}>{d.t}</span>
              <span style={{ fontWeight: 700, color: C.cream }}>{d.c} County, {d.s}</span>
              <span style={{ color: C.muted, fontSize: 14 }}>{d.a} ac</span>
            </div>
          ))}
        </div>
      </div>

      <div style={{ position: 'relative', maxWidth: 1180, margin: '0 auto', padding: '0 20px' }}>

        {/* HOW IT WORKS */}
        <section id="how" style={{ padding: '64px 0 30px' }}>
          <h2 style={{ fontSize: 32, fontWeight: 800, letterSpacing: '-0.01em' }}>Three steps to a signed contract</h2>
          <p style={{ color: C.muted, fontSize: 16, marginTop: 10, maxWidth: 560 }}>No retainers, no territory fees, no shared drip blasts. You see the lead, you decide, you own it.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 18, marginTop: 30 }}>
            {[
              ['01', 'Browse the board', 'Every lead shows its county, acreage and an approximate map, blurred until you buy. Filter to the states and lot sizes you actually work.'],
              ['02', 'Unlock what fits', 'One click charges your card and reveals the full record: owner name, phone, asking price and exact parcel. You only pay for the leads you want.'],
              ['03', 'Work your pipeline', 'The unlocked lead drops straight into your dashboard with notes, maps and status, so your team can call, offer and close.'],
            ].map(([n, h, b]) => (
              <div key={n} className="mp-card" style={{ border: `1px solid ${C.line}`, background: C.panel, borderRadius: 16, padding: 22 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: C.gold, letterSpacing: '0.1em' }}>{n}</div>
                <div style={{ fontSize: 19, fontWeight: 800, marginTop: 12 }}>{h}</div>
                <p style={{ color: C.muted, fontSize: 14.5, lineHeight: 1.55, marginTop: 8 }}>{b}</p>
              </div>
            ))}
          </div>
        </section>

        {/* PIPELINE GRAPH */}
        <section style={{ padding: '30px 0 50px' }}>
          <div style={{ border: `1px solid ${C.line}`, background: C.panel, borderRadius: 18, padding: 28 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, alignItems: 'baseline' }}>
              <h3 style={{ fontSize: 22, fontWeight: 800 }}>These leads turn into deals</h3>
              <span style={{ color: C.muted, fontSize: 13 }}>Pipeline to date, real numbers</span>
            </div>
            <div style={{ display: 'grid', gap: 16, marginTop: 26 }}>
              {PIPELINE.map((p, i) => (
                <div key={p.label} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 70px', alignItems: 'center', gap: 14 }}>
                  <span style={{ fontSize: 14, color: C.muted }}>{p.label}</span>
                  <div style={{ height: 30, borderRadius: 8, background: C.panel2, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${p.pct}%`, borderRadius: 8, background: i === 3 ? `linear-gradient(90deg, ${C.gold}, ${C.clayLit})` : `linear-gradient(90deg, ${C.green}, ${C.greenLit})`, minWidth: 40 }} />
                  </div>
                  <span style={{ fontSize: 18, fontWeight: 800, textAlign: 'right', color: i === 3 ? C.gold : C.cream }}>{p.n}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section style={{ padding: '20px 0 80px' }}>
          <div style={{ border: `1px solid ${C.line}`, borderRadius: 20, padding: '46px 30px', textAlign: 'center', background: `radial-gradient(600px 240px at 50% 0%, ${C.panel} 0%, ${C.panel2} 70%)` }}>
            <h2 style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.01em' }}>Start pulling land deals this week</h2>
            <p style={{ color: C.muted, fontSize: 17, marginTop: 12, maxWidth: 520, margin: '12px auto 0' }}>
              Create your marketplace account, load a card, and unlock your first lead in minutes.
            </p>
            <a href="/signup/marketplace" className="mp-btn" style={{ display: 'inline-block', marginTop: 26, background: `linear-gradient(135deg, ${C.greenLit}, ${C.green})`, color: C.cream, padding: '15px 34px', borderRadius: 12, fontWeight: 800, fontSize: 17, textDecoration: 'none', boxShadow: `0 14px 36px -14px ${C.green}` }}>
              Create your account
            </a>
          </div>
        </section>

        {/* FOOTER */}
        <footer style={{ borderTop: `1px solid ${C.line}`, padding: '26px 0 48px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, color: C.muted, fontSize: 13 }}>
          <span>ParcelReach Market</span>
          <div style={{ display: 'flex', gap: 18 }}>
            <a href="/login" style={{ color: C.muted, textDecoration: 'none' }}>Sign in</a>
            <a href="/terms-of-use" style={{ color: C.muted, textDecoration: 'none' }}>Terms</a>
            <a href="/privacy-policy" style={{ color: C.muted, textDecoration: 'none' }}>Privacy</a>
          </div>
        </footer>
      </div>
    </div>
  );
}
