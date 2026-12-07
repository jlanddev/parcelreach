import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { autosendForLead, runPartnerAutosend } from '@/lib/partnerAutosend';

// POST /api/campaigns/partner-autosend  { leadId }
// Fired the instant a lead is mapped in the CRM. If the "Partner Auto-Send"
// campaign is active and the lead qualifies (new seller inflow, mapped, created
// after go-live, not already pushed), it goes straight to the configured partner
// boards with the map. No-op + safe if the campaign is off or the lead doesn't
// qualify. Idempotent, so the client can fire it freely.
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const sb = supabaseAdmin();
    // Backstop sweep: catches any lead whose instant send was missed (endpoint
    // hiccup, etc). Driven by a pg_cron job so it never depends on the Netlify
    // scheduler. Idempotent, so it only ever sends leads still missing a board.
    if (body && body.sweep) {
      const r = await runPartnerAutosend(sb, Number(body.limit) || 25);
      return NextResponse.json({ ok: true, sweep: true, ...r });
    }
    const { leadId } = body || {};
    if (!leadId) return NextResponse.json({ error: 'Missing leadId' }, { status: 400 });
    const r = await autosendForLead(sb, leadId);
    return NextResponse.json({ ok: true, ...r });
  } catch (err) {
    console.error('[partner-autosend]', err);
    // Never surface as a hard error to the mapping UI; mapping already succeeded.
    return NextResponse.json({ ok: false, error: err.message || 'autosend failed' }, { status: 200 });
  }
}
