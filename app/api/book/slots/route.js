import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { listOpenSlots, normalizePropertyKey } from '@/lib/booking';

// GET /api/book/slots?property=<key>
// Public availability for a property's calendar. Returns only OPEN slots (booked
// times are already removed), so the picker can simply render what comes back.
// Called cross-origin by the static land sites and the Go West wizard.

const ALLOWED_ORIGINS = [
  'https://gilbertranchtx.com', 'https://www.gilbertranchtx.com',
  'https://oakhillreserve.land', 'https://www.oakhillreserve.land',
  'https://gowestcapital.land', 'https://www.gowestcapital.land',
  'https://spokaneranchettes.com', 'https://www.spokaneranchettes.com',
  'https://delicate-bunny-782bc9.netlify.app',
  'https://harmonlandcompany.com', 'https://www.harmonlandcompany.com',
];

function corsHeaders(origin) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : '*';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  };
}

export async function OPTIONS(request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request.headers.get('origin')) });
}

export async function GET(request) {
  const cors = corsHeaders(request.headers.get('origin'));
  try {
    const url = new URL(request.url);
    const propertyKey = normalizePropertyKey(url.searchParams.get('property') || '');
    if (!propertyKey) return NextResponse.json({ ok: false, error: 'property required', slots: [] }, { status: 400, headers: cors });

    const sb = supabaseAdmin();
    const result = await listOpenSlots(sb, propertyKey);
    if (!result.ok) return NextResponse.json({ ok: false, error: result.error || 'unavailable', slots: [] }, { status: 400, headers: cors });

    return NextResponse.json({
      ok: true,
      property: propertyKey,
      kind: result.kind,
      tz: result.tz,
      slots: result.slots,   // [{ start_at, end_at, label, incentive }]
    }, { headers: cors });
  } catch (err) {
    console.error('[book/slots]', err);
    // Never hard-fail the picker: let the page fall back to its own slots.
    return NextResponse.json({ ok: false, error: err.message || 'slots failed', slots: [] }, { status: 500, headers: cors });
  }
}
