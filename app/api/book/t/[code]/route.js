import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getTourSequence } from '@/lib/tourSequence';

// GET /api/book/t/<code>
// Resolves the short tour code (from the SMS link oakhillreserve.land/t/<code>)
// to the booking's tour time + property info, so the tour card can fill itself.
// Read-only, no buyer PII. The code lives on the lead's form_data.tour_code.

const PROPERTY_INFO = {
  'oak-hill-reserve': {
    name: 'Oak Hill Reserve', slug: 'oak-hill-reserve',
    gate_query: 'Brown College Ln, Washington County, TX',
    agent: 'William "Boo" Christensen', agent_phone: '+19792778426',
    drive_times: {}, deed_url: null, reschedule_url: null,
  },
  'gilbert-ranch': {
    name: 'Gilbert Ranch', slug: 'gilbert-ranch',
    gate_query: 'Gilbert Ranch, Houston County, TX',
    agent: null, agent_phone: null, drive_times: {}, deed_url: null, reschedule_url: null,
  },
  'spokane-ranchettes': {
    name: 'Spokane Ranchettes', slug: 'spokane-ranchettes',
    gate_query: 'S Harrison Rd, Cheney, WA 99008',            // exact meeting point TBD from Mindy
    agent: 'Mindy Jo Lyons', agent_phone: '+17139315872',     // placeholder cell (Jordan's) until Mindy's real # is in
    drive_times: {}, deed_url: null, reschedule_url: null,
  },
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
    const code = String(p?.code || '').toLowerCase();
    if (!code || !/^[a-z0-9]{3,12}$/.test(code)) {
      return NextResponse.json({ ok: false, error: 'bad code' }, { status: 400, headers: cors });
    }
    const sb = supabaseAdmin();
    const { data, error } = await sb.from('leads')
      .select('id, form_data, last_activity_at')
      .eq('form_data->>tour_code', code)
      .order('last_activity_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data || !data.form_data?.tour_at) {
      return NextResponse.json({ ok: false, error: 'not found' }, { status: 404, headers: cors });
    }
    const fd = data.form_data;
    const slug = fd.property?.slug || 'oak-hill-reserve';
    let info = PROPERTY_INFO[slug] || PROPERTY_INFO['oak-hill-reserve'];
    // Pull the saved gate pin (lat,lng) so "Navigate to the gate" goes to the pin.
    const seq = await getTourSequence(sb, slug);
    if (seq.gate_pin) info = { ...info, gate_query: seq.gate_pin };
    return NextResponse.json({
      ok: true,
      booking: { start_at: fd.tour_at, end_at: fd.tour_end_at || null, property: info },
    }, { headers: cors });
  } catch (err) {
    console.error('[book/t/:code]', err);
    return NextResponse.json({ ok: false, error: err.message || 'failed' }, { status: 500, headers: cors });
  }
}
