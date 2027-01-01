// The conversation. With an AI model it is a tool-calling loop; without one, a small built-in helper picks the tool.
import * as E from './engine.js';
import { TOOL_SPECS, runTool, findPlace } from './tools.js';
import { INTERESTS } from './data.js';

// Free models that can call tools. OpenRouter moves to the next one when the first is down.
export const MODELS = ['nvidia/nemotron-3-ultra-550b-a55b:free', 'z-ai/glm-5.3:free', 'google/gemma-4-31b-it:free'];
const SYSTEM = trip => `You are Jugaad, a travel agent who manages one trip to ${trip.city}. Today in the trip: ${trip.now ? `day ${trip.now.day + 1}, ${E.clock(trip.now.min)}` : 'it has not started, so "today" is day 1 and "tomorrow" is day 2'}.
Use the tools for every fact. Never state a time, price, distance or place that a tool did not return. If something is outside ${trip.city} or not in the tools, say you don't have it, with no numbers from memory.
If the traveller reports trouble, call report_problem. If they ask "what if", call what_if_cancelled. Several things went wrong? Make one call for each.
Changing tools only show a proposal; say what it changes and that they can accept it. Never claim it is done.
Answer in at most 60 plain words, in the language of the traveller's latest message. No markdown, no lists.`;

export const key = { get: () => localStorage.getItem('jugaad-openrouter-key') || '', set: v => v ? localStorage.setItem('jugaad-openrouter-key', v) : localStorage.removeItem('jugaad-openrouter-key') };

async function complete(messages) {
  const own = key.get(), body = { messages, tools: TOOL_SPECS, temperature: 0.2, max_tokens: 1200 };
  const r = await fetch(own ? 'https://openrouter.ai/api/v1/chat/completions' : 'api/chat', {
    method: 'POST', signal: AbortSignal.timeout(45000),
    headers: { 'Content-Type': 'application/json', ...(own && { Authorization: 'Bearer ' + own }) },
    body: JSON.stringify(own ? { models: MODELS, ...body } : body),
  });
  const j = await r.json().catch(() => ({})), m = j.choices?.[0]?.message;
  if (!r.ok || !m) throw new Error(j.error?.message || `AI service answered ${r.status}`);
  return m;
}

// Every number in an answer must come from a tool, the trip or the traveller. Returns the ones that don't.
export function strayNumbers(text, sources) {
  const nums = s => String(s).replace(/(\d),(?=\d)/g, '$1').match(/\d+(?::\d+|\.\d+)?/g) || [], known = new Set(sources.flatMap(nums));
  return nums(text).filter(n => !known.has(n) && !(!n.includes(':') && +n <= 31));
}

// onStep(text) reports each tool the agent uses. Returns { text, by: 'ai' | 'helper', why? }.
export async function ask(ctx, history, text, onStep) {
  try {
    const messages = [{ role: 'system', content: SYSTEM(ctx.trip) }, ...history.slice(-8), { role: 'user', content: text }];
    let warned = false;
    for (let turn = 0; turn < 6; turn++) {
      const m = await complete(messages);
      if (!m.tool_calls?.length) {
        if (!m.content?.trim()) throw new Error('empty answer');
        const stray = strayNumbers(m.content, messages.filter(x => x.role !== 'assistant').map(x => x.content));
        if (!stray.length) return { text: m.content.trim(), by: 'ai' };
        if (warned) throw new Error('the answer had numbers no tool gave: ' + stray.join(', '));
        warned = true;
        messages.push({ role: 'assistant', content: m.content }, { role: 'user', content: 'Some numbers there did not come from a tool. Answer again without them.' });
        continue;
      }
      messages.push({ role: 'assistant', content: m.content || '', tool_calls: m.tool_calls });
      for (const c of m.tool_calls) {
        let out;
        try { const a = JSON.parse(c.function.arguments || '{}'); onStep(c.function.name, a); out = runTool(ctx, c.function.name, a); } catch (e) { out = { error: e.message }; }
        messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(out) });
      }
    }
    throw new Error('took too many steps');
  } catch (e) {
    return { ...helper(ctx, text, onStep), by: 'helper', why: e.message };
  }
}

const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);

function changes(x) {
  const s = [];
  if (x.removed.length) s.push(`${list(x.removed)} would go`);
  if (x.added.length) s.push(`${list(x.added)} would come in`);
  if (x.moved.length) s.push(`${list(x.moved)} would move`);
  if (x.new_times.length) s.push(`${x.new_times.length} ${x.new_times.length === 1 ? 'stop gets' : 'stops get'} a new time`);
  const c = x.cost_change_rupees, money = c ? ` It costs ₹${Math.abs(c).toLocaleString('en-IN')} ${c > 0 ? 'more' : 'less'}.` : '';
  return (s.length ? s.join('; ') + '.' : 'Nothing else in your plan changes.') + money + (x.unchanged_stops ? ` ${x.unchanged_stops} stops stay exactly as they are.` : '');
}

