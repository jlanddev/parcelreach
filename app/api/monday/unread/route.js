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
      .select('lead_id, board_id, created_at').eq('direction', 'in').gte('created_at', since);
    if (!ins || !ins.length) return NextResponse.json({ ok: true, counts: {} });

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
    return NextResponse.json({ ok: true, counts });
  } catch {
    return NextResponse.json({ ok: true, counts: {} });
  }
}
