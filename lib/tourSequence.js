import { normalizePropertyKey, DEFAULT_CONFIG } from '@/lib/booking';

// Per-property "Tour Booked" message sequence. Edited in the CRM (Campaigns tab
// + each property's Dispo tab), stored in `tour_sequences`, read by every send
// point (buyer-book = on_booking + guide_booking/guide_change, pb/webhook =
// on_reply, campaigns/run = before_tour/after_tour). Nothing is hardcoded.
//
// NO person/property/phone/link is ever typed into a default step. Names come
// from per-property SETTINGS (sender_name, guide_name) via {sender}/{guide_name}.
//
// A step: { id, trigger, hours?, enabled, text }
//   Buyer triggers: on_booking | on_reply | before_tour | after_tour  (from {sender})
//   Guide triggers (internal, texted to guide_phone): guide_booking | guide_change
// Tokens: {first_name} {property} {tour_date} {tour_time} {guide_name} {sender}
//   {tour_link} {buyer_name} {buyer_phone} {buyer_email} {budget} {down_payment}
//   {timeline} {change}

export const TOUR_TOKENS = [
  'first_name', 'property', 'tour_date', 'tour_time', 'guide_name', 'tour_link',
  'buyer_name', 'buyer_phone', 'buyer_email', 'budget', 'down_payment', 'timeline',
];
export const TOUR_TRIGGERS = [
  { value: 'on_booking', label: 'Buyer: right after booking' },
  { value: 'on_reschedule', label: 'Buyer: when rescheduled' },
  { value: 'on_reply', label: 'Buyer: on first reply' },
  { value: 'before_tour', label: 'Buyer: hours before the tour' },
  { value: 'after_tour', label: 'Buyer: hours after the tour' },
  { value: 'guide_booking', label: 'Guide: new tour booked' },
  { value: 'guide_change', label: 'Guide: reschedule or cancel' },
];
const VALID_TRIGGERS = new Set(TOUR_TRIGGERS.map((t) => t.value));

const DOMAINS = {
  'oak-hill-reserve': 'https://oakhillreserve.land',
  'gilbert-ranch': 'https://gilbertranchtx.com',
  'spokane-ranchettes': 'https://spokaneranchettes.com',
};
export function tourDomain(key) { return DOMAINS[normalizePropertyKey(key)] || 'https://oakhillreserve.land'; }

// Property-local time zone for SMS date/time (Spokane is Pacific, not Central).
export function propertyTz(key) {
  const c = DEFAULT_CONFIG[normalizePropertyKey(key)];
  return (c && c.tz) || 'America/Chicago';
}
export function buildTourLink(key, code) { return code ? `${tourDomain(key)}/t/${code}` : ''; }

export function gateMapsUrl(gatePin, fallbackQuery) {
  const q = (gatePin && gatePin.trim()) || fallbackQuery || '';
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : '';
}

// Default steps: fully token-driven, no typed names/property/links.
function defaultSteps() {
  return [
    { id: 'confirm', trigger: 'on_booking', enabled: true,
      text: `Hey {first_name}, it's {sender} with {property}. Your tour with {guide_name} is booked for {tour_date} at {tour_time}. We're excited to have you out there!\n\nReply YES and I'll send your tour package with directions to the gate and everything you'll want to know about the land.` },
    { id: 'reschedule', trigger: 'on_reschedule', enabled: true,
      text: `Hi {first_name}, your {property} tour is now set for {tour_date} at {tour_time}. See you then!` },
    { id: 'package', trigger: 'on_reply', enabled: true,
      text: `Here's your tour package:\n{tour_link}\n\nSee you soon!` },
    { id: 'reminder', trigger: 'before_tour', hours: 24, enabled: true,
      text: `Hi {first_name}, reminder: your {property} tour is {tour_date} at {tour_time}. Here's everything you'll need:\n{tour_link}\n\nSee you there!` },
    { id: 'guide_new', trigger: 'guide_booking', enabled: true,
      text: `New tour booked: {property}\n{tour_date} at {tour_time}\n\nBuyer: {buyer_name}\nPhone: {buyer_phone}\nEmail: {buyer_email}\n\nBudget: {budget}\nDown payment: {down_payment}\nTimeline: {timeline}` },
    { id: 'guide_update', trigger: 'guide_change', enabled: true,
      text: `{property} tour {change}: {buyer_name}, {buyer_phone}.\n{tour_date} at {tour_time}` },
  ];
}

