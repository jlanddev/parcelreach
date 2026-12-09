import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

// GET /api/monday/unread
// Cheap per-lead unread count of partner replies (reads stored messages only, no
// Monday calls) so the board can light a red dot on each lead's Partners button.
// Replies are brought in by the background sync + on modal open. Returns {} if
// the tables aren't migrated yet.
export async function GET() {
  const sb = supabaseAdmin();
  try {
    const since = new Date(Date.now() - 60 * 864e5).toISOString();
    const { data: ins } = await sb.from('partner_messages')
      .select('lead_id, board_id, board_name, creator_name, body, created_at').eq('direction', 'in').gte('created_at', since)
      .order('created_at', { ascending: false });
    if (!ins || !ins.length) return NextResponse.json({ ok: true, counts: {}, recent: [] });

    // Recent reply bodies (last 14 days, capped) so the board's "New since you
    // last looked" feed can show "[Partner] <name>: <comment>" per lead.
    const recentCut = Date.now() - 14 * 864e5;
    const recent = ins
      .filter((m) => new Date(m.created_at).getTime() >= recentCut)
      .slice(0, 200)
      .map((m) => ({ lead_id: m.lead_id, board_name: m.board_name || null, creator_name: m.creator_name || null, body: m.body || null, created_at: m.created_at }));

    const leadIds = [...new Set(ins.map((r) => r.lead_id))];
    const { data: reads } = await sb.from('partner_thread_reads')
      .select('lead_id, board_id, viewed_at').in('lead_id', leadIds);
    const viewed = {};
    (reads || []).forEach((r) => { viewed[r.lead_id + '|' + r.board_id] = r.viewed_at; });

    const counts = {};
    for (const m of ins) {
      const v = viewed[m.lead_id + '|' + m.board_id];
      if (!v || new Date(m.created_at) > new Date(v)) counts[m.lead_id] = (counts[m.lead_id] || 0) + 1;
    }
    return NextResponse.json({ ok: true, counts, recent });
  } catch {
    return NextResponse.json({ ok: true, counts: {}, recent: [] });
  }
}
