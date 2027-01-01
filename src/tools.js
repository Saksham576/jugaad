// What the agent can do. The AI model and the built-in helper both use exactly these tools.
// Reading tools return facts. Changing tools never touch the trip: they put a proposal on screen for the traveller.
import * as E from './engine.js';
import { INTERESTS } from './data.js';

const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, '');
const SMALL = new Set(['the', 'of', 'and', 'fort', 'temple', 'museum', 'by', 'a', 'at', 'to', 'my', 'in', 'near', 'old', 'city', 'art', 'gallery', 'is', 'closed', 'visit', 'station', 'building', 'market', 'bazaar', 'beach', 'caves', 'tower', 'garden', 'food', 'court', 'mahal', 'mandir', 'viewpoint', 'national', 'hotel', 'stay']);

export function findPlace(trip, text) {
  const t = norm(text), words = new Set(t.split(' ').filter(Boolean));
  let best = null;
  for (const p of trip.places) {
    const n = norm(p.name);
    let s = t.includes(n) ? 100 + n.length : 0;
    for (const w of n.split(' ')) if (words.has(w)) s += SMALL.has(w) ? 1 : 10;
    if (s > (best?.s ?? 1)) best = { p, s };
  }
  return best && best.s >= 10 ? best.p : null;
}

const fn = (name, description, properties = {}, required = []) =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const DAY = { type: 'integer', description: 'Day number of the trip, starting at 1' };
const PLACE = { type: 'string', description: 'Place name as the traveller said it' };
const TIME = d => ({ type: 'string', description: d + ', 24-hour HH:MM' });

export const TOOL_SPECS = [
  fn('read_trip', 'The whole current trip: days, times, bookings, costs, backups and problems.'),
  fn('check_fit', 'Check if a place can fit on a day, and what would have to go. Shows a proposal if it fits.', { place: PLACE, day: DAY }, ['place', 'day']),
  fn('places_near', 'Places closest to the hotel or to another place.', { place: { type: 'string', description: '"hotel" or a place name' } }, ['place']),
  fn('what_if_cancelled', 'Work out what happens if a place, the train or the hotel is cancelled, without changing anything.', { what: { type: 'string', description: 'Place name, "train" or "hotel"' } }, ['what']),
  fn('report_problem', 'Something went wrong. Repairs the plan and shows a proposal.', {
    kind: { type: 'string', enum: ['place_closed', 'late_arrival', 'running_late', 'rain', 'hotel_cancelled'] },
    place: PLACE, day: DAY, minutes: { type: 'integer', description: 'Delay in minutes' }, from: TIME('Rain starts'), to: TIME('Rain ends'),
  }, ['kind']),
  fn('change_trip', 'Change budget, length, people, pace or interests. Shows a proposal.', {
    budget: { type: 'integer', description: 'Total in rupees' }, days: { type: 'integer' }, people: { type: 'integer' },
    pace: { type: 'string', enum: ['relaxed', 'normal', 'packed'] },
    add_interests: { type: 'array', items: { type: 'string', enum: INTERESTS } }, remove_interests: { type: 'array', items: { type: 'string', enum: INTERESTS } },
  }),
  fn('add_booking', 'Lock a place to a fixed day and time because the traveller has a ticket.', { place: PLACE, day: DAY, time: TIME('Booked time') }, ['place', 'day', 'time']),
];

const mins = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? m[1] * 60 + +m[2] : null; };
const howLong = m => m < 60 ? `${m} minutes` : `${m / 60 % 1 ? (m / 60).toFixed(1) : m / 60} ${m === 60 ? 'hour' : 'hours'}`;
const name = (trip, id) => E.placeOf(trip, id).name;

