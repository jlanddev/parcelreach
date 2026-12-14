'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect } from 'react';

export default function MarketplaceLanding() {
  // Track ViewContent on page load (for Facebook ads to this page)
  useEffect(() => {
    fetch('/api/fb-conversion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventName: 'ViewContent',
        contentName: 'ParcelReach Marketplace',
        eventId: `vc_${Date.now()}`,
      }),
    }).catch(() => {});
  }, []);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes fadeInUp { from { opacity: 0; transform: translateY(26px); } to { opacity: 1; transform: translateY(0); } }
        .animate-fade-in-up { animation: fadeInUp 0.8s ease-out forwards; }
        .animate-delay-100 { animation-delay: 0.1s; }
        .animate-delay-200 { animation-delay: 0.2s; }
      `}} />

      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 font-sans">
        {/* Navigation */}
        <nav className="border-b border-slate-700">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 sm:py-4 flex justify-between items-center">
            <Image src="/parcelreach-logo.png" alt="ParcelReach" width={500} height={167} priority className="h-12 sm:h-20 lg:h-24 w-auto" />
            <Link href="/login" className="text-slate-300 hover:text-white font-medium transition-colors text-sm sm:text-base">Sign In</Link>
          </div>
        </nav>

        {/* Hero */}
        <section className="relative overflow-x-clip">
          <div className="relative max-w-7xl mx-auto px-3 sm:px-6 pt-10 sm:pt-16 lg:py-24">
            <div className="grid lg:grid-cols-2 gap-10 lg:gap-12 items-center">
              <div className="max-w-xl">
                <h1 className="text-3xl sm:text-4xl lg:text-5xl xl:text-6xl font-bold leading-tight mb-4 sm:mb-6 text-white animate-fade-in-up">
                  Tap Into America&apos;s Most Proven Land Pipeline
                </h1>
                <p className="text-base sm:text-lg lg:text-xl text-slate-400 mb-6 sm:mb-8 leading-relaxed animate-fade-in-up animate-delay-100" style={{ opacity: 0 }}>
                  Access our battle-tested PPC campaigns that have generated millions in land deals nationwide. Premium leads in premium locations, ready when you are.
                </p>
                <div className="animate-fade-in-up animate-delay-200 relative z-10" style={{ opacity: 0 }}>
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-32 bg-blue-500/20 blur-[60px] rounded-full pointer-events-none" />
                  <Link href="/signup/marketplace" className="relative inline-block w-full sm:w-auto text-center px-6 sm:px-10 py-4 sm:py-5 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 text-white font-bold text-base sm:text-xl rounded-lg transition-all transform hover:scale-105 shadow-2xl shadow-blue-500/40">
                    Browse the Marketplace
                  </Link>
                </div>
              </div>

              {/* Hero visual: real dashboard map (no personal data) */}
              <div className="relative">
                <div className="relative rounded-xl overflow-hidden border-2 border-slate-600/50 shadow-2xl" style={{ transform: 'perspective(1800px) rotateY(-10deg) rotateX(2deg)' }}>
                  <Image src="/dash-map.png" alt="ParcelReach deal map" width={1269} height={952} priority className="w-full h-auto" />
                </div>
                <div className="absolute -inset-4 bg-blue-500/10 rounded-2xl blur-2xl -z-10" />
              </div>
            </div>
          </div>
        </section>

        {/* Locked -> Unlocked proof (real platform screenshots) */}
        <section className="py-12 sm:py-20 border-t border-slate-700">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="text-center mb-10 sm:mb-14">
              <h2 className="text-2xl sm:text-4xl font-bold text-white mb-3">Locked until you buy</h2>
              <p className="text-sm sm:text-lg text-slate-400 max-w-2xl mx-auto leading-relaxed">
                Every lead on the board shows only its county, acreage and price. Unlock it and the full record is yours: the owner, the parcel lines and the details your team needs to make the call.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-6 lg:gap-10 items-start">
              <div>
                <div className="rounded-xl overflow-hidden border border-slate-700 shadow-xl bg-slate-800/40 p-3">
                  <Image src="/lead-locked.png" alt="Locked lead: county and price only" width={718} height={386} className="w-full h-auto rounded-lg" />
                </div>
                <p className="text-center text-slate-400 text-sm mt-4"><span className="text-white font-semibold">Before.</span> County, acreage and price. Nothing else.</p>
              </div>
              <div>
                <div className="rounded-xl overflow-hidden border border-emerald-600/40 shadow-xl bg-slate-800/40 p-3">
                  <Image src="/lead-unlocked.png" alt="Unlocked lead: owner and parcel revealed" width={718} height={290} className="w-full h-auto rounded-lg" />
                </div>
                <p className="text-center text-slate-400 text-sm mt-4"><span className="text-white font-semibold">After.</span> Owner, exact parcel, acreage and exit. One click.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Stats */}
        <section className="py-12 sm:py-20 lg:py-24 relative overflow-hidden border-t border-slate-700">
          <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'url(/topo-bg.png)', backgroundSize: 'cover', backgroundPosition: 'center' }} />
          <div className="absolute inset-0 bg-gradient-to-b from-slate-900/50 via-transparent to-slate-900/50" />
          <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10">
            <h2 className="text-2xl sm:text-3xl lg:text-5xl font-bold text-white text-center mb-8 sm:mb-16">Premium Pipeline Performance</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-8 lg:gap-12">
              {[
                ['Highly Vetted Leads', 'Premium properties in premium locations with motivated sellers ready to transact.'],
                ['1 in 10 Close Rate', 'Consistent results from our proven system.'],
                ['8-10x ROI on Ad Spend', 'Years of optimization working for you from day one.'],
              ].map(([h, b]) => (
                <div key={h} className="relative text-center p-5 sm:p-8 rounded-xl bg-gradient-to-b from-slate-800 to-slate-800/80 border border-slate-700 shadow-xl shadow-black/20">
                  <div className="absolute top-0 left-1/2 -translate-x-1/2 w-16 h-1 bg-gradient-to-r from-transparent via-blue-500 to-transparent rounded-full" />
                  <h3 className="text-lg sm:text-2xl font-bold text-white mb-2 sm:mb-3">{h}</h3>
                  <p className="text-sm sm:text-base text-slate-400 leading-relaxed">{b}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Your Dashboard, Your Deals */}
        <section className="py-12 sm:py-20 lg:py-24 border-t border-slate-700">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="grid lg:grid-cols-2 gap-8 lg:gap-16 items-center">
              <div className="order-2 lg:order-1">
                <div className="rounded-xl sm:rounded-2xl overflow-hidden" style={{ background: 'rgba(20, 28, 40, 0.9)', border: '1px solid rgba(255, 255, 255, 0.1)', boxShadow: '0 25px 50px rgba(0, 0, 0, 0.5)' }}>
                  <div className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-3 border-b border-white/5">
                    <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full" style={{ background: '#ff5f57' }} />
                    <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full" style={{ background: '#febc2e' }} />
                    <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full" style={{ background: '#28c840' }} />
                    <span className="ml-2 sm:ml-3 text-xs sm:text-sm text-slate-500">Available Deals</span>
                  </div>
                  <div className="p-3 sm:p-4">
                    {[
                      ['Hill County, Texas', '50 Acres - Rural Subdivision', '4 Tracts', 'bg-blue-500/20 text-blue-400'],
                      ['Davidson County, TN', '3.3 Acres - Residential Dev', '33 Homes', 'bg-emerald-500/20 text-emerald-400'],
                      ['Garfield County, MT', '28 Acres - Land Flip', 'Quick Turn', 'bg-purple-500/20 text-purple-400'],
                    ].map(([loc, det, tag, tagc], i) => (
                      <div key={loc}>
                        {i > 0 && <div className="h-px my-2 sm:my-3" style={{ background: 'rgba(255,255,255,0.05)' }} />}
                        <div className="flex items-center justify-between p-3 sm:p-4 rounded-lg border-l-2" style={{ borderColor: '#c9a962', background: 'rgba(255,255,255,0.03)' }}>
                          <div className="min-w-0 flex-1">
                            <p className="text-white font-semibold text-sm sm:text-base">{loc}</p>
                            <p className="text-slate-500 text-xs sm:text-sm truncate">{det}</p>
                          </div>
                          <div className="text-right ml-2 flex-shrink-0">
                            <span className={`inline-block px-2 sm:px-3 py-1 rounded-full text-[10px] sm:text-xs font-medium ${tagc}`}>{tag}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="order-1 lg:order-2">
                <h2 className="text-2xl sm:text-4xl lg:text-5xl font-bold text-white mb-4 sm:mb-8 leading-tight">Your Dashboard, Your Deals</h2>
                <p className="text-sm sm:text-lg text-slate-400 leading-relaxed">
                  Log into your dashboard and see exactly what&apos;s available. Fresh leads with timestamps, location details, acreage specs, and all the intel you need to move fast.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="py-12 sm:py-20 lg:py-24 border-t border-slate-700">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center">
            <h2 className="text-2xl sm:text-4xl lg:text-5xl font-bold text-white mb-4 sm:mb-6">Ready to Access Premium Land Leads?</h2>
            <p className="text-base sm:text-xl text-slate-400 mb-6 sm:mb-10">Create your marketplace account and unlock your first lead in minutes.</p>
            <Link href="/signup/marketplace" className="inline-block w-full sm:w-auto px-6 sm:px-10 py-4 sm:py-5 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 text-white font-bold text-base sm:text-xl rounded-lg transition-all transform hover:scale-105 shadow-lg">
              Browse the Marketplace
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
