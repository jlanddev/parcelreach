import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fillTokens } from '@/lib/messageTokens';

export const dynamic = 'force-dynamic';

// POST /api/inflow-blast/create
// Stand up a background text batch for PPC-Inflow leads. Does NOT send anything
// here; it just builds the queue. The scheduled sender (/api/inflow-blast/run,
// ticked every minute) drains it ~1/min, caps at 50 NEW contacts/day on the one
// Project Blue line, and skips opted-out / recently-replied / recently-texted.
//
// Body: { message, leadIds?, userId?, lineId?, test?, testPhone?, testName? }
//  - test:true builds a single item to testPhone (phone-test before going live).
export async function POST(req) {
  try {
    const sb = supabaseAdmin();
    const body = await req.json().catch(() => ({}));
    const { message, leadIds, userId, lineId, test, testPhone, testName, newOnly } = body || {};
    if (!message || !String(message).trim()) {
      return NextResponse.json({ error: 'message is required' }, { status: 400 });
    }

    // --- Phone test: one message to the given number, flagged is_test so the
    // sender fires it even while the live gate is off. ---
    if (test) {
      if (!testPhone) return NextResponse.json({ error: 'testPhone required for a test' }, { status: 400 });
      const { data: blast, error: be } = await sb.from('inflow_blasts')
        .insert({ created_by: userId || null, message, line_id: lineId || null, is_test: true, total: 1, next_name: testName || 'Test', note: 'phone test' })
        .select('id').single();
      if (be) throw be;
      await sb.from('inflow_blast_items').insert({
        blast_id: blast.id, lead_id: null, phone: testPhone, name: testName || 'Test',
        message: fillTokens(message, { full_name: testName || 'there', name: testName || 'there' }),
        is_new_contact: false, status: 'pending',
      });
      return NextResponse.json({ ok: true, blastId: blast.id, total: 1, test: true });
    }

    if (!Array.isArray(leadIds) || !leadIds.length) {
      return NextResponse.json({ error: 'leadIds required' }, { status: 400 });
    }

    // Load the leads we were handed (cap the batch to a sane size).
    const ids = leadIds.slice(0, 2000);
    const { data: leads } = await sb.from('leads')
      .select('id, full_name, name, phone, sms_opt_out, status, pipeline_status, source, property_county, county, form_data, last_contact_at, last_contact_dir, offer_amount')
      .in('id', ids);

    // Which of these we've ALREADY texted from our line (either direction). Per
    // Project Blue, the 50/day cap is NEW contacts only: a number the line has
    // never messaged. If there's any existing text thread (we texted them OR they
    // texted us), it's an established conversation and does NOT count toward 50.
    // One query instead of N.
    const contactedSet = new Set();
    try {
      const { data: prior } = await sb.from('activities')
        .select('lead_id').eq('activity_type', 'TEXT').in('lead_id', ids).limit(40000);
      (prior || []).forEach((a) => a.lead_id && contactedSet.add(a.lead_id));
    } catch { /* no activities -> treat all as new */ }

    const items = [];
    let skippedOptOut = 0, skippedNoPhone = 0, newCount = 0, engagedCount = 0;
    for (const l of (leads || [])) {
      // Seller audience only: never a buyer or investor from this tool.
      const src = String(l.source || '').toLowerCase();
      if (src === 'dispo-buyer' || src.includes('go-west') || l.form_data?.investor === true) continue;
      if (!l.phone) { skippedNoPhone++; continue; }
      if (l.sms_opt_out) { skippedOptOut++; continue; }
      const isNew = !contactedSet.has(l.id); // never texted from our line = counts toward the 50/day
      if (newOnly && !isNew) continue;       // composer "new contacts only" filter
      if (isNew) newCount++; else engagedCount++;
      items.push({
        lead_id: l.id, phone: l.phone, name: l.full_name || l.name || 'Lead',
        message: fillTokens(message, l), is_new_contact: isNew, status: 'pending',
      });
    }

    if (!items.length) {
      return NextResponse.json({ error: 'No eligible leads (all opted out, no phone, or wrong audience).', skippedOptOut, skippedNoPhone }, { status: 400 });
    }

    const { data: blast, error: be } = await sb.from('inflow_blasts')
      .insert({ created_by: userId || null, message, line_id: lineId || null, total: items.length, next_name: items[0].name })
      .select('id').single();
    if (be) throw be;
    const withBlast = items.map((it) => ({ ...it, blast_id: blast.id }));
    // Insert in chunks so a big batch doesn't exceed payload limits.
    for (let i = 0; i < withBlast.length; i += 500) {
      await sb.from('inflow_blast_items').insert(withBlast.slice(i, i + 500));
    }

    return NextResponse.json({
      ok: true, blastId: blast.id, total: items.length,
      newContacts: newCount, engaged: engagedCount, skippedOptOut, skippedNoPhone,
    });
  } catch (e) {
    return NextResponse.json({ error: e?.message || 'failed' }, { status: 500 });
  }
}
