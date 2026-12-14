'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect } from 'react';

const JOIN = '/signup/monthly';

export default function MarketplaceLanding() {
  useEffect(() => {
    fetch('/api/fb-conversion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventName: 'ViewContent', contentName: 'ParcelReach Marketplace', eventId: `vc_${Date.now()}` }),
    }).catch(() => {});
  }, []);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes fadeInUp { from { opacity: 0; transform: translateY(26px); } to { opacity: 1; transform: translateY(0); } }
        .animate-fade-in-up { animation: fadeInUp 0.8s ease-out forwards; }
        .animate-delay-100 { animation-delay: 0.1s; }
        .animate-delay-200 { animation-delay: 0.2s; }
        @keyframes prPing { 0% { transform: scale(.6); opacity: .9; } 70% { transform: scale(2.4); opacity: 0; } 100% { opacity: 0; } }
        @keyframes prScroll { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
      `}} />

      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 font-sans">
        {/* Nav */}
        <nav className="border-b border-slate-700">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 sm:py-4 flex justify-between items-center">
            <Image src="/parcelreach-logo.png" alt="ParcelReach" width={500} height={167} priority className="h-12 sm:h-20 lg:h-24 w-auto" />
            <Link href="/login" className="text-slate-300 hover:text-white font-medium transition-colors text-sm sm:text-base">Sign In</Link>
          </div>
        </nav>

        {/* Hero */}
        <section className="relative overflow-x-clip">
          <div className="relative max-w-7xl mx-auto px-3 sm:px-6 pt-10 sm:pt-16 lg:py-20">
            <div className="grid lg:grid-cols-2 gap-10 lg:gap-12 items-center">
              <div className="max-w-xl">
                <div className="flex items-center gap-3 animate-fade-in-up">
                  <span className="h-px w-10 bg-blue-400/50" />
                  <span className="text-[11px] sm:text-xs font-semibold tracking-[0.22em] uppercase text-slate-400">Live Motivated Seller Map &amp; In-House CRM</span>
                </div>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl xl:text-6xl font-bold leading-tight mt-4 mb-4 sm:mb-6 text-white animate-fade-in-up">
                  Access the Land Industry&apos;s First Live Motivated Seller Map.
                </h1>
                <p className="text-base sm:text-lg lg:text-xl text-slate-400 mb-6 sm:mb-8 leading-relaxed animate-fade-in-up animate-delay-100" style={{ opacity: 0 }}>
                  Real-time Google Search land sellers plotted on an interactive map, paired with our in-house acquisitions CRM. Inspect the area, acreage, and seller motivation, then click to unlock SMS-verified leads on demand.
                </p>
                <div className="animate-fade-in-up animate-delay-200 relative z-10" style={{ opacity: 0 }}>
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-32 bg-blue-500/20 blur-[60px] rounded-full pointer-events-none" />
                  <Link href={JOIN} className="relative inline-block w-full sm:w-auto text-center px-6 sm:px-9 py-4 sm:py-5 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 text-white font-bold text-base sm:text-xl rounded-lg transition-all transform hover:scale-105 shadow-2xl shadow-blue-500/40">
                    Get Instant Map &amp; CRM Access &middot; $497/mo
                  </Link>
                  <p className="text-slate-500 text-xs sm:text-sm mt-4">Strictly capped at 10 active operators (7 grandfathered, 3 seats currently open).</p>
                </div>
              </div>

              {/* Live map visual */}
              <div className="relative">
                <div className="relative rounded-xl overflow-hidden border-2 border-slate-600/50 shadow-2xl" style={{ transform: 'perspective(1800px) rotateY(-10deg) rotateX(2deg)' }}>
                  <Image src="/dash-map.png" alt="Live motivated seller map" width={1269} height={952} priority className="w-full h-auto" />
                  {/* animated pings */}
                  {[['24%', '52%'], ['73%', '40%'], ['55%', '66%'], ['86%', '58%']].map(([l, t], i) => (
                    <span key={i} className="absolute" style={{ left: l, top: t }}>
                      <span className="block w-3 h-3 rounded-full bg-blue-400" />
                      <span className="absolute inset-0 w-3 h-3 rounded-full bg-blue-400" style={{ animation: `prPing 2.6s ease-out ${i * 0.5}s infinite` }} />
                    </span>
                  ))}
                </div>
                <div className="absolute -inset-4 bg-blue-500/10 rounded-2xl blur-2xl -z-10" />
              </div>
            </div>
          </div>
        </section>

        {/* Operator proof (PLACEHOLDER carousel - real logos/headshots/stats to be supplied) */}
        <section className="py-12 sm:py-16 border-y border-slate-700 overflow-hidden">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 text-center">
            <h2 className="text-xl sm:text-3xl font-bold text-white leading-snug">
              Powered by the exact system generating multiple 7-figures for some of the industry&apos;s most seasoned land flippers and developers.
            </h2>
          </div>
          <div className="mt-8 sm:mt-10 relative">
            <div className="flex w-max" style={{ animation: 'prScroll 40s linear infinite' }}>
              {[...Array(2)].flatMap((_, pass) => (
                ['Partner Operator', 'Land Flipper', 'Development Group', 'Acquisitions Team', 'Dispo Partner', 'Land Fund'].map((label, i) => (
                  <div key={`${pass}-${i}`} className="flex-shrink-0 mx-3 sm:mx-5 flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-800/60 px-5 sm:px-7 py-4">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-500/40 to-slate-600 flex items-center justify-center text-white font-bold text-sm">{label[0]}</div>
                    <span className="text-slate-300 font-semibold whitespace-nowrap text-sm sm:text-base">{label}</span>
                  </div>
                ))
              ))}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section className="py-12 sm:py-20 lg:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <h2 className="text-2xl sm:text-4xl font-bold text-white text-center mb-10 sm:mb-16">How It Works</h2>
            <div className="grid md:grid-cols-3 gap-5 sm:gap-8">
              {[
                ['1', 'Watch the Map Light Up', 'Every time a landowner searches Google to sell their property, a glowing ping drops on the map in seconds.'],
                ['2', 'Check the Parcel Details', 'Inspect the general location, terrain, acreage, and motivation before you unlock.'],
                ['3', 'Push Straight Into Your CRM', 'Click to unlock the seller’s SMS-verified phone number and APN directly into your built-in acquisitions pipeline. Capped at 3 buyers total per ping.'],
              ].map(([n, h, b]) => (
                <div key={n} className="relative p-6 sm:p-8 rounded-xl bg-gradient-to-b from-slate-800 to-slate-800/80 border border-slate-700 shadow-xl shadow-black/20">
                  <div className="w-10 h-10 rounded-full bg-blue-500/20 text-blue-400 font-bold flex items-center justify-center mb-4">{n}</div>
                  <h3 className="text-lg sm:text-xl font-bold text-white mb-2">{h}</h3>
                  <p className="text-sm sm:text-base text-slate-400 leading-relaxed">{b}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* New leads, unlocked (real platform screenshots) */}
        <section className="py-12 sm:py-20 border-t border-slate-700">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="text-center mb-10 sm:mb-14">
              <h2 className="text-2xl sm:text-4xl font-bold text-white mb-3">New Leads, Unlocked</h2>
              <p className="text-sm sm:text-lg text-slate-400 max-w-2xl mx-auto leading-relaxed">
                Unlock a ping and the full record lands in your CRM: the owner, the exact parcel, the acreage and the exit. SMS-verified, ready to work.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-6 lg:gap-10 items-start">
              <div>
                <div className="rounded-xl overflow-hidden border border-emerald-600/40 shadow-xl bg-slate-800/40 p-3">
                  <Image src="/lead-new.png" alt="Unlocked lead in Forsyth County, North Carolina" width={718} height={248} className="w-full h-auto rounded-lg" />
                </div>
                <p className="text-center text-slate-400 text-sm mt-4"><span className="text-white font-semibold">Forsyth County, NC.</span> 1.6 acres, parcel mapped, exit set.</p>
              </div>
              <div>
                <div className="rounded-xl overflow-hidden border border-emerald-600/40 shadow-xl bg-slate-800/40 p-3">
                  <Image src="/lead-unlocked.png" alt="Unlocked lead in Sumter County, Florida" width={718} height={290} className="w-full h-auto rounded-lg" />
                </div>
                <p className="text-center text-slate-400 text-sm mt-4"><span className="text-white font-semibold">Sumter County, FL.</span> 17.3 acres, parcel mapped, exit set.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Included in membership */}
        <section className="py-12 sm:py-20 lg:py-24 border-t border-slate-700 relative overflow-hidden">
          <div className="absolute inset-0 opacity-25" style={{ backgroundImage: 'url(/topo-bg.png)', backgroundSize: 'cover', backgroundPosition: 'center' }} />
          <div className="max-w-5xl mx-auto px-4 sm:px-6 relative z-10">
            <h2 className="text-2xl sm:text-4xl font-bold text-white text-center mb-10 sm:mb-14">Included in Your $497/mo Membership</h2>
            <div className="grid sm:grid-cols-2 gap-5 sm:gap-6">
              {[
                ['Live Motivated Seller Map', 'Real-time access to the exact nationwide Google PPC feed behind 70+ closed land deals this year, dropped simultaneously with zero cherry-picking.'],
                ['In-House Acquisitions CRM', 'Manage your pipeline, automated follow-up texts and calls, offer tracking, and dispositions in one place. No extra CRM subscription needed.'],
                ['No Agency Retainers', 'Skip $3,500/month ad management fees. Only fund your lead wallet when you want to unlock pings on the map.'],
                ['SMS-Verified Data Guarantee', 'Every seller verifies their number by text before hitting the map. Bad number or listed on the MLS? Get an instant wallet credit.'],
              ].map(([h, b]) => (
                <div key={h} className="p-6 rounded-xl bg-slate-800/70 border border-slate-700">
                  <div className="flex items-start gap-3">
                    <svg className="w-5 h-5 text-blue-400 mt-1 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                    <div>
                      <h3 className="text-base sm:text-lg font-bold text-white mb-1.5">{h}</h3>
                      <p className="text-sm text-slate-400 leading-relaxed">{b}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="py-14 sm:py-24 border-t border-slate-700">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center">
            <h2 className="text-2xl sm:text-4xl lg:text-5xl font-bold text-white mb-4 sm:mb-6">Built for Active Land Operators.</h2>
            <p className="text-base sm:text-xl text-slate-400 mb-6 sm:mb-10 leading-relaxed">
              Membership is strictly capped at 10 operators, with 7 grandfathered seats reserved for our private partners and 3 spots currently open for the foreseeable future.
            </p>
            <Link href={JOIN} className="inline-block w-full sm:w-auto px-6 sm:px-10 py-4 sm:py-5 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 text-white font-bold text-base sm:text-xl rounded-lg transition-all transform hover:scale-105 shadow-lg">
              Start Using ParcelReach &middot; $497/mo
            </Link>
          </div>
        </section>

        {/* Footer */}
        <footer className="border-t border-slate-700 py-8 sm:py-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="flex flex-col md:flex-row justify-between items-center gap-4 sm:gap-6">
              <Image src="/parcelreach-logo.png" alt="ParcelReach" width={400} height={133} className="h-12 sm:h-16 w-auto" />
              <div className="flex flex-wrap justify-center gap-4 sm:gap-6 text-xs sm:text-sm">
                <Link href="/privacy-policy" className="text-slate-400 hover:text-white transition-colors">Privacy Policy</Link>
                <Link href="/terms-of-use" className="text-slate-400 hover:text-white transition-colors">Terms of Use</Link>
                <Link href="/refund-policy" className="text-slate-400 hover:text-white transition-colors">Refund Policy</Link>
              </div>
            </div>
            <div className="mt-6 sm:mt-8 pt-6 sm:pt-8 border-t border-slate-700 text-center text-xs sm:text-sm text-slate-500">
              <p>&copy; 2025 ParcelReach. All rights reserved.</p>
            </div>
          </div>
        </footer>
      </div>
    </>
  );
}
