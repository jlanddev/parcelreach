import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { normalizePropertyKey } from '@/lib/booking';
import { getTourSequence } from '@/lib/tourSequence';

// GET /api/book/<booking id>
// Public, read-only details for a single booking, used by the tour card page
// (oakhillreserve.land/tour/<id>). Returns the tour time + the property's
// meeting/guide info only. No buyer PII is exposed: the card shows the tour,
// not the person. The booking id is an unguessable UUID.

// Per-property card info. Placeholders Jordan still owes (gate pin, drive times,
// deed PDF) live here for now; a booking_settings row can override later.
const PROPERTY_INFO = {
  'oak-hill-reserve': {
    name: 'Oak Hill Reserve', slug: 'oak-hill-reserve',
    gate_query: 'Brown College Ln, Washington County, TX',   // exact gate pin TBD
    agent: 'William "Boo" Christensen', agent_phone: '+19792778426', agent_email: 'boo@realtorboo.com',
    drive_times: {},            // { chappell_hill:'12 min', brenham:'18 min', houston:'1 hr 15 min' } when Jordan sends
    deed_url: null,             // deed restrictions PDF when Jordan sends
    reschedule_url: null,       // defaults to the site's reschedule flow
  },
  'gilbert-ranch': {
    name: 'Gilbert Ranch', slug: 'gilbert-ranch',
    gate_query: null, agent: null, agent_phone: null, agent_email: null,
    drive_times: {}, deed_url: null, reschedule_url: null,
  },
  'spokane-ranchettes': {
    name: 'Spokane Ranchettes', slug: 'spokane-ranchettes',
    gate_query: 'S Harrison Rd, Cheney, WA 99008',            // exact meeting point TBD from Mindy
    agent: 'Mindy Jo Lyons', agent_phone: '+17139315872', agent_email: null,  // placeholder cell (Jordan's) until Mindy's real # is in
    drive_times: {}, deed_url: null, reschedule_url: null,
  },
  'go-west': { name: 'Go West', slug: 'go-west' },
};

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function GET(_request, { params }) {
  try {
    const p = await params; // Next dynamic route params are async
    const id = p?.id;
    if (!id) return NextResponse.json({ ok: false, error: 'id required' }, { status: 400, headers: cors });
    const sb = supabaseAdmin();
    const { data, error } = await sb.from('bookings')
      .select('id, property_key, kind, start_at, end_at, status')
      .eq('id', id).maybeSingle();
    if (error || !data) return NextResponse.json({ ok: false, error: 'not found' }, { status: 404, headers: cors });

    const key = normalizePropertyKey(data.property_key);
    let info = PROPERTY_INFO[key] || { name: data.property_key, slug: key };
    const seq = await getTourSequence(sb, key);
    if (seq.gate_pin) info = { ...info, gate_query: seq.gate_pin };
    return NextResponse.json({
      ok: true,
      booking: {
        id: data.id, kind: data.kind, status: data.status,
        start_at: data.start_at, end_at: data.end_at,
        property: info,
      },
    }, { headers: cors });
  } catch (err) {
    console.error('[book/:id]', err);
    return NextResponse.json({ ok: false, error: err.message || 'failed' }, { status: 500, headers: cors });
  }
}
