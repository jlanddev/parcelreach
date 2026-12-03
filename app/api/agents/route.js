import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

// Agent profiles (sales agents / tour guides). One place to manage who exists,
// their cell (where booking notifications go) and email. Properties assign one
// agent in the tour-sequence editor; everything else derives from the profile.
//
// GET                      -> { agents: [{...profile, properties:[key...]}] }
// POST { id?, name, phone, email, title, active } -> upsert one profile
// DELETE ?id=<id>          -> delete (assignments null out via FK)

export async function GET() {
  try {
    const sb = supabaseAdmin();
    const { data: agents } = await sb.from('agents').select('id, name, phone, email, title, active, created_at').order('created_at', { ascending: true });
    let assigns = [];
    try { const { data } = await sb.from('tour_sequences').select('property_key, property_name, agent_id'); assigns = data || []; } catch { /* ignore */ }
    const byAgent = {};
    for (const a of assigns) { if (a.agent_id) (byAgent[a.agent_id] = byAgent[a.agent_id] || []).push({ key: a.property_key, name: a.property_name }); }
    const out = (agents || []).map((a) => ({ ...a, properties: byAgent[a.id] || [] }));
    return NextResponse.json({ ok: true, agents: out });
  } catch (err) {
    console.error('[agents GET]', err);
    return NextResponse.json({ ok: false, error: err.message || 'failed' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const b = await request.json();
    const name = String(b.name || '').trim();
    if (!name) return NextResponse.json({ ok: false, error: 'name required' }, { status: 400 });
    const row = {
      name: name.slice(0, 120),
      phone: String(b.phone || '').slice(0, 40),
      email: String(b.email || '').slice(0, 160),
      title: String(b.title || 'Sales agent').slice(0, 80),
      active: b.active !== false,
    };
    const sb = supabaseAdmin();
    let data, error;
    if (b.id) ({ data, error } = await sb.from('agents').update(row).eq('id', b.id).select().maybeSingle());
    else ({ data, error } = await sb.from('agents').insert(row).select().maybeSingle());
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, agent: data });
  } catch (err) {
    console.error('[agents POST]', err);
    return NextResponse.json({ ok: false, error: err.message || 'failed' }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ ok: false, error: 'id required' }, { status: 400 });
    const sb = supabaseAdmin();
    const { error } = await sb.from('agents').delete().eq('id', id);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[agents DELETE]', err);
    return NextResponse.json({ ok: false, error: err.message || 'failed' }, { status: 500 });
  }
}
