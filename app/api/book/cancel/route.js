import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { releaseSlot, normalizePropertyKey } from '@/lib/booking';
import { getTourSequence, stepsForTrigger, fillTourTokens, tourCtx } from '@/lib/tourSequence';

// POST /api/book/cancel  { leadId }
// Cancels a buyer's tour: frees the slot, clears the tour off the lead (out of
// Tour Booked), and texts the property's guide the "reschedule or cancel"
// message (change = cancelled). Internal guide text; not logged on the buyer.

const ALLOWED_ORIGINS = [
  'https://oakhillreserve.land', 'https://www.oakhillreserve.land',
  'https://gilbertranchtx.com', 'https://www.gilbertranchtx.com',
  'https://spokaneranchettes.com', 'https://www.spokaneranchettes.com',
  'https://delicate-bunny-782bc9.netlify.app',
  'https://harmonlandcompany.com', 'https://www.harmonlandcompany.com',
];
function corsHeaders(origin) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : '*';
  return { 'Access-Control-Allow-Origin': allow, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' };
}
export async function OPTIONS(request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request.headers.get('origin')) });
}

export async function POST(request) {
  const cors = corsHeaders(request.headers.get('origin'));
  try {
    const body = await request.json();
    const leadId = body.leadId;
    if (!leadId) return NextResponse.json({ ok: false, error: 'leadId required' }, { status: 400, headers: cors });
    const sb = supabaseAdmin();
    const { data: lead } = await sb.from('leads').select('id, full_name, name, phone, email, form_data').eq('id', leadId).maybeSingle();
    if (!lead) return NextResponse.json({ ok: false, error: 'lead not found' }, { status: 404, headers: cors });
    const fd = lead.form_data || {};
    const key = normalizePropertyKey(fd.property?.slug || 'oak-hill-reserve');
    const seq = await getTourSequence(sb, key);

    // Free the slot.
    if (fd.booking_id) await releaseSlot(sb, fd.booking_id);
    else { try { await sb.from('bookings').update({ status: 'cancelled' }).eq('lead_id', leadId).eq('status', 'booked'); } catch { /* no table/row */ } }

    // Guide cancel notification (internal, to the guide's number).
    let guideSent = false;
    if (seq.guide_phone && body.notify_guide !== false) {
      const ctx = tourCtx(seq, { lead, startAt: fd.tour_at, code: fd.tour_code, change: 'cancelled' });
      const origin = new URL(request.url).origin;
      for (const s of stepsForTrigger(seq, 'guide_change')) {
        const ok = await fetch(`${origin}/api/pb/send-sms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: seq.guide_phone, message: fillTourTokens(s.text, ctx) }) }).then(() => true, () => false);
        if (ok) guideSent = true;
      }
    }

    // Clear the tour off the lead and move it out of Tour Booked.
    const newFd = { ...fd, tour_cancelled_at: new Date().toISOString(), tour_pending_info: false };
    delete newFd.tour_at; delete newFd.tour_end_at; delete newFd.tour_label; delete newFd.booking_id;
    await sb.from('leads').update({ pipeline_status: 'FOLLOW_UP', status: 'follow_up', last_activity_at: new Date().toISOString(), form_data: newFd }).eq('id', leadId);

    return NextResponse.json({ ok: true, guideSent }, { headers: cors });
  } catch (err) {
    console.error('[book/cancel]', err);
    return NextResponse.json({ ok: false, error: err.message || 'cancel failed' }, { status: 500, headers: cors });
  }
}
