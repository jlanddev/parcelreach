// Shared campaign enrollment: expands a campaign's steps into the text queue and
// call tasks for one lead. Used by the enroll API and the scheduler's auto-enroll.
import { fillTokens } from '@/lib/messageTokens';
const DAY = 86400000;
const fill = (msg, l) => fillTokens(msg, l);

const LEAD_COLS = 'id, source, full_name, name, phone, sms_opt_out, status, pipeline_status, offer_amount, last_contact_dir, property_county, county, form_data';

// ---------------------------------------------------------------------------
// AUDIENCE WALL (2026-12-02). Every campaign targets exactly ONE audience, and a
// campaign may only ever enroll or text a lead of its own audience. This is the
// permanent fix for the buyer-drip incident (a SELLER acquisition drip reached a
// BUYER, "Penny"): DRIP_HARD_STOP is a blanket off switch, but this wall is what
// stays up when drips come back on. It must exist BEFORE the hard stop is ever
// lifted. Audience is marked in the campaign description: [audience:buyer] or
// [audience:gowest]; no marker = seller (every campaign that exists today). The
// full campaign-builder UI (auto-booking phase) will write that marker; the
// enforcement itself lives here and is reused by every path that selects leads.
export function campaignAudience(campaign) {
  const d = String(campaign?.description || '');
  if (/\[audience:buyer\]/i.test(d)) return 'buyer';
  if (/\[audience:gowest\]/i.test(d)) return 'gowest';
  return 'seller';
}
// A lead's audience from DURABLE signals only. Seller is the default, so a lead is
// only ever pulled out of seller campaigns on a POSITIVE buyer/gowest signal - we
// never risk silently dropping a real seller lead from a seller drip.
export function leadAudience(lead) {
  if (!lead) return 'seller';
  const src = String(lead.source || '').toLowerCase();
  if (src === 'dispo-buyer' || lead.form_data?.buyer === true) return 'buyer';
  // Go West / mastermind investors. The live source is 'go-west-lands' (NOT
  // 'gowest'); match any go-west/gowest variant plus the investor flag, so an
  // investor can NEVER be read as a seller and dripped Anthony's land script.
  if (src.includes('go-west') || src.includes('gowest') || lead.form_data?.gowest === true || lead.form_data?.investor === true) return 'gowest';
  return 'seller';
}
export function audienceAllows(campaign, lead) {
  return campaignAudience(campaign) === leadAudience(lead);
}
// ---------------------------------------------------------------------------

// Which CRM TAB a lead actually shows in — mirrors page.js homeTab(), including the
// "has an offer entered" rule. A CONTACTING lead WITH an offer lives in Offer
// Curated, not PPC Inflow, so a PPC-Inflow drip must NOT include it.
export function campaignTab(l) {
  if (String(l.status || '').toLowerCase() === 'archived') return 'archive';
  const s = String(l.pipeline_status || l.status || '').toUpperCase();
  const hasOffer = l.offer_amount != null && Number(l.offer_amount) !== 0;
  if (s === 'LOST') return 'lost';
  if (s === 'DEAD' || s === 'WE_PASSED') return 'lost';
  if (s === 'NURTURE') return 'nurture';
  if (s === 'FOLLOW_UP') return 'follow-up';
  if (['AGREEMENT_SENT', 'UNDER_CONTRACT', 'CLOSED'].includes(s)) return 'agreement-sent';
  if (['OFFER_SENT', 'NEGOTIATING'].includes(s)) return 'offer-made';
  const early = ['', 'NEW', 'CONTACTING', 'CONTACTED', 'ANTHONY_CONTACTED', 'ANTHONY_FOLLOW_UP', 'OFFER_CURATED'];
  if (hasOffer && [...early, 'APPT_SET_FOR_JORDAN'].includes(s)) return 'offer-curated';
  if (s === 'APPT_SET_FOR_JORDAN') return 'appointment-set';
  return 'ppc-inflow';
}

// Committed or closed deals that a bulk drip must NEVER touch, even if explicitly
// targeted: a signed contract, a closed/dead/passed deal, or an archived lead.
// Mid-funnel stages (offer curated/sent, negotiating, appt set) are allowed when
// the campaign explicitly targets them.
export const PROTECTED_STAGES = ['UNDER_CONTRACT', 'CLOSED', 'DEAD', 'WE_PASSED', 'ARCHIVED'];

// How recently a reply protects a lead from being (re)dripped. A reply means a
// human is now talking to them; the campaign only re-engages leads who went cold.
export const REPLY_COOLDOWN_DAYS = 30;