export function helper(ctx, text, onStep = () => {}) {
  const { trip, plan } = ctx, t = text.toLowerCase(), today = trip.now?.day ?? 0;
  const use = (n, a) => { onStep(n, a); return runTool(ctx, n, a); };
  let day = /day (\d)/.test(t) ? +RegExp.$1 : /tomorrow/.test(t) ? today + 2 : /last day/.test(t) ? trip.days : today + 1;
  const place = findPlace(trip, text), said = /today|tomorrow|day \d|last day/.test(t);
  const clockIn = () => { const m = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)/.exec(t) || /(\d{1,2}):(\d{2})/.exec(t); return m && `${m[3] === 'pm' ? m[1] % 12 + 12 : m[3] === 'am' ? m[1] % 12 : m[1]}:${m[2] || '00'}`; };
  const delay = () => /half an hour/.test(t) ? 30 : /(\d+(?:\.\d+)?)\s*(h|hour)/.test(t) ? RegExp.$1 * 60 : /(\d+)\s*(m|min)/.test(t) ? +RegExp.$1 : /an hour/.test(t) ? 60 : 60;
  try {
    const what = /hotel|room/.test(t) ? 'hotel' : /train|flight|bus/.test(t) ? 'train' : place?.name;
    if (/what (happens )?if|what happens/.test(t) && what && /cancel|clos|shut|unavailable|lose/.test(t)) {
      const r = use('what_if_cancelled', { what });
      return { text: r.effect || `If ${r.what} is cancelled: ${r.nearest_alternative ? `the closest match is ${r.nearest_alternative}. ` : ''}${changes(r)} I haven't changed anything.` };
    }
    if (/near|close to|close by|around/.test(t) && !/closed/.test(t)) {
      const r = use('places_near', { place: place?.name || 'hotel' });
      return { text: `Closest to ${r.from}: ${list(r.places.map(p => `${p.place} (${p.away})`))}.` };
    }
    if (/hotel|room/.test(t) && /cancel|closed|gone/.test(t)) { const r = use('report_problem', { kind: 'hotel_cancelled' }); return { text: `The closest match is ${r.new_hotel}. ${changes(r)}` }; }
    if (/\brain|storm/.test(t)) return { text: changes(use('report_problem', { kind: 'rain', day })) };
    if (/(train|flight|bus|arriv).*(late|delay)|(late|delay).*(train|flight|bus|arriv)/.test(t)) return { text: changes(use('report_problem', { kind: 'late_arrival', minutes: delay() })) };
    if (/late|delay|overslept|stuck/.test(t)) return { text: changes(use('report_problem', { kind: 'running_late', day, minutes: delay() })) };
    if (place && /closed|cancel|shut|unavailable|sold out/.test(t)) return { text: changes(use('report_problem', { kind: 'place_closed', place: place.name })) };
    if (/budget|₹|rs\.? ?\d|rupee/.test(t) && /\d/.test(t)) {
      const m = /(\d[\d,]*(?:\.\d+)?)\s*(k|lakh)?/.exec(t.replace(/day \d/, '')), r = use('change_trip', { budget: parseFloat(m[1].replace(/,/g, '')) * (m[2] === 'k' ? 1e3 : m[2] ? 1e5 : 1) });
      return { text: changes(r) + (r.over_budget_by ? ` Even so it is ₹${r.over_budget_by.toLocaleString('en-IN')} over, so a cheaper stay or fewer days would be needed.` : '') };
    }
    if (/(\d) days/.test(t)) return { text: changes(use('change_trip', { days: +RegExp.$1 })) };
    const pace = /relax|slow|tired/.test(t) ? 'relaxed' : /packed|more things|faster/.test(t) ? 'packed' : null;
    if (pace) return { text: changes(use('change_trip', { pace })) };
    const tags = INTERESTS.filter(i => t.includes(i.toLowerCase().replace(/s$/, '')));
    if (!place && tags.length && /more|less|no |add|like|love|fewer/.test(t)) return { text: changes(use('change_trip', /less|no |fewer/.test(t) ? { remove_interests: tags } : { add_interests: tags })) };
    if (place && /book|ticket/.test(t) && clockIn()) { const r = use('add_booking', { place: place.name, day, time: clockIn() }); return { text: r.problems ? r.problems.join(' ') : `Locked in. ${changes(r)}` }; }
    if (place) {
      const r = use('check_fit', { place: place.name, day });
      if (r.already_planned) return { text: `${r.place} is already in your plan: ${r.already_planned}.` };
      return { text: r.fits ? `Yes. ${r.place} fits on day ${r.day} at ${r.at}${r.would_replace ? `, if you give up ${r.would_replace}` : ', without losing anything'}.` : `No, ${r.why}.` };
    }
    if (/cost|spend|budget|money/.test(t)) { const r = use('read_trip'); return { text: `About ₹${r.estimated_total.toLocaleString('en-IN')} in total, against a budget of ₹${r.budget.toLocaleString('en-IN')}.` }; }
    if (said || /what|when|plan|do |morning|evening|next/.test(t)) {
      const d = use('read_trip').days[day - 1];
      if (!d) return { text: `Your trip has ${trip.days} days, so there is no day ${day}.` };
      const half = /morning/.test(t) ? s => / AM$/.test(s.from) : /afternoon|evening|night/.test(t) ? s => / PM$/.test(s.from) : () => true, s = d.stops.filter(half);
      return { text: s.length ? `Day ${day}: ${list(s.map(x => `${x.place} at ${x.from}`))}.` : `Nothing is planned for that part of day ${day}. It's free time.` };
    }
  } catch (e) { return { text: e.message }; }
  return { text: 'I can check if a place fits, find what is near your hotel, or repair the plan. Try "Amber Fort is closed" or "my train is 3 hours late".' };
}
