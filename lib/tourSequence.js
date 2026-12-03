import { normalizePropertyKey } from '@/lib/booking';

// Per-property "Tour Booked" message sequence. Edited in the CRM (Campaigns tab
// + each property's Dispo tab), stored in the `tour_sequences` table, and read
// by every send point (buyer-book = on_booking, pb/webhook = on_reply,
// campaigns/run = before_tour/after_tour). Nothing here is hardcoded in the
// send paths anymore; they all go through getTourSequence().
//
// A step: { id, trigger, hours?, sender, enabled, text }
//   trigger: 'on_booking' | 'on_reply' | 'before_tour' | 'after_tour'
//   hours:   number (before_tour / after_tour only)
// Tokens the text may use: {first_name} {tour_date} {tour_time} {guide_name}
//   {tour_link} {sender}. Rules enforced in code (not editable): a reply exits
//   any follow-up, one short https link on its own line, Project Blue only.

export const TOUR_TOKENS = ['first_name', 'tour_date', 'tour_time', 'guide_name', 'tour_link'];
export const TOUR_TRIGGERS = [
  { value: 'on_booking', label: 'Right after booking' },
  { value: 'on_reply', label: 'On first reply' },
  { value: 'before_tour', label: 'Hours before the tour' },
  { value: 'after_tour', label: 'Hours after the tour' },
];

const DOMAINS = {
  'oak-hill-reserve': 'https://oakhillreserve.land',
  'gilbert-ranch': 'https://gilbertranchtx.com',
};
export function tourDomain(key) { return DOMAINS[normalizePropertyKey(key)] || 'https://oakhillreserve.land'; }
export function buildTourLink(key, code) { return code ? `${tourDomain(key)}/t/${code}` : ''; }

// Factory so each property's default is an independent copy.
function defaultSteps(propertyName) {
  return [
    { id: 'confirm', trigger: 'on_booking', sender: 'Anthony', enabled: true,
      text: `Hey {first_name}, it's {sender} with ${propertyName}. You're scheduled to tour the land with {guide_name} on {tour_date} at {tour_time}. We're excited to have you out there!\n\nReply YES to confirm and I'll send your tour package with directions to the gate and everything you'll want to know about the land.` },
    { id: 'package', trigger: 'on_reply', sender: 'Anthony', enabled: true,
      text: `Here's your tour package:\n{tour_link}\n\nHave a great time out there, and see you there!` },
    { id: 'welcome', trigger: 'on_reply', sender: 'Boo', enabled: true,
      text: `Hi {first_name}, it's {sender} with ${propertyName}. Looking forward to meeting you at your tour. If you have any questions before then, just reply here.` },
    { id: 'reminder', trigger: 'before_tour', hours: 24, sender: 'Anthony', enabled: true,
      text: `Hi {first_name}, reminder: your ${propertyName} tour is {tour_date} at {tour_time}. Here's everything you'll need:\n{tour_link}\n\nSee you there!` },
  ];
}

export const DEFAULT_SEQUENCES = {
  'oak-hill-reserve': { property_name: 'Oak Hill Reserve', guide_name: 'Boo', steps: defaultSteps('Oak Hill Reserve') },
  'gilbert-ranch': { property_name: 'Gilbert Ranch', guide_name: '', steps: defaultSteps('Gilbert Ranch') },
};

export function defaultSequence(key) {
  const k = normalizePropertyKey(key);
  const d = DEFAULT_SEQUENCES[k];
  if (d) return { property_key: k, property_name: d.property_name, guide_name: d.guide_name, steps: d.steps };
  // Unknown property: a generic shell the editor can fill.
  const name = k.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return { property_key: k, property_name: name, guide_name: '', steps: defaultSteps(name) };
}

// The saved sequence for a property, or the code default if none saved yet.
export async function getTourSequence(sb, key) {
  const k = normalizePropertyKey(key);
  try {
    const { data } = await sb.from('tour_sequences')
      .select('property_key, property_name, guide_name, steps').eq('property_key', k).maybeSingle();
    if (data && Array.isArray(data.steps)) {
      return { property_key: k, property_name: data.property_name || '', guide_name: data.guide_name || '', steps: data.steps };
    }
  } catch { /* table missing or error: fall back to defaults */ }
  return defaultSequence(k);
}

export function stepsForTrigger(seq, trigger) {
  return (seq.steps || []).filter((s) => s && s.trigger === trigger && s.enabled !== false);
}

export function tourDateParts(tourAt, tz = 'America/Chicago') {
  const d = new Date(tourAt);
  return {
    date: new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'short', day: 'numeric' }).format(d),
    time: new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(d),
  };
}

export function fillTourTokens(text, ctx = {}) {
  return String(text || '')
    .replace(/\{first_name\}/g, ctx.first_name || 'there')
    .replace(/\{tour_date\}/g, ctx.tour_date || '')
    .replace(/\{tour_time\}/g, ctx.tour_time || '')
    .replace(/\{guide_name\}/g, ctx.guide_name || '')
    .replace(/\{tour_link\}/g, ctx.tour_link || '')
    .replace(/\{sender\}/g, ctx.sender || '');
}

// Validate/normalize a steps array coming from the editor (defensive).
export function sanitizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  const valid = new Set(['on_booking', 'on_reply', 'before_tour', 'after_tour']);
  return steps.slice(0, 20).map((s, i) => ({
    id: String(s.id || `s${i}`).slice(0, 40),
    trigger: valid.has(s.trigger) ? s.trigger : 'on_booking',
    hours: Number.isFinite(Number(s.hours)) ? Math.max(0, Math.min(336, Number(s.hours))) : 24,
    sender: String(s.sender || '').slice(0, 40),
    enabled: s.enabled !== false,
    text: String(s.text || '').slice(0, 1200),
  }));
}