export const DEFAULT_SEQUENCES = {
  'oak-hill-reserve': { property_name: 'Oak Hill Reserve', sender_name: 'Anthony', guide_name: 'Boo', guide_phone: '', gate_pin: '', steps: defaultSteps() },
  'gilbert-ranch': { property_name: 'Gilbert Ranch', sender_name: 'Anthony', guide_name: 'Fernando', guide_phone: '', gate_pin: '', steps: defaultSteps() },
  'spokane-ranchettes': { property_name: 'Spokane Ranchettes', sender_name: 'Anthony', guide_name: 'Mindy Jo', guide_phone: '', gate_pin: '', steps: defaultSteps() },
};

export function defaultSequence(key) {
  const k = normalizePropertyKey(key);
  const d = DEFAULT_SEQUENCES[k];
  if (d) return { property_key: k, property_name: d.property_name, sender_name: d.sender_name, guide_name: d.guide_name, guide_phone: d.guide_phone, gate_pin: d.gate_pin, steps: d.steps };
  const name = k.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return { property_key: k, property_name: name, sender_name: 'Anthony', guide_name: '', guide_phone: '', gate_pin: '', steps: defaultSteps() };
}

export async function getTourSequence(sb, key) {
  const k = normalizePropertyKey(key);
  try {
    const { data } = await sb.from('tour_sequences')
      .select('property_key, property_name, sender_name, guide_name, guide_phone, gate_pin, steps, agent_id').eq('property_key', k).maybeSingle();
    if (data && Array.isArray(data.steps)) {
      // The assigned AGENT profile is the source of truth for the guide (name +
      // notification phone). Legacy guide_name/guide_phone are the fallback.
      let agent = null;
      if (data.agent_id) {
        try { const { data: a } = await sb.from('agents').select('id, name, phone, email, title, active').eq('id', data.agent_id).maybeSingle(); agent = a || null; } catch { /* no agents table */ }
      }
      return {
        property_key: k, property_name: data.property_name || '',
        sender_name: data.sender_name || 'Anthony',
        agent_id: data.agent_id || null, agent,
        guide_name: (agent && agent.name) || data.guide_name || '',
        guide_phone: (agent && agent.phone) || data.guide_phone || '',
        gate_pin: data.gate_pin || '', steps: data.steps,
      };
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
  const map = {
    first_name: ctx.first_name || 'there',
    property: ctx.property || '',
    tour_date: ctx.tour_date || '',
    tour_time: ctx.tour_time || '',
    guide_name: ctx.guide_name || '',
    sender: ctx.sender || '',
    tour_link: ctx.tour_link || '',
    buyer_name: ctx.buyer_name || '',
    buyer_phone: ctx.buyer_phone || '',
    buyer_email: ctx.buyer_email || '',
    budget: ctx.budget || '',
    down_payment: ctx.down_payment || '',
    timeline: ctx.timeline || '',
    change: ctx.change || '',
  };
  return String(text || '').replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
}

// Common token context for a lead + booking, so every send point fills the same way.
export function tourCtx(seq, { lead = {}, startAt, code, change } = {}) {
  const fd = lead.form_data || {};
  const qual = fd.qualify || {};
  const tz = propertyTz(seq.property_key);
  const dp = startAt ? tourDateParts(startAt, tz) : (fd.tour_at ? tourDateParts(fd.tour_at, tz) : { date: '', time: '' });
  const first = String(lead.full_name || lead.name || '').trim().split(/\s+/)[0] || 'there';
  return {
    first_name: first, property: seq.property_name, sender: seq.sender_name, guide_name: seq.guide_name,
    tour_date: dp.date, tour_time: dp.time,
    tour_link: buildTourLink(seq.property_key, code || fd.tour_code),
    buyer_name: lead.full_name || lead.name || '', buyer_phone: lead.phone || '', buyer_email: lead.email || '',
    budget: qual.budget || '', down_payment: qual.down_payment || '', timeline: qual.timeline || '',
    change: change || '',
  };
}

export function sanitizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.slice(0, 20).map((s, i) => ({
    id: String(s.id || `s${i}`).slice(0, 40),
    trigger: VALID_TRIGGERS.has(s.trigger) ? s.trigger : 'on_booking',
    hours: Number.isFinite(Number(s.hours)) ? Math.max(0, Math.min(336, Number(s.hours))) : 24,
    enabled: s.enabled !== false,
    text: String(s.text || '').slice(0, 1200),
  }));
}
