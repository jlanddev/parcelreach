'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect } from 'react';

const JOIN = '/signup/monthly';

// Real, anonymized recent seller counties (county-level only, no PII)
const PINGS = [
  ['Cheatham', 'TN', '3.2'], ['Worcester', 'MA', '54'], ['Conway', 'AR', '75'],
  ['Onslow', 'NC', '28'], ['Riverside', 'CA', '3.9'], ['Muskogee', 'OK', '11.5'],
  ['Nacogdoches', 'TX', '85'], ['Coosa', 'AL', '8.8'], ['Placer', 'CA', '15'], ['Camden', 'MO', '7.1'],
];

const PARTNERS = ['Land Exit Solutions', 'Go West Lands', 'Gibson Communities', 'Jones Capital', 'Quinn', 'Hodde Real Estate', 'Western States Communities', 'Pyramid Land', 'Land Systems', 'Rooster Capital'];

export default function MarketplaceLanding() {
  useEffect(() => {
    fetch('/api/fb-conversion', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventName: 'ViewContent', contentName: 'ParcelReach Marketplace', eventId: `vc_${Date.now()}` }),
    }).catch(() => {});
  }, []);

  const feed = [...PINGS, ...PINGS];

  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800;900&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />

      <style>{`
        :root {
          --bg:#0a0f1a; --bg2:#0d1526; --panel:#111c31; --panel2:#0f1829;
          --line:rgba(148,163,184,.14); --line2:rgba(148,163,184,.26);
          --ink:#f3f6fb; --muted:#9aa7bd; --faint:#64748b;
          --blue:#3b82f6; --blue2:#60a5fa; --signal:#f5a524; --good:#34d399;
        }
        .pr-root { background:var(--bg); color:var(--ink); font-family:Inter,ui-sans-serif,system-ui,sans-serif; -webkit-font-smoothing:antialiased; }
        .pr-root ::selection { background:rgba(59,130,246,.35); color:#fff; }
        .pr-disp { font-family:Archivo,Inter,sans-serif; letter-spacing:-0.03em; }
        .pr-root a:focus-visible, .pr-root button:focus-visible { outline:2px solid var(--blue2); outline-offset:3px; border-radius:8px; }
        .pr-root ::-webkit-scrollbar { width:11px; height:11px; }
        .pr-root ::-webkit-scrollbar-track { background:var(--bg2); }
        .pr-root ::-webkit-scrollbar-thumb { background:#243349; border-radius:99px; border:3px solid var(--bg2); }
        @keyframes prPing { 0%{transform:scale(.5);opacity:.95} 70%{transform:scale(2.6);opacity:0} 100%{opacity:0} }
        @keyframes prFeed { 0%{transform:translateY(0)} 100%{transform:translateY(-50%)} }
        @keyframes prRise { from{opacity:0;transform:translateY(20px)} to{opacity:1;transform:translateY(0)} }
        .pr-rise { animation:prRise .9s cubic-bezier(.16,1,.3,1) both; }
        .pr-cta { background:linear-gradient(180deg,#4b8cff,#2f6fe4); box-shadow:0 10px 24px -8px rgba(47,111,228,.6),inset 0 1px 0 rgba(255,255,255,.25); transition:transform .15s ease, box-shadow .2s ease; }
        .pr-cta:hover { transform:translateY(-2px); box-shadow:0 16px 34px -10px rgba(47,111,228,.7),inset 0 1px 0 rgba(255,255,255,.25); }
        .pr-cta:active { transform:translateY(0); }
        .pr-link { position:relative; }
        .pr-link::after { content:""; position:absolute; left:0; right:0; bottom:-3px; height:1px; background:var(--blue2); transform:scaleX(0); transform-origin:left; transition:transform .25s ease; }
        .pr-link:hover::after { transform:scaleX(1); }
        .pr-step-inner{display:grid;grid-template-columns:1fr;gap:28px;align-items:center}
        .pr-step-inner.has-img{grid-template-columns:1fr 300px}
        @media (max-width:860px){ .pr-hero{grid-template-columns:1fr !important} .pr-anchor{grid-template-columns:1fr !important} .pr-disp-xl{font-size:44px !important} .pr-step-inner.has-img{grid-template-columns:1fr !important} }
      `}</style>

      <div className="pr-root" style={{ minHeight: '100vh' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', padding: '0 22px' }}>

          {/* NAV */}
          <nav style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 0' }}>
            <Image src="/parcelreach-logo-tight.png" alt="ParcelReach" width={852} height={162} priority style={{ height: 46, width: 'auto' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--muted)' }}>
                <span style={{ width: 7, height: 7, borderRadius: 99, background: 'var(--signal)', boxShadow: '0 0 10px var(--signal)' }} />
                3 of 10 seats open
              </span>
              <Link href="/login" className="pr-link" style={{ color: 'var(--muted)', fontSize: 14, textDecoration: 'none' }}>Sign In</Link>
            </div>
          </nav>
        </div>

        {/* HERO */}
        <section style={{ borderTop: '1px solid var(--line)', background: 'radial-gradient(1200px 600px at 78% -5%, rgba(59,130,246,.10), transparent 60%)' }}>
          <div style={{ maxWidth: 1200, margin: '0 auto', padding: '0 22px' }}>
            <div className="pr-hero" style={{ display: 'grid', gridTemplateColumns: '1.02fr .98fr', gap: 52, alignItems: 'center', padding: '64px 0 72px' }}>
              <div className="pr-rise">
                <h1 className="pr-disp pr-disp-xl" style={{ fontSize: 60, fontWeight: 800, lineHeight: 1.02, color: 'var(--ink)' }}>
                  Access the Land Industry&apos;s First <span style={{ color: 'var(--blue2)' }}>Live Motivated Seller Map.</span>
                </h1>
                <p style={{ fontSize: 19, lineHeight: 1.55, color: 'var(--muted)', marginTop: 22, maxWidth: 540 }}>
                  Real-time Google Search land sellers plotted on an interactive map, paired with our in-house acquisitions CRM. Inspect the area, acreage, and seller motivation, then click to unlock SMS-verified leads on demand.
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginTop: 30, flexWrap: 'wrap' }}>
                  <Link href={JOIN} className="pr-cta pr-disp" style={{ color: '#fff', fontWeight: 700, fontSize: 17, padding: '16px 26px', borderRadius: 12, textDecoration: 'none', letterSpacing: '-0.01em' }}>
                    Get Instant Map &amp; CRM Access
                  </Link>
                  <a href="#how" className="pr-link" style={{ color: 'var(--ink)', fontSize: 16, fontWeight: 600, textDecoration: 'none' }}>See how it works</a>
                </div>
                {/* seat scarcity */}
                <div style={{ marginTop: 28, display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {Array.from({ length: 10 }).map((_, i) => (
                      <span key={i} style={{ width: 13, height: 13, borderRadius: 4, background: i < 7 ? 'var(--blue)' : 'transparent', border: i < 7 ? 'none' : '1.5px solid var(--signal)', boxShadow: i >= 7 ? 'inset 0 0 6px rgba(245,165,36,.5)' : 'none' }} />
                    ))}
                  </div>
                  <span style={{ fontSize: 13.5, color: 'var(--muted)' }}><span style={{ color: 'var(--ink)', fontWeight: 600 }}>7 grandfathered</span>, 3 seats open.</span>
                </div>
              </div>

              {/* LIVE MAP CONSOLE */}
              <div className="pr-rise" style={{ animationDelay: '.1s' }}>
                <div style={{ borderRadius: 18, overflow: 'hidden', border: '1px solid var(--line2)', background: 'var(--panel)', boxShadow: '0 40px 80px -30px rgba(0,0,0,.8), 0 2px 0 rgba(255,255,255,.03) inset' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 15px', borderBottom: '1px solid var(--line)', background: 'var(--panel2)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600, color: 'var(--ink)' }}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--good)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4.93 4.93a10 10 0 0 0 0 14.14M19.07 4.93a10 10 0 0 1 0 14.14M7.76 7.76a6 6 0 0 0 0 8.48M16.24 7.76a6 6 0 0 1 0 8.48" />
                        <circle cx="12" cy="12" r="1.7" fill="var(--good)" stroke="none" />
                      </svg>
                      Seller map
                    </span>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>nationwide feed</span>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <Image src="/dash-map.png" alt="Live motivated seller map" width={1269} height={952} priority style={{ width: '100%', height: 'auto', display: 'block' }} />
                    {[['24%', '52%'], ['73%', '40%'], ['55%', '66%'], ['86%', '58%'], ['38%', '46%']].map(([l, t], i) => (
                      <svg key={i} width="19" height="25" viewBox="0 0 24 32" style={{ position: 'absolute', left: l, top: t, transform: 'translate(-50%,-100%)', filter: 'drop-shadow(0 4px 5px rgba(0,0,0,.55))' }}>
                        <path d="M12 0C5.37 0 0 5.37 0 12c0 8.4 10.5 18.6 11.2 19.3a1.1 1.1 0 0 0 1.6 0C13.5 30.6 24 20.4 24 12 24 5.37 18.63 0 12 0z" fill="var(--signal)" />
                        <circle cx="12" cy="12" r="4.4" fill="#2a1c05" />
                      </svg>
                    ))}
                    {/* recent pings feed */}
                    <div style={{ position: 'absolute', right: 12, bottom: 12, width: 210, maxWidth: '58%', borderRadius: 12, border: '1px solid var(--line2)', background: 'rgba(10,15,26,.82)', backdropFilter: 'blur(6px)', overflow: 'hidden' }}>
                      <div style={{ padding: '8px 12px', fontSize: 10.5, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--muted)', borderBottom: '1px solid var(--line)' }}>Recent pings</div>
                      <div style={{ height: 112, overflow: 'hidden', maskImage: 'linear-gradient(180deg,transparent,#000 18%,#000 82%,transparent)' }}>
                        <div style={{ animation: 'prFeed 18s linear infinite' }}>
                          {feed.map(([c, s, a], i) => (
                            <div key={i} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, padding: '7px 12px' }}>
                              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c}, {s}</span>
                              <span style={{ fontSize: 11.5, color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{a} ac</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* LEAD QUALITY — real reason for selling */}
        <section style={{ borderTop: '1px solid var(--line)', padding: '84px 0' }}>
          <div className="pr-anchor" style={{ maxWidth: 1080, margin: '0 auto', padding: '0 22px', display: 'grid', gridTemplateColumns: '0.95fr 1.05fr', gap: 52, alignItems: 'center' }}>
            <div>
              <h2 className="pr-disp" style={{ fontSize: 40, fontWeight: 800, color: 'var(--ink)', lineHeight: 1.05 }}>Every ping is a qualified seller.</h2>
              <p style={{ color: 'var(--muted)', fontSize: 17.5, lineHeight: 1.6, marginTop: 20, maxWidth: 470 }}>
                No scraped lists. No cold records. Every lead is a landowner who searched Google to sell and told us, in their own words, exactly why. Highly curated Pay-Per-Click leads, SMS-verified before they ever reach your map.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 26, marginTop: 28 }}>
                {[['Pay-Per-Click', 'Google-search intent, never scraped'], ['Qualified reason', 'Every seller states why they’re selling'], ['SMS-verified', 'Number confirmed by text']].map(([h, b]) => (
                  <div key={h} style={{ maxWidth: 160 }}>
                    <div className="pr-disp" style={{ color: 'var(--ink)', fontWeight: 700, fontSize: 15 }}>{h}</div>
                    <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 3, lineHeight: 1.4 }}>{b}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div style={{ borderRadius: 16, border: '1px solid var(--line2)', background: 'var(--panel)', padding: 22, boxShadow: '0 30px 60px -30px rgba(0,0,0,.8)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <span style={{ fontSize: 11.5, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--muted)' }}>Seller intake &middot; Medina County, TX</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--good)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M8 12l3 3 5-5" /></svg>
                    Verified
                  </span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600, marginBottom: 8 }}>Why are you selling?</div>
                <div style={{ borderRadius: 10, border: '1px solid var(--line)', background: 'var(--panel2)', padding: '15px 16px', color: 'var(--ink)', fontSize: 15.5, lineHeight: 1.55 }}>
                  {`“My sister and I inherited 16 acres just outside of San Antonio and it’s a bit much for us to handle right now.”`}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 15, flexWrap: 'wrap' }}>
                  {['Inherited', '10-20 acres', 'Owner-stated'].map((t) => (
                    <span key={t} style={{ fontSize: 12, color: 'var(--muted)', border: '1px solid var(--line2)', borderRadius: 99, padding: '4px 11px' }}>{t}</span>
                  ))}
                </div>
              </div>
              <p style={{ color: 'var(--faint)', fontSize: 12, marginTop: 12, textAlign: 'center' }}>Real owner response from a recent inherited lead. Name withheld.</p>
            </div>
          </div>
        </section>

        {/* OPERATOR PROOF (placeholder — real assets pending) */}
        <section style={{ borderTop: '1px solid var(--line)', padding: '52px 0', background: 'var(--bg2)' }}>
          <div style={{ maxWidth: 940, margin: '0 auto', padding: '0 22px', textAlign: 'center' }}>
            <h2 className="pr-disp" style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.3, color: 'var(--ink)' }}>
              Powered by the exact system generating multiple 7-figures for some of the industry&apos;s most seasoned land flippers and developers.
            </h2>
          </div>
          <div style={{ marginTop: 36, overflow: 'hidden', maskImage: 'linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent)' }}>
            <div style={{ display: 'flex', width: 'max-content', alignItems: 'center', gap: 18, paddingLeft: 22, animation: 'prScrollX 46s linear infinite' }}>
              {[...Array(2)].flatMap((_, p) => PARTNERS.map((name, i) => {
                const id = `${p}-${i}`;
                const w = Math.round(name.length * 12.4 + 52);
                const h = 46;
                return (
                  <svg key={id} width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ flexShrink: 0, display: 'block', filter: 'drop-shadow(0 12px 22px rgba(0,0,0,.55))' }}>
                    <defs>
                      <mask id={`cut-${id}`}>
                        <rect x="0" y="0" width={w} height={h} rx="11" fill="#fff" />
                        <text x="50%" y="52%" dominantBaseline="middle" textAnchor="middle" fontFamily="Archivo, Inter, sans-serif" fontWeight="800" fontSize="19" letterSpacing="-0.2" fill="#000">{name}</text>
                      </mask>
                    </defs>
                    <rect x="0" y="0" width={w} height={h} rx="11" fill="#0b1220" />
                    <g mask={`url(#cut-${id})`}>
                      <rect x="0" y="0" width={w} height={h} rx="11" fill="#cdd5e0" />
                      <image href="/topo-lines.png" x="0" y={-h * 1.2} width={w} height={h * 3} preserveAspectRatio="xMidYMid slice" opacity="0.9" style={{ mixBlendMode: 'multiply' }} />
                    </g>
                    <rect x="0.5" y="0.5" width={w - 1} height={h - 1} rx="10.5" fill="none" stroke="rgba(255,255,255,.16)" />
                  </svg>
                );
              }))}
            </div>
          </div>
        </section>
        <style>{`@keyframes prScrollX{0%{transform:translateX(0)}100%{transform:translateX(-50%)}}`}</style>

        {/* HOW IT WORKS */}
        <section id="how" style={{ borderTop: '1px solid var(--line)', padding: '84px 0' }}>
          <div style={{ maxWidth: 1060, margin: '0 auto', padding: '0 22px' }}>
            <h2 className="pr-disp" style={{ fontSize: 40, fontWeight: 800, color: 'var(--ink)', marginBottom: 14 }}>From ping to pipeline.</h2>
            <p style={{ color: 'var(--muted)', fontSize: 18, lineHeight: 1.6, marginBottom: 22, maxWidth: 700 }}>
              We&apos;ve spent hundreds of thousands of dollars filtering and qualifying the highest-intent leads in the land industry. All the hard work is done on our end and hand-delivered straight to your map and CRM.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap', marginBottom: 52 }}>
              <span style={{ fontSize: 12.5, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.12em', marginRight: 4 }}>Backbone for firms doing</span>
              {['Land Flips', 'Land Banking', 'Minor Subdivisions', 'Major Subdivisions', 'Commercial Development'].map((t) => (
                <span key={t} style={{ fontSize: 13.5, color: 'var(--ink)', border: '1px solid var(--line2)', borderRadius: 99, padding: '6px 14px', background: 'var(--panel)' }}>{t}</span>
              ))}
            </div>

            <div style={{ display: 'grid', gap: 0 }}>
              {[
                ['01', 'Watch the map light up', 'Every time a landowner searches Google to sell their property, a glowing ping drops on the map in seconds.', null],
                ['02', 'Check the parcel details', 'Inspect the general location, terrain, acreage, and motivation before you unlock.', '/lead-new.png'],
                ['03', 'Push straight into your CRM', 'Click to unlock the seller’s SMS-verified phone number and APN directly into your built-in acquisitions pipeline. Capped at 3 buyers total per ping.', '/lead-unlocked.png'],
              ].map(([n, h, b, img], i) => (
                <div key={n} style={{ display: 'grid', gridTemplateColumns: '58px 1fr', gap: 22, padding: '26px 0', borderTop: i === 0 ? 'none' : '1px solid var(--line)' }}>
                  <div className="pr-disp" style={{ fontSize: 30, fontWeight: 800, color: 'var(--blue2)', fontVariantNumeric: 'tabular-nums' }}>{n}</div>
                  <div className={`pr-step-inner${img ? ' has-img' : ''}`}>
                    <div>
                      <h3 className="pr-disp" style={{ fontSize: 23, fontWeight: 700, color: 'var(--ink)', marginBottom: 8 }}>{h}</h3>
                      <p style={{ color: 'var(--muted)', fontSize: 16, lineHeight: 1.55, maxWidth: 520 }}>{b}</p>
                    </div>
                    {img && (
                      <div style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid var(--line2)', background: 'var(--panel)', padding: 8, boxShadow: '0 24px 48px -28px rgba(0,0,0,.8)' }}>
                        <Image src={img} alt={h} width={718} height={290} style={{ width: '100%', height: 'auto', borderRadius: 7 }} />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* MOAT */}
        <section style={{ borderTop: '1px solid var(--line)', padding: '84px 0', background: 'var(--bg2)' }}>
          <div className="pr-anchor" style={{ maxWidth: 1060, margin: '0 auto', padding: '0 22px', display: 'grid', gridTemplateColumns: '0.92fr 1.08fr', gap: 54, alignItems: 'start' }}>
            <div>
              <h2 className="pr-disp" style={{ fontSize: 42, fontWeight: 800, color: 'var(--ink)', lineHeight: 1.04 }}>You can&apos;t shortcut this.</h2>
              <p style={{ color: 'var(--muted)', fontSize: 17.5, lineHeight: 1.6, marginTop: 20, maxWidth: 430 }}>
                Standing this up yourself means years of groundwork and six figures in spend before a single clean lead reaches you. We already did it. Membership plugs you straight into the finished pipeline.
              </p>
              <Link href={JOIN} className="pr-cta pr-disp" style={{ display: 'inline-block', marginTop: 28, color: '#fff', fontWeight: 700, fontSize: 16, padding: '15px 26px', borderRadius: 11, textDecoration: 'none' }}>Claim Your Seat</Link>
            </div>
            <div style={{ display: 'grid', gap: 0 }}>
              {[
                [<svg key="s" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l7 3v5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6l7-3z" /><path d="M9 12l2 2 4-4" /></svg>, 'Years of ad-platform trust', 'It takes years to earn standing with Google and Meta at this volume. One policy strike kills the flow. Ours stays clean and keeps scaling.'],
                [<svg key="t" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /><path d="M16 7h5v5" /></svg>, 'Market share you can’t out-bid overnight', 'We compete for motivated land sellers at a scale most operators can’t reach, so the strongest searches surface on our map first.'],
                [<svg key="l" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>, 'Compliance built in', 'SMS consent, number verification, and ad-policy compliance are handled. The expensive, unglamorous work that keeps the pipe legal and clean.'],
                [<svg key="k" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 13l9 5 9-5" /></svg>, 'Six figures already spent', 'Hundreds of thousands of dollars and years of optimization, already invested in lead quality. You plug straight into the result.'],
              ].map(([icon, h, b], i) => (
                <div key={h} style={{ display: 'grid', gridTemplateColumns: '30px 1fr', gap: 16, padding: '21px 0', borderTop: i === 0 ? 'none' : '1px solid var(--line)' }}>
                  <span style={{ color: 'var(--blue2)', marginTop: 2 }}>{icon}</span>
                  <div>
                    <h3 className="pr-disp" style={{ fontSize: 18, fontWeight: 700, color: 'var(--ink)', marginBottom: 5 }}>{h}</h3>
                    <p style={{ color: 'var(--muted)', fontSize: 15, lineHeight: 1.55 }}>{b}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* INCLUDED + GUARANTEE */}
        <section style={{ borderTop: '1px solid var(--line)', padding: '84px 0' }}>
          <div style={{ maxWidth: 1060, margin: '0 auto', padding: '0 22px', display: 'grid', gridTemplateColumns: '1fr', gap: 44 }}>
            <div>
              <h2 className="pr-disp" style={{ fontSize: 34, fontWeight: 800, color: 'var(--ink)', marginBottom: 32 }}>Everything in your $497/mo membership.</h2>
              <div style={{ display: 'grid', gap: 0 }}>
                {[
                  ['Live motivated seller map', 'Real-time access to the exact nationwide Google PPC feed behind 70+ closed land deals this year, dropped simultaneously with zero cherry-picking.'],
                  ['In-house acquisitions CRM', 'Manage your pipeline, automated follow-up texts and calls, offer tracking, and dispositions in one place. No extra CRM subscription needed.'],
                  ['No agency retainers', 'Skip $3,500/month ad management fees. Only fund your lead wallet when you want to unlock pings on the map.'],
                  ['SMS-verified data guarantee', 'Every seller verifies their number by text before hitting the map. Bad number or listed on the MLS? Get an instant wallet credit.'],
                ].map(([h, b], i) => (
                  <div key={h} style={{ display: 'grid', gridTemplateColumns: '28px 1fr', gap: 16, padding: '22px 0', borderTop: i === 0 ? 'none' : '1px solid var(--line)' }}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--good)" strokeWidth="2.5" style={{ marginTop: 2 }}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                    <div>
                      <h3 className="pr-disp" style={{ fontSize: 19, fontWeight: 700, color: 'var(--ink)', marginBottom: 6 }}>{h}</h3>
                      <p style={{ color: 'var(--muted)', fontSize: 15.5, lineHeight: 1.55, maxWidth: 680 }}>{b}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* BOTTOM CTA */}
        <section style={{ borderTop: '1px solid var(--line)', padding: '96px 0', background: 'radial-gradient(900px 400px at 50% 120%, rgba(59,130,246,.14), transparent 60%)' }}>
          <div style={{ maxWidth: 680, margin: '0 auto', padding: '0 22px', textAlign: 'center' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--signal)', marginBottom: 20 }}>
              <span style={{ width: 7, height: 7, borderRadius: 99, background: 'var(--signal)', boxShadow: '0 0 10px var(--signal)' }} />
              3 of 10 seats open
            </div>
            <h2 className="pr-disp pr-disp-xl" style={{ fontSize: 48, fontWeight: 800, lineHeight: 1.05, color: 'var(--ink)' }}>Built for active land operators.</h2>
            <p style={{ color: 'var(--muted)', fontSize: 18, lineHeight: 1.55, marginTop: 18 }}>
              Membership is strictly capped at 10 operators, with 7 grandfathered seats reserved for our private partners and 3 spots currently open for the foreseeable future.
            </p>
            <Link href={JOIN} className="pr-cta pr-disp" style={{ display: 'inline-block', marginTop: 30, color: '#fff', fontWeight: 700, fontSize: 18, padding: '17px 34px', borderRadius: 12, textDecoration: 'none' }}>
              Start Using ParcelReach
            </Link>
          </div>
        </section>

        {/* FOOTER */}
        <footer style={{ borderTop: '1px solid var(--line)', padding: '30px 0 48px' }}>
          <div style={{ maxWidth: 1200, margin: '0 auto', padding: '0 22px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
            <Image src="/parcelreach-logo-tight.png" alt="ParcelReach" width={852} height={162} style={{ height: 32, width: 'auto' }} />
            <div style={{ display: 'flex', gap: 22, fontSize: 13.5 }}>
              <Link href="/privacy-policy" className="pr-link" style={{ color: 'var(--muted)', textDecoration: 'none' }}>Privacy</Link>
              <Link href="/terms-of-use" className="pr-link" style={{ color: 'var(--muted)', textDecoration: 'none' }}>Terms</Link>
              <Link href="/refund-policy" className="pr-link" style={{ color: 'var(--muted)', textDecoration: 'none' }}>Refund</Link>
            </div>
          </div>
          <div style={{ maxWidth: 1200, margin: '0 auto', padding: '22px 22px 0', color: 'var(--faint)', fontSize: 12.5, borderTop: '1px solid var(--line)', marginTop: 24 }}>&copy; 2026 ParcelReach. All rights reserved.</div>
        </footer>
      </div>
    </>
  );
}