export function describeDay(trip, plan, d) {
  const day = plan.timed[d];
  return {
    day: d + 1, date: E.dateOf(trip, d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
    stops: day.stops.map(s => ({ place: name(trip, s.id), from: E.clock(s.begin), to: E.clock(s.end), get_there: `${s.travel.min} min, ${s.travel.mode.toLowerCase()}`, ticket_per_person: E.placeOf(trip, s.id).fee, booked: !!trip.pins[s.id] })),
    lunch: day.lunch && E.clock(day.lunch.begin), back_at: `${day.home}, ${E.clock(day.backAt)}`, cost: plan.cost.perDay[d].total,
  };
}

export function describeDiff(tripA, tripB, x) {
  const w = (t, p) => `day ${p.d + 1}, ${E.clock(p.begin)}`;
  return {
    removed: x.removed.map(r => name(tripA, r.id)), added: x.added.map(r => `${name(tripB, r.id)} (${w(tripB, r.to)})`),
    moved: x.moved.map(r => `${name(tripB, r.id)} (now ${w(tripB, r.to)})`), new_times: x.retimed.map(r => `${name(tripB, r.id)} (now ${E.clock(r.to.begin)})`),
    unchanged_stops: x.same, cost_change_rupees: Math.round(x.cost),
  };
}

// ctx: { trip, plan, backups, propose(trip, title, plan?) }. propose returns the diff it put on screen.
export function runTool(ctx, tool, a = {}) {
  const { trip, plan } = ctx, need = t => { const p = findPlace(trip, t); if (!p) throw new Error(`No place called "${t}" in ${trip.city}. Known places: ${trip.places.map(p => p.name).join(', ')}`); return p; };
  const day = () => { const d = (a.day ?? (trip.now?.day ?? 0) + 1) - 1; if (!(d >= 0 && d < trip.days)) throw new Error(`The trip has ${trip.days} days.`); return d; };
  const show = (t2, title, p2) => ({ shown_to_traveller: 'as a proposal they can accept or refuse', ...describeDiff(trip, t2, ctx.propose(t2, title, p2)) });
  const shut = id => { const pins = { ...trip.pins }; delete pins[id]; return { ...trip, pins, shut: { ...trip.shut, [id]: 'all' } }; };
  const nextStay = () => { const i = trip.stays.map((s, i) => i).filter(i => i !== trip.stay).sort((x, y) => Math.abs(trip.stays[x].night - E.stayOf(trip).night) - Math.abs(trip.stays[y].night - E.stayOf(trip).night))[0]; return { ...trip, stay: i }; };
  switch (tool) {
    case 'read_trip': return {
      city: trip.city, people: trip.people, interests: trip.interests, pace: trip.pace, now: trip.now ? `day ${trip.now.day + 1}, ${E.clock(trip.now.min)}` : 'before the trip',
      arrive: `${trip.gate.name}, ${E.clock(trip.arrive)}`, depart: E.clock(trip.depart), hotel: E.stayOf(trip).name, days: plan.days.map((_, d) => describeDay(trip, plan, d)),
      budget: trip.budget, estimated_total: plan.cost.total, problems: E.conflicts(trip).map(c => c.text),
      backups: Object.fromEntries(Object.entries(ctx.backups).map(([k, v]) => [name(trip, k), v ? name(trip, v) : 'free time'])),
    };
    case 'check_fit': {
      const p = need(a.place), d = day(), r = E.canFit(trip, plan, p.id, d);
      if (!r.ok) return { fits: false, place: p.name, day: d + 1, why: r.why };
      if (r.already) return { fits: true, place: p.name, already_planned: `day ${r.day + 1}, ${E.clock(r.at)}` };
      return { fits: true, place: p.name, day: d + 1, at: E.clock(r.at), would_replace: r.instead ? name(trip, r.instead) : null, ...show(trip, `Add ${p.name} to day ${d + 1}`, E.withDay(trip, plan, d, r.ids)) };
    }
    case 'places_near': {
      const from = /hotel|stay|room/i.test(a.place) ? E.stayOf(trip) : need(a.place);
      return { from: from.name, places: trip.places.filter(p => p !== from).map(p => ({ p, t: E.travel(from, p) })).sort((x, y) => x.t.km - y.t.km).slice(0, 5).map(({ p, t }) => ({ place: p.name, away: `${t.km.toFixed(1)} km, ${t.min} min`, in_plan: plan.days.some(x => x.includes(p.id)) })) };
    }
    case 'what_if_cancelled': {
      if (/train|flight|bus/i.test(a.what)) return { what: 'train', effect: `You would need another way to reach ${trip.city} by ${E.clock(trip.arrive)} on day 1. Tell me the new arrival time and I will repair day 1.`, day_1_stops_at_risk: plan.days[0].map(id => name(trip, id)) };
      const hotel = /hotel|stay|room/i.test(a.what), p = !hotel && need(a.what), t2 = hotel ? nextStay() : shut(p.id);
      return { what: hotel ? E.stayOf(trip).name : p.name, ...(hotel && { nearest_alternative: E.stayOf(t2).name }), only_a_check: true, ...describeDiff(trip, t2, E.diff(trip, plan, t2, E.repairPlan(t2, plan))) };
    }
    case 'report_problem': {
      if (a.kind === 'place_closed') { const p = need(a.place); return show(shut(p.id), `${p.name} is closed`); }
      if (a.kind === 'hotel_cancelled') { const t2 = nextStay(); return { new_hotel: E.stayOf(t2).name, ...show(t2, 'Your hotel was cancelled') }; }
      if (a.kind === 'rain') {
        const d = day(), r = [mins(a.from) ?? 720, mins(a.to) ?? 1080];
        return show({ ...trip, rain: { ...trip.rain, [d]: r } }, `Rain on day ${d + 1}, ${E.clock(r[0])} to ${E.clock(r[1])}`);
      }
      const m = Math.max(0, Math.min(1200, Math.round(a.minutes) || 60));
      if (a.kind === 'late_arrival') return show({ ...trip, arrive: trip.arrive + m }, `You arrive ${howLong(m)} late`);
      if (a.kind === 'running_late') {
        const d = day(), from = trip.now?.day === d ? trip.now.min : E.dayWindow(trip, d)[0];
        return show({ ...E.setNow(trip, plan, { day: d, min: from }), now: { day: d, min: from + m } }, `Running ${howLong(m)} late on day ${d + 1}`);
      }
      throw new Error('Unknown kind of problem');
    }
    case 'change_trip': {
      const t2 = { ...trip, interests: [...new Set([...trip.interests, ...(a.add_interests || [])])].filter(i => INTERESTS.includes(i) && !(a.remove_interests || []).includes(i)) };
      if (a.budget > 0) t2.budget = Math.round(a.budget);
      if (a.days > 0) t2.days = Math.min(7, Math.round(a.days));
      if (a.people > 0) t2.people = Math.min(12, Math.round(a.people));
      if (E.PACE[a.pace]) t2.pace = a.pace;
      // New interests or pace mean a new plan; money, people and length are repairs.
      const fresh = !trip.now && (a.pace || a.add_interests || a.remove_interests);
      const out = show(t2, 'Your trip with the new settings', fresh ? E.buildPlan(t2) : undefined), total = ctx.proposal.plan.cost.total;
      return { ...out, new_total: total, over_budget_by: Math.max(0, total - t2.budget) };
    }
    case 'add_booking': {
      const p = need(a.place), d = day(), at = mins(a.time);
      if (at == null) throw new Error('Time must look like 14:30');
      const t2 = { ...trip, pins: { ...trip.pins, [p.id]: { day: d, at } } }, clash = E.conflicts(t2).filter(c => !E.conflicts(trip).some(o => o.text === c.text));
      if (clash.length) return { booked: false, problems: clash.map(c => c.text) };
      return show(t2, `${p.name} booked, day ${d + 1} at ${E.clock(at)}`);
    }
  }
  throw new Error('Unknown tool ' + tool);
}