// Leads who have replied to us within the cooldown. The signal is DURABLE: an
// inbound activity row exists forever, unlike leads.last_contact_dir which any
// later outbound (a rep's follow-up, or an earlier drip) overwrites — that
// overwrite is exactly why responders kept getting re-dripped.
export async function recentRepliedSet(sb, days = REPLY_COOLDOWN_DAYS) {
  const since = new Date(Date.now() - Math.max(1, Number(days) || REPLY_COOLDOWN_DAYS) * DAY).toISOString();
  const set = new Set();
  try {
    const { data } = await sb.from('activities')
      .select('lead_id').eq('direction', 'INBOUND').gte('created_at', since)
      .not('lead_id', 'is', null).limit(50000);
    (data || []).forEach((a) => a.lead_id && set.add(a.lead_id));
  } catch { /* activities unreadable -> no recent-reply data, fall through */ }
  return set;
}

// Every lead that must NOT be auto-enrolled into (or re-added to) a campaign:
// anyone who replied recently, plus anyone already IN a campaign or stopped from
// one because they replied. This is the single guard both enroll paths use so a
// responder can never be put back into a drip from any direction.
export async function doNotEnrollSet(sb) {
  const set = await recentRepliedSet(sb);
  try {
    const { data } = await sb.from('campaign_enrollments')
      .select('lead_id, status, stopped_reason')
      .or('status.eq.active,status.eq.replied,and(status.eq.stopped,stopped_reason.eq.reply)')
      .limit(50000);
    (data || []).forEach((e) => e.lead_id && set.add(e.lead_id));
  } catch { /* enrollments unreadable -> fall through */ }
  return set;
}

// Find leads matching a bulk-drip rule. Includes leads we've NEVER contacted
// (null timestamps) as long as they're older than the window, so "haven't texted
// or called in 30 days" actually returns people. ALWAYS skips: leads with no
// name, leads whose last message was inbound (they replied, don't cold-blast
// them), opted-out/archived, and (except the stage rule) any protected stage.
const TAB_KEYS = ['ppc-inflow', 'appointment-set', 'offer-curated', 'offer-made', 'nurture', 'follow-up', 'lost', 'agreement-sent', 'archive'];

