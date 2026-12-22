// Zoom Server-to-Server OAuth: mint a token and create meetings.
// Credentials come from env (ZOOM_ACCOUNT_ID / ZOOM_CLIENT_ID / ZOOM_CLIENT_SECRET),
// set in Netlify for the parcelreach site. Every call fails SAFE (returns null)
// so a Mastermind booking never breaks just because Zoom is unreachable.

let _tok = null;        // { access_token, exp (ms) }

// Zoom timezone gotcha: if start_time carries a "Z"/offset, Zoom treats it as an
// absolute UTC instant and shows it in the HOST account's zone (so a 2pm CT call
// stored as 20:00Z reads "8:00 PM" in the backend + on invite emails). The fix is
// to hand Zoom the LOCAL wall-clock time (no Z) together with the `timezone`
// field, which Zoom then interprets in that zone. This converts a UTC/offset ISO
// instant into "YYYY-MM-DDTHH:mm:ss" as it reads on the clock in `tz`.
function toLocalWallClock(iso, tz) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  try {
    const p = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).formatToParts(d).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
    const hour = p.hour === '24' ? '00' : p.hour; // some runtimes emit '24' at midnight
    return `${p.year}-${p.month}-${p.day}T${hour}:${p.minute}:${p.second}`;
  } catch { return iso; }
}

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
 * registration:true turns on auto-approved registration so we can register the
 * applicant (below) and Zoom emails them its calendar invite + confirmation.
 */
export async function createZoomMeeting({ topic, startTimeISO, durationMin = 60, timezone = 'America/Chicago', agenda = '', registration = false }) {
  const token = await getToken();
  if (!token) return null;
  try {
    const res = await fetch('https://api.zoom.us/v2/users/me/meetings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: (topic || 'Go West Mastermind Call').slice(0, 200),
        type: 2,                       // scheduled meeting
        // Local wall-clock time in `timezone` (NOT a UTC/Z instant), so Zoom
        // shows the real appointment time in its backend + invite emails.
        start_time: toLocalWallClock(startTimeISO, timezone),
        duration: durationMin,
        timezone,
        agenda: (agenda || '').slice(0, 2000),
        settings: {
          join_before_host: true,
          waiting_room: false,
          use_pmi: false,
          // 0 = auto-approve registration (needed to email a calendar invite);
          // 2 = no registration. registrants_* ensure Zoom sends the invite email.
          approval_type: registration ? 0 : 2,
          registration_type: 1,
          registrants_email_notification: true,
          registrants_confirmation_email: true,
        },
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.join_url) { console.error('[zoom] create error', res.status, d?.message || ''); return null; }
    return { id: d.id, join_url: d.join_url };
  } catch (e) { console.error('[zoom] create exception', e?.message); return null; }
}

/**
 * Register an attendee on a meeting. Zoom auto-sends them its calendar invite +
 * confirmation email. Returns the registrant's personal { join_url } or null.
 * Needs the meeting:write:registrant scope; fails safe if it's missing.
 */
export async function registerZoomRegistrant({ meetingId, email, firstName, lastName }) {
  const token = await getToken();
  if (!token || !meetingId || !email) return null;
  try {
    const res = await fetch(`https://api.zoom.us/v2/meetings/${encodeURIComponent(meetingId)}/registrants`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        first_name: (firstName || 'Guest').slice(0, 64),
        last_name: (lastName || '').slice(0, 64),
        auto_approve: true,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.join_url) { console.error('[zoom] register error', res.status, d?.message || ''); return null; }
    return { join_url: d.join_url };
  } catch (e) { console.error('[zoom] register exception', e?.message); return null; }
}
