import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { normalizePropertyKey } from '@/lib/booking';
import { getTourSequence, sanitizeSteps, DEFAULT_SEQUENCES } from '@/lib/tourSequence';

// GET  /api/tour-sequence?property=<key>  -> the saved sequence (or code default)
// POST /api/tour-sequence                 -> upsert { property_key, property_name, guide_name, steps }
// Used by the Tour Booked sequence editor (Campaigns tab + each Dispo property tab).

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const key = normalizePropertyKey(url.searchParams.get('property') || '');
    const sb = supabaseAdmin();
    if (!key) {
      // No property: list all known properties + whether each is saved, for the picker.
      let saved = [];
      try { const { data } = await sb.from('tour_sequences').select('property_key, property_name, updated_at'); saved = data || []; } catch { /* table may be missing */ }
      const savedMap = new Map(saved.map((r) => [r.property_key, r]));
      const keys = Array.from(new Set([...Object.keys(DEFAULT_SEQUENCES), ...savedMap.keys()]));
      const properties = keys.map((k) => ({
        property_key: k,
        property_name: (savedMap.get(k)?.property_name) || DEFAULT_SEQUENCES[k]?.property_name || k,
        saved: savedMap.has(k),
        updated_at: savedMap.get(k)?.updated_at || null,
      }));
      return NextResponse.json({ ok: true, properties });
    }
    const seq = await getTourSequence(sb, key);
    const { data: row } = await sb.from('tour_sequences').select('property_key').eq('property_key', key).maybeSingle().then((r) => r, () => ({ data: null }));
    return NextResponse.json({ ok: true, sequence: seq, saved: !!row });
  } catch (err) {
    console.error('[tour-sequence GET]', err);
    return NextResponse.json({ ok: false, error: err.message || 'failed' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const key = normalizePropertyKey(body.property_key || body.property || '');
    if (!key) return NextResponse.json({ ok: false, error: 'property_key required' }, { status: 400 });
    const steps = sanitizeSteps(body.steps);
    const row = {
      property_key: key,
      property_name: String(body.property_name || '').slice(0, 120),
      sender_name: String(body.sender_name || 'Anthony').slice(0, 120),
      agent_id: body.agent_id || null,
      guide_name: String(body.guide_name || '').slice(0, 120),
      guide_phone: String(body.guide_phone || '').slice(0, 40),
      gate_pin: String(body.gate_pin || '').slice(0, 120),
      steps,
      updated_at: new Date().toISOString(),
    };
    const sb = supabaseAdmin();
    const { error } = await sb.from('tour_sequences').upsert(row, { onConflict: 'property_key' });
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, sequence: row });
  } catch (err) {
    console.error('[tour-sequence POST]', err);
    return NextResponse.json({ ok: false, error: err.message || 'failed' }, { status: 500 });
  }
}