export async function leadsForRule(sb, { rule, stage, stages, tabs, days, maxDays, audience = 'seller' }) {
  const cutoff = new Date(Date.now() - Math.max(1, Number(days) || 30) * DAY).toISOString();
  // Optional upper age bound: only leads created WITHIN maxDays (younger than it),
  // so e.g. the 7-day campaign can target 7-30 days and hand 30+ to re-engage.
  const minAgeCutoff = (Number(maxDays) > 0) ? new Date(Date.now() - Number(maxDays) * DAY).toISOString() : null;
  // Targeting: prefer `tabs` (CRM tab keys, offer-aware). Fall back to legacy
  // `stages`/`stage` (raw pipeline_status) for campaigns created before tabs.
  const raw = Array.isArray(tabs) && tabs.length ? tabs : (Array.isArray(stages) && stages.length ? stages : (stage ? [stage] : []));
  const asTabs = raw.map(x => String(x).toLowerCase()).filter(x => TAB_KEYS.includes(x));
  const tabFilter = asTabs.length ? asTabs : null;
  const stageFilter = tabFilter ? [] : raw.map(s => String(s).toUpperCase());
  let cand = [];
  const r = rule === 'untouched' ? 'nocontact' : rule;
  if (r === 'nocontact') {
    ({ data: cand } = await sb.from('leads').select(LEAD_COLS)
      .or(`last_contact_at.lt.${cutoff},and(last_contact_at.is.null,created_at.lt.${cutoff})`).limit(600));
  } else if (r === 'nocall') {
    ({ data: cand } = await sb.from('leads').select(LEAD_COLS)
      .lt('created_at', cutoff).or(`last_call_at.lt.${cutoff},last_call_at.is.null`).limit(600));
  } else if (r === 'notext') {
    const { data: recent } = await sb.from('activities')
      .select('lead_id').eq('activity_type', 'TEXT').eq('direction', 'OUTBOUND').gte('created_at', cutoff).limit(8000);
    const textedRecently = new Set((recent || []).map(x => x.lead_id));
    const { data: pool } = await sb.from('leads').select(LEAD_COLS).lt('created_at', cutoff).limit(900);
    cand = (pool || []).filter(l => !textedRecently.has(l.id));
  } else if (r === 'nevercontacted') {
    // We have NEVER talked to them (no contact ever) and they've been in N+ days.
    ({ data: cand } = await sb.from('leads').select(LEAD_COLS)
      .is('last_contact_at', null).lt('created_at', cutoff).limit(900));
  } else if (r === 'noactivity') {
    // Nothing has happened on the lead (no activity) for N+ days.
    ({ data: cand } = await sb.from('leads').select(LEAD_COLS)
      .or(`last_activity_at.lt.${cutoff},and(last_activity_at.is.null,created_at.lt.${cutoff})`).limit(600));
  } else if (r === 'noappt') {
    // No appointment ever booked, and the lead has been in the door N+ days.
    // (Used for "came in but never scheduled with us" after e.g. 7 days.)
    const { data: meetings } = await sb.from('scheduled_tasks')
      .select('lead_id').eq('task_type', 'meeting').limit(8000);
    const hasMeeting = new Set((meetings || []).map(m => m.lead_id).filter(Boolean));
    const { data: pool } = await sb.from('leads').select(LEAD_COLS).lt('created_at', cutoff).limit(900);
    cand = (pool || []).filter(l => !hasMeeting.has(l.id));
  }
  const hasName = (l) => String(l.full_name || l.name || '').trim().length > 0;
  const replied = (l) => String(l.last_contact_dir || '').toLowerCase() === 'inbound';
  // Durable guard: drop anyone who replied recently or is already in / reply-stopped
  // from a campaign, so a responder is never pulled back into a drip. This catches
  // the case the volatile last_contact_dir check misses (a later outbound hid the reply).
  const excl = await doNotEnrollSet(sb);
  return (cand || []).filter(l => {
    const st = String(l.pipeline_status || '').toUpperCase();
    // AUDIENCE WALL: a campaign only ever selects leads of its own audience.
    // Default 'seller' excludes every dispo-buyer (and gowest) lead.
    if (leadAudience(l) !== audience) return false;
    if (!l.phone || l.sms_opt_out || l.status === 'archived') return false;
    if (!hasName(l) || replied(l) || excl.has(l.id)) return false;
    if (minAgeCutoff && l.created_at && l.created_at < minAgeCutoff) return false; // too old for this window
    if (PROTECTED_STAGES.includes(st)) return false; // never a deal in progress / closed
    if (tabFilter) {
      // Offer-aware: match the lead's REAL CRM tab (a CONTACTING lead with an
      // offer is Offer Curated, not PPC Inflow), so we never drip the wrong group.
      if (!tabFilter.includes(campaignTab(l))) return false;
    } else if (stageFilter.length && !stageFilter.includes(st)) {
      return false; // legacy status match
    }
    return true;
  });
}

export async function enrollLead(sb, campaign, lead) {
  // AUDIENCE WALL: refuse to enroll a lead into a campaign of a different audience
  // (e.g. a buyer into a seller drip). Belt-and-suspenders with leadsForRule.
  if (!audienceAllows(campaign, lead)) return { walled: true, audience: campaignAudience(campaign) };
  let { data: enr, error } = await sb.from('campaign_enrollments')
    .insert({ lead_id: lead.id, campaign_id: campaign.id, status: 'active' })
    .select('id').maybeSingle();
  if (error || !enr) return { already: true };
  const steps = Array.isArray(campaign.steps) ? campaign.steps : [];
  const textRows = [];
  let calls = 0;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step.type === 'rule') continue; // meta, not a sendable step
    // Timing: delayMin (minutes after enrollment) is authoritative; fall back to day.
    const offMin = step.delayMin != null ? Number(step.delayMin) : (Number(step.day) || 0) * 1440;
    const dueAt = new Date(Date.now() + offMin * 60000).toISOString();
    if (step.type === 'call') {
      const row = { lead_id: lead.id, task_type: 'callback', title: step.label || `Follow-up call: ${campaign.name}`, description: `Campaign: ${campaign.name}`, due_at: dueAt, status: 'pending', priority: 'normal', source: 'campaign' };
      const { error: ce } = await sb.from('scheduled_tasks').insert(row);
      if (ce) { const { source, ...noSrc } = row; await sb.from('scheduled_tasks').insert(noSrc).then(() => {}, () => {}); }
      calls++;
    } else {
      textRows.push({ enrollment_id: enr.id, lead_id: lead.id, campaign_id: campaign.id, step_index: i, type: 'text', message: fill(step.message, lead), label: step.label || null, due_at: dueAt, status: 'pending' });
    }
  }
  if (textRows.length) await sb.from('campaign_queue').insert(textRows);
  return { enrolled: true, queued: textRows.length, calls };
}
