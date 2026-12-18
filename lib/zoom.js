// Zoom Server-to-Server OAuth: mint a token and create meetings.
// Credentials come from env (ZOOM_ACCOUNT_ID / ZOOM_CLIENT_ID / ZOOM_CLIENT_SECRET),
// set in Netlify for the parcelreach site. Every call fails SAFE (returns null)
// so a Mastermind booking never breaks just because Zoom is unreachable.

let _tok = null;        // { access_token, exp (ms) }

async function getToken() {
  const id = process.env.ZOOM_ACCOUNT_ID;
  const cid = process.env.ZOOM_CLIENT_ID;
  const sec = process.env.ZOOM_CLIENT_SECRET;
  if (!id || !cid || !sec) { console.error('[zoom] missing credentials'); return null; }
  // Reuse a cached token until ~2 min before it expires.
  if (_tok && _tok.exp > Date.now() + 120000) return _tok.access_token;
  try {
    const basic = Buffer.from(`${cid}:${sec}`).toString('base64');
    const res = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}` },
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.access_token) { console.error('[zoom] token error', res.status, d?.reason || d?.message || ''); return null; }
    _tok = { access_token: d.access_token, exp: Date.now() + (Number(d.expires_in || 3600) * 1000) };
    return _tok.access_token;
  } catch (e) { console.error('[zoom] token exception', e?.message); return null; }
}

/**
 * Create a scheduled Zoom meeting. Returns { id, join_url } or null on failure.
 * join_before_host + no waiting room so the applicant can always get in.
 */
export async function createZoomMeeting({ topic, startTimeISO, durationMin = 60, timezone = 'America/Chicago', agenda = '' }) {
  const token = await getToken();
  if (!token) return null;
  try {
    const res = await fetch('https://api.zoom.us/v2/users/me/meetings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: (topic || 'Go West Mastermind Call').slice(0, 200),
        type: 2,                       // scheduled meeting
        start_time: startTimeISO,      // ISO 8601 (UTC or with offset)
        duration: durationMin,
        timezone,
        agenda: (agenda || '').slice(0, 2000),
        settings: { join_before_host: true, waiting_room: false, approval_type: 2, use_pmi: false },
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.join_url) { console.error('[zoom] create error', res.status, d?.message || ''); return null; }
    return { id: d.id, join_url: d.join_url };
  } catch (e) { console.error('[zoom] create exception', e?.message); return null; }
}
