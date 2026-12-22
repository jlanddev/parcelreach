// Netlify scheduled function: ticks the Inflow text sender every minute.
// The sender itself enforces quiet hours (10a-8p CT), the 50-new-contacts/day
// cap, per-lead guards, and the INFLOW_BLAST_LIVE gate, so this firing every
// minute while nothing is queued (or while the gate is off) sends nothing.
export default async () => {
  const base = process.env.URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://parcelreach.ai';
  const secret = process.env.CAMPAIGN_RUN_SECRET || '';
  try {
    const res = await fetch(`${base}/api/inflow-blast/run`, {
      method: 'POST',
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
    });
    const json = await res.json().catch(() => ({}));
    console.log('[inflow-blast tick]', JSON.stringify(json));
    return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
  } catch (e) {
    console.error('[inflow-blast tick] failed', e?.message);
    return new Response(JSON.stringify({ ok: false, error: e?.message }), { status: 500 });
  }
};

export const config = { schedule: '* * * * *' };
