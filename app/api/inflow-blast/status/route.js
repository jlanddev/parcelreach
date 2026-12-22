import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

// GET  /api/inflow-blast/status?blastId=...   -> that batch (progress-bar polling)
// GET  /api/inflow-blast/status               -> the most recent still-active batch
// POST /api/inflow-blast/status { blastId, action: 'pause'|'resume'|'cancel' }
export async function GET(req) {
  try {
    const sb = supabaseAdmin();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('blastId');
    let q = sb.from('inflow_blasts').select('*');
    if (id) q = q.eq('id', id);
    else q = q.in('status', ['running', 'paused']).order('created_at', { ascending: false }).limit(1);
    const { data } = await (id ? q.maybeSingle() : q.maybeSingle());
    // Whether real (non-test) sends are actually enabled, so the composer can
    // show an accurate note instead of a hardcoded "OFF".
    const live = process.env.INFLOW_BLAST_LIVE === 'on';
    if (!data) return NextResponse.json({ ok: true, blast: null, live });
    const done = (data.sent || 0) + (data.failed || 0) + (data.skipped || 0);
    return NextResponse.json({ ok: true, live, blast: { ...data, processed: done, remaining: Math.max(0, (data.total || 0) - done) } });
  } catch (e) {
    return NextResponse.json({ error: e?.message || 'failed' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const sb = supabaseAdmin();
    const { blastId, action } = await req.json().catch(() => ({}));
    if (!blastId || !['pause', 'resume', 'cancel'].includes(action)) {
      return NextResponse.json({ error: 'blastId and a valid action required' }, { status: 400 });
    }
    const status = action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'cancelled';
    const { data } = await sb.from('inflow_blasts').update({ status }).eq('id', blastId).select('*').maybeSingle();
    return NextResponse.json({ ok: true, blast: data });
  } catch (e) {
    return NextResponse.json({ error: e?.message || 'failed' }, { status: 500 });
  }
}
