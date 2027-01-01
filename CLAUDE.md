# ParcelReach — project notes

## Google Ads Access
READ THIS before touching anything Google. Our setup is already built — do not redo it.

- **Google Ads account:** Haven Ground, **287-521-6984**. Standalone, no manager account.
- **API access:** Google Cloud project **"Haven Ground Ads Upload"**, approved for **Explorer** access. **There is NO developer token** — Google sunset them in Sept 2026. Don't ask for one and don't send one. Access comes from the Cloud project behind the OAuth credentials.
- **Auth:** OAuth at `parcelreach.ai/api/google-oauth/start` (callback `/api/google-oauth/callback`), signed in as **jordan@harmonlandcompany.com**. Refresh token is in Netlify as `GOOGLE_DM_REFRESH_TOKEN`. **Never print secrets.**
- **Offline conversions:** Data Manager API (`datamanager.googleapis.com/v1/events:ingest`) via `uploadToGoogle()`, hourly cron in `netlify/functions/vbb-upload.mjs`.
- **Conversion actions:** Reviewed Lead and Contract Signed, both Secondary. Closed Deal is retired. Enhanced conversions for leads is ON.
- **Data rule:** only our own leads and sellers. Never upload Data Tree, purchased, skip-traced, or Dispo Center buyer records.
- **Standing rule:** read-only first. Report before any change.

### Verified 2026-12-22 (what's actually true in the code/credentials)
- The OAuth start route (`app/api/google-oauth/start/route.js`, `DEFAULT_SCOPE`) **already requests both** `https://www.googleapis.com/auth/datamanager` **and** `https://www.googleapis.com/auth/adwords`. The live token (tokeninfo) carries both. **So the adwords scope is NOT missing** — re-authing won't fix reporting.
- The OAuth client lives in Cloud project **number 745341789748** (the prefix of `GOOGLE_OAUTH_CLIENT_ID`). Confirm this IS the "Haven Ground Ads Upload" project.
- **The blocker:** read-only calls to `googleads.googleapis.com` (listAccessibleCustomers + googleAds:search, every version v16–v21) return a bare **HTTP 404**, token authenticates fine. A 404 across all versions = this project can't reach the live Ads API. Most likely the **Google Ads API is not ENABLED** on project 745341789748 (enabling the API is separate from Explorer access), or the OAuth client is under a different project than the one approved for Explorer. Fix: `console.cloud.google.com/apis/library/googleads.googleapis.com?project=745341789748` (enable), and verify Explorer access on that same project at `console.cloud.google.com/google/ads-apis/overview`.
- **Fastest way to see why seller ads stopped on a given day** is the Google Ads dashboard (Billing → Summary + campaign status), not the API. Needs a signed-in Chrome session.

### Re-verified 2026-12-31 (still the same blocker; a "add the adwords scope" plan is wrong)
- Re-minted the live access token from `GOOGLE_DM_REFRESH_TOKEN` and checked tokeninfo: scopes are `datamanager` + `adwords`, **both present — CONFIRMED again.** `DEFAULT_SCOPE` in the start route already requests both. **So any plan that says "the token is missing the Ads scope, re-auth to add it" is wrong** — a fresh consent with the SAME OAuth client yields the identical scopes and the identical 404. Do not chase the scope.
- `listAccessibleCustomers` on v19/v20/v21 all return a **generic Google HTML 404 page**, not a JSON API error. That matters: if the API were enabled but the call were unauthorized (e.g. needed a dev token), Google returns a **JSON 403**, not HTML. A generic HTML 404 = the request never reaches the Ads API backend for this OAuth client's project = **the Ads API is not enabled/reachable on project 745341789748.**
- **The actual decision point:** (a) is project number `745341789748` really the "Haven Ground Ads Upload"/"Haven Ground Uploader" project, and is the Google Ads API enabled on it? If yes → enable the Ads API there. (b) If the project that has the API enabled is a DIFFERENT one, then Netlify's `GOOGLE_OAUTH_CLIENT_ID`/`GOOGLE_OAUTH_CLIENT_SECRET` point at the WRONG client → swap them to the correct project's client, THEN a re-consent is worth doing (it only helps when switching clients). Check project name + API status in Cloud Console for 745341789748.
- **Billing balance / amount due:** API is blocked, so use the dashboard — ads.google.com → Billing → Summary, in a signed-in Chrome session.
