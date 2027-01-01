// The planner. Plain functions, no network and no AI: it decides what is possible,
// so the AI can talk about the trip but can never invent a time, a price or a place.

const RAD = Math.PI / 180;
export const clock = m => `${Math.floor(m / 60) % 12 || 12}:${String(Math.round(m) % 60).padStart(2, '0')} ${Math.floor(m / 60) % 24 < 12 ? 'AM' : 'PM'}`;
export const dateOf = (trip, d) => new Date(Date.parse(trip.start + 'T00:00:00Z') + d * 864e5);
export const weekday = (trip, d) => dateOf(trip, d).getUTCDay();
export const PACE = { relaxed: 3, normal: 5, packed: 6 };

export function travel(a, b) {
  const x = Math.sin((b.lat - a.lat) * RAD / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(x)) * 1.35; // streets are longer than straight lines
  return km < 1.2
    ? { km, min: Math.round(km * 13) + 2, mode: 'Walk', cost: 0 }
    : { km, min: Math.round(km * 3) + 8, mode: 'Auto or cab', cost: Math.round(30 + km * 17) };
}

export const placeOf = (trip, id) => trip.places.find(p => p.id === id);
export const stayOf = trip => trip.stays[trip.stay];
const startPoint = (trip, d) => d === 0 ? trip.gate : stayOf(trip);
const endPoint = (trip, d) => d === trip.days - 1 ? trip.gate : stayOf(trip);

export function dayWindow(trip, d) {
  return [
    Math.max(trip.dayStart, d === 0 ? trip.arrive + 30 : 0),
    Math.min(trip.dayEnd, d === trip.days - 1 ? trip.depart - 60 : 1440),
  ];
}

// Why a place can't be visited at all on a day, or '' if it can.
export function closedReason(trip, p, d) {
  const shut = trip.shut[p.id];
  if (shut && (shut === 'all' || shut.includes(d))) return `${p.name} is unavailable`;
  if (p.closed.includes(weekday(trip, d))) return `${p.name} is closed on ${dateOf(trip, d).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' })}s`;
  return '';
}

export function score(trip, p) {
  return p.must * 6 + 22 * p.tags.filter(t => trip.interests.includes(t)).length - p.fee * 0.02;
}

// Walk through a day in order. Returns the timed day, or { ok: false, why }.
export function walkDay(trip, d, ids) {
  const [t0, t1] = dayWindow(trip, d), home = endPoint(trip, d), rain = trip.rain[d];
  const done = trip.done[d] || [];
  const stops = [...done];
  let pos = startPoint(trip, d), t = t0, lunch = null, go = 0, km = 0, wait = 0, value = 0, ride = 0;
  for (const s of done) {
    const p = placeOf(trip, s.id);
    go += s.travel.min; km += s.travel.km; ride += s.travel.cost; value += score(trip, p); pos = p; t = Math.max(t, s.end);
  }
  if (trip.now?.day === d) t = Math.max(t, trip.now.min);
  const clear = t;
  for (const id of ids) {
    if (done.some(s => s.id === id)) continue;
    const p = placeOf(trip, id), pin = trip.pins[id], why = closedReason(trip, p, d);
    if (why) return { ok: false, why, id };
    if (pin && pin.day !== d) return { ok: false, why: `${p.name} is booked for day ${pin.day + 1}`, id };
    const tr = travel(pos, p);
    if (!lunch && t >= 735 && t < 930 && !(pin && t + 45 + tr.min > pin.at)) {
      lunch = { begin: t, end: t + 45, after: stops.length };
      t += 45;
    }
    const arrive = t + tr.min;
    let begin = Math.max(arrive, p.open);
    if (pin) {
      if (arrive > pin.at) return { ok: false, why: `you would reach ${p.name} at ${clock(arrive)}, after your ${clock(pin.at)} booking`, id };
      begin = pin.at;
    }
    else if (trip.hold[d]?.[id] > begin) begin = trip.hold[d][id]; // keep the time it had before the repair
    else if (p.best && begin < p.best[0] && p.best[0] - begin <= 100) begin = p.best[0]; // worth a break for the light
    if (rain && !p.indoor && begin < rain[1] && begin + p.dur > rain[0]) {
      if (pin) return { ok: false, why: `rain is expected during ${p.name}`, id };
      begin = rain[1];
    }
    if (begin < p.open || begin + p.dur > p.close || begin > (p.last ?? 1440)) return { ok: false, why: `${p.name} would be closing by then`, id };
    stops.push({ id, arrive, begin, end: begin + p.dur, travel: tr });
    wait += begin - arrive; go += tr.min; km += tr.km; ride += tr.cost;
    value += score(trip, p) + (p.best ? (begin >= p.best[0] && begin <= p.best[1] ? 25 : -20) : 0);
    t = begin + p.dur; pos = p;
  }
  const back = travel(pos, home);
  if (stops.length > done.length && t + back.min > t1) return { ok: false, why: d === trip.days - 1 ? 'you would miss your departure' : 'the day would end too late', id: stops.at(-1).id };
  if (!lunch && t >= 720 && t < 930 && t + 45 + back.min <= t1) { lunch = { begin: t, end: t + 45, after: stops.length }; t += 45; }
  go += back.min; km += back.km; ride += back.cost;
  return { ok: true, stops, lunch, back, home: home.name, backAt: t + back.min, clear, go, km, wait, ride, value: value - go * 0.45 - wait * 0.25 };
}

const permute = a => a.length < 2 ? [a] : a.flatMap((x, i) => permute([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [x, ...r]));

// Best order for a day, keeping finished stops first.
function bestOrder(trip, d, ids) {
  const done = (trip.done[d] || []).map(s => s.id), rest = ids.filter(i => !done.includes(i));
  let best = null;
  for (const o of permute(rest)) {
    const day = walkDay(trip, d, [...done, ...o]);
    if (day.ok && (!best || day.value > best.day.value + 1e-9)) best = { ids: [...done, ...o], day };
  }
  return best;
}

function bestInsert(trip, days, id, only, cap = PACE[trip.pace]) {
  let best = null;
  days.forEach((ids, d) => {
    if (only && !only.includes(d) || trip.now && d < trip.now.day) return;
    if (ids.length >= cap && !trip.pins[id]) return;
    const base = walkDay(trip, d, ids);
    for (let i = (trip.done[d] || []).length; i <= ids.length; i++) {
      const next = [...ids.slice(0, i), id, ...ids.slice(i)], day = walkDay(trip, d, next);
      if (!day.ok) continue;
      const gain = day.value - (base.ok ? base.value : 0);
      if (!best || gain > best.gain) best = { d, ids: next, gain, day };
    }
  });
  return best;
}

function fill(trip, days, only, tried = { n: 0 }, keepOrder = false) {
  for (;;) {
    let top = null;
    const used = new Set(days.flat());
    for (const p of trip.places) {
      if (used.has(p.id) || trip.pins[p.id]) continue;
      tried.n++;
      const b = bestInsert(trip, days, p.id, only);
      if (b && b.gain > (keepOrder ? 4 : 12) && (!top || b.gain > top.gain)) top = b;
    }
    if (!top) return;
    days[top.d] = keepOrder ? top.ids : bestOrder(trip, top.d, top.ids).ids;
  }
}

export function costs(trip, days) {
  const walked = days.map((ids, d) => walkDay(trip, d, ids));
  const perDay = walked.map((w, d) => {
    const tickets = days[d].reduce((s, id) => s + placeOf(trip, id).fee, 0) * trip.people;
    const local = (w.ok ? w.ride : 0) * Math.ceil(trip.people / 3);
    const food = trip.food * trip.people;
    const stay = d < trip.days - 1 ? stayOf(trip).night * Math.ceil(trip.people / 2) : 0;
    return { tickets, local, food, stay, total: tickets + local + food + stay };
  });
  const sum = k => perDay.reduce((s, x) => s + x[k], 0);
  return { perDay, tickets: sum('tickets'), local: sum('local'), food: sum('food'), stay: sum('stay'), fare: trip.fare * trip.people, total: sum('total') + trip.fare * trip.people };
}

// Drop paid stops, least loved per rupee first, until the trip fits the budget.
function trimToBudget(trip, days) {
  const cut = [];
  while (costs(trip, days).total > trip.budget) {
    const fixed = new Set([...Object.keys(trip.pins), ...trip.done.flat().filter(Boolean).map(s => s.id)]);
    const paid = days.flatMap((ids, d) => ids.map(id => ({ id, d, p: placeOf(trip, id) }))).filter(x => x.p.fee > 0 && !fixed.has(x.id));
    if (!paid.length) break;
    paid.sort((a, b) => score(trip, a.p) / a.p.fee - score(trip, b.p) / b.p.fee);
    days[paid[0].d] = days[paid[0].d].filter(i => i !== paid[0].id);
    cut.push(paid[0].id);
  }
  return cut;
}

function finish(trip, days, extra = {}) {
  return { days, timed: days.map((ids, d) => walkDay(trip, d, ids)), cost: costs(trip, days), ...extra };
}

export function newTrip(city, o = {}) {
  return {
    city: city.name, local: city.local, gate: city.gate, stays: city.stays, food: city.food, places: city.places, source: city.source || 'pack',
    start: '2027-01-08', days: 3, people: 2, budget: 25000, interests: ['History', 'Food'], pace: 'normal',
    dayStart: 540, dayEnd: 1290, arrive: 510, depart: 1200, fare: 900, stay: 1,
    pins: {}, shut: {}, rain: {}, done: [], hold: [], now: null, ...o,
  };
}

export function buildPlan(trip) {
  trip.hold = [];
  const days = Array.from({ length: trip.days }, () => []);
  for (const [id, pin] of Object.entries(trip.pins).sort((a, b) => a[1].at - b[1].at)) {
    const b = pin.day < trip.days && bestInsert(trip, days, id, [pin.day]);
    if (b) days[b.d] = b.ids;
  }
  fill(trip, days);
  // Move single stops between days while that makes the whole trip better.
  const frozen = new Set(Object.keys(trip.pins));
  for (let again = true, n = 0; again && n < 20; n++) {
    again = false;
    for (let d = 0; d < days.length; d++) for (const id of [...days[d]]) {
      if (frozen.has(id)) continue;
      const without = days[d].filter(i => i !== id), b = bestInsert(trip, days.map((x, i) => i === d ? without : x), id);
      const before = walkDay(trip, d, days[d]), after = walkDay(trip, d, without);
      if (b && b.d !== d && after.ok && b.gain > before.value - after.value + 1) { days[d] = without; days[b.d] = b.ids; again = true; }
    }
  }
  const cut = trimToBudget(trip, days);
  return finish(trip, days.map((ids, d) => bestOrder(trip, d, ids)?.ids ?? ids), { cut });
}

// Repair keeps everything that still works. It only touches days that broke.
// It writes the times worth keeping into trip.hold, so pass the changed copy of the trip, not the original.
export function repairPlan(trip, old) {
  const trace = [], tried = { n: 0 };
  let days = Array.from({ length: trip.days }, (_, d) => [...(old.days[d] || [])]);
  const lost = old.days.slice(trip.days).flat();
  // Ask every surviving stop to keep its old time. A day that can't manage that is released below.
  trip.hold = old.timed.map(day => day.ok ? Object.fromEntries(day.stops.map(s => [s.id, s.begin])) : null);
  const touched = new Set();
  days.forEach((ids, d) => {
    if (trip.now && d < trip.now.day) return;
    const fixed = new Set((trip.done[d] || []).map(s => s.id));
    // The user's own "don't want it" and the day-of-week closures both show up here.
    for (const id of [...ids]) {
      const pin = trip.pins[id];
      if (pin && pin.day !== d && !fixed.has(id)) { ids.splice(ids.indexOf(id), 1); touched.add(d); continue; } // it has a ticket for another day
      const why = !fixed.has(id) && closedReason(trip, placeOf(trip, id), d);
      if (why) { ids.splice(ids.indexOf(id), 1); lost.push(id); touched.add(d); trace.push(`Day ${d + 1}: ${why}`); }
    }
    let day = walkDay(trip, d, ids);
    if (!day.ok) {
      touched.add(d);
      trip.hold[d] = null;
      trace.push(`Day ${d + 1} no longer works: ${day.why}`);
      const re = ids.length <= 6 && bestOrder(trip, d, ids);
      if (re) { ids.splice(0, ids.length, ...re.ids); trace.push(`Day ${d + 1}: a new order saves every stop`); day = re.day; }
      while (!day.ok) {
        const loose = ids.filter(id => !fixed.has(id) && !trip.pins[id]);
        // Drop the single stop whose loss hurts least; if none fixes the day, drop the least loved.
        const options = loose.map(id => ({ id, b: bestOrder(trip, d, ids.filter(i => i !== id)) }));
        tried.n += options.length;
        const good = options.filter(o => o.b).sort((a, b) => b.b.day.value - a.b.day.value)[0];
        const drop = good?.id ?? loose.sort((a, b) => score(trip, placeOf(trip, a)) - score(trip, placeOf(trip, b)))[0] ?? ids.find(id => !fixed.has(id));
        if (!drop) break;
        ids.splice(0, ids.length, ...(good ? good.b.ids : ids.filter(i => i !== drop)));
        lost.push(drop);
        day = walkDay(trip, d, ids);
      }
    }
  });
  for (const [id, pin] of Object.entries(trip.pins)) {
    if (days.flat().includes(id) || pin.day >= trip.days) continue;
    for (let b; !(b = bestInsert(trip, days, id, [pin.day]));) {
      const loose = days[pin.day].filter(i => !trip.pins[i] && !(trip.done[pin.day] || []).some(s => s.id === i));
      if (!loose.length) break;
      const drop = loose.sort((a, b) => score(trip, placeOf(trip, a)) - score(trip, placeOf(trip, b)))[0];
      days[pin.day] = days[pin.day].filter(i => i !== drop); lost.push(drop); touched.add(pin.day);
      trace.push(`Day ${pin.day + 1}: making room for your booking`);
    }
    const b = bestInsert(trip, days, id, [pin.day]);
    if (b) { days[pin.day] = b.ids; touched.add(pin.day); }
  }
  for (const id of lost.sort((a, b) => score(trip, placeOf(trip, b)) - score(trip, placeOf(trip, a)))) {
    if (days.flat().includes(id) || trip.pins[id]) continue;
    const b = bestInsert(trip, days, id, null, PACE[trip.pace] + 1);
    tried.n++;
    if (b && b.gain > 0) { days[b.d] = b.ids; touched.add(b.d); trace.push(`${placeOf(trip, id).name} still fits on day ${b.d + 1}, so it moved instead of being dropped`); }
  }
  for (let d = old.days.length; d < trip.days; d++) touched.add(d);
  if (touched.size) fill(trip, days, [...touched], tried, true);
  const cut = trimToBudget(trip, days);
  if (cut.length) trace.push(`Removed to stay in budget: ${cut.map(id => placeOf(trip, id).name).join(', ')}`);
  trace.push(`Compared ${tried.n} possible changes`);
  return finish(trip, days, { cut, trace });
}

export function diff(tripA, a, tripB, b) {
  const at = (plan, id) => { for (let d = 0; d < plan.days.length; d++) { const s = plan.timed[d].ok && plan.timed[d].stops.find(s => s.id === id); if (s) return { d, begin: s.begin }; } };
  const ids = new Set([...a.days.flat(), ...b.days.flat()]), out = { removed: [], added: [], moved: [], retimed: [], same: 0, cost: b.cost.total - a.cost.total };
  for (const id of ids) {
    const x = at(a, id), y = at(b, id);
    if (x && !y) out.removed.push({ id, from: x });
    else if (!x && y) out.added.push({ id, to: y });
    else if (x && y && x.d !== y.d) out.moved.push({ id, from: x, to: y });
    else if (x && y && Math.abs(x.begin - y.begin) >= 10) out.retimed.push({ id, from: x, to: y });
    else if (x && y) out.same++;
  }
  return out;
}

// For each coming stop: what would you do if it were shut? Tested by really running the repair.
export function backups(trip, plan) {
  const out = {};
  plan.days.forEach((ids, d) => ids.forEach(id => {
    if ((trip.done[d] || []).some(s => s.id === id)) return;
    const t2 = { ...trip, shut: { ...trip.shut, [id]: 'all' }, pins: { ...trip.pins } };
    delete t2.pins[id];
    const fixed = repairPlan(t2, plan);
    out[id] = diff(trip, plan, t2, fixed).added.map(x => x.id)[0] ?? null;
  }));
  return out;
}

// Problems between the user's own bookings, found before planning around them.
export function conflicts(trip) {
  const out = [], pins = Object.entries(trip.pins).map(([id, pin]) => ({ id, ...pin, p: placeOf(trip, id) })).sort((a, b) => a.day - b.day || a.at - b.at);
  for (const x of pins) {
    if (x.day >= trip.days) { out.push({ id: x.id, text: `${x.p.name} is booked for day ${x.day + 1}, but the trip is only ${trip.days} days long.` }); continue; }
    const why = closedReason(trip, x.p, x.day), [t0, t1] = dayWindow(trip, x.day);
    if (why) out.push({ id: x.id, text: `${why} on day ${x.day + 1}, but you have a booking at ${clock(x.at)}.` });
    else if (x.at < x.p.open || x.at + x.p.dur > x.p.close) out.push({ id: x.id, text: `${x.p.name} is open ${clock(x.p.open)} to ${clock(x.p.close)}, so a ${clock(x.at)} booking doesn't fit.` });
    else if (x.at < t0 + travel(startPoint(trip, x.day), x.p).min) out.push({ id: x.id, text: `You can't reach ${x.p.name} by ${clock(x.at)} on day ${x.day + 1}.` });
    else if (x.at + x.p.dur + travel(x.p, endPoint(trip, x.day)).min > t1) out.push({ id: x.id, text: `${x.p.name} at ${clock(x.at)} ends too late on day ${x.day + 1}.` });
  }
  for (let i = 1; i < pins.length; i++) {
    const a = pins[i - 1], b = pins[i];
    if (a.day !== b.day) continue;
    const need = a.at + a.p.dur + travel(a.p, b.p).min;
    if (need > b.at) out.push({ id: b.id, text: `${a.p.name} (${clock(a.at)}) and ${b.p.name} (${clock(b.at)}) clash on day ${a.day + 1}. You'd reach the second one at ${clock(need)}.` });
  }
  return out;
}

// A second opinion on a finished plan, written without walkDay so a bug there can't hide.
export function audit(trip, plan) {
  const bad = [], seen = new Set();
  plan.timed.forEach((day, d) => {
    if (!day.ok) return void bad.push(`day ${d + 1} is not timed: ${day.why}`);
    const shutday = trip.now && d < trip.now.day, done = new Set((trip.done[d] || []).map(s => s.id));
    let free = Math.max(trip.dayStart, d === 0 ? trip.arrive + 30 : 0), pos = d === 0 ? trip.gate : trip.stays[trip.stay];
    for (const s of day.stops) {
      const p = placeOf(trip, s.id);
      if (seen.has(s.id)) bad.push(`${s.id} appears twice`);
      seen.add(s.id);
      if (!shutday && !done.has(s.id)) {
        if (s.begin < free + travel(pos, p).min) bad.push(`${s.id} starts before you can get there`);
        if (s.begin < p.open || s.end > p.close) bad.push(`${s.id} is outside opening hours`);
        if (p.closed.includes(weekday(trip, d))) bad.push(`${s.id} is closed that weekday`);
        const shut = trip.shut[s.id];
        if (shut === 'all' || shut?.includes(d)) bad.push(`${s.id} is unavailable`);
        const r = trip.rain[d];
        if (r && !p.indoor && s.begin < r[1] && s.end > r[0]) bad.push(`${s.id} is in the rain`);
        const pin = trip.pins[s.id];
        if (pin && (pin.day !== d || pin.at !== s.begin)) bad.push(`${s.id} misses its booking`);
        if (trip.now?.day === d && s.begin < trip.now.min) bad.push(`${s.id} starts in the past`);
      }
      free = s.end; pos = p;
    }
    if (d === trip.days - 1 && day.stops.length > done.size && day.backAt > trip.depart - 60) bad.push('misses the departure');
  });
  return bad;
}

// "Can I fit this in?" Tries as is, then by giving up one stop.
export function canFit(trip, plan, id, d) {
  const p = placeOf(trip, id), where = plan.days.findIndex(ids => ids.includes(id));
  if (where >= 0) return { ok: true, already: true, day: where, at: plan.timed[where].stops.find(s => s.id === id)?.begin };
  const why = closedReason(trip, p, d);
  if (why) return { ok: false, why };
  if (trip.now && d < trip.now.day) return { ok: false, why: 'that day is over' };
  const b = bestInsert(trip, plan.days, id, [d], 99);
  if (b) return { ok: true, day: d, at: b.day.stops.find(s => s.id === id).begin, ids: b.ids };
  const done = (trip.done[d] || []).map(s => s.id);
  const swaps = plan.days[d].filter(i => !trip.pins[i] && !done.includes(i)).map(out => {
    const r = bestInsert(trip, plan.days.map((x, i) => i === d ? x.filter(y => y !== out) : x), id, [d], 99);
    return r && { out, r };
  }).filter(Boolean).sort((a, b) => b.r.day.value - a.r.day.value);
  if (swaps[0]) return { ok: true, day: d, at: swaps[0].r.day.stops.find(s => s.id === id).begin, instead: swaps[0].out, ids: swaps[0].r.ids };
  return { ok: false, why: `there isn't enough time left on day ${d + 1}` };
}

export function withDay(trip, plan, d, ids) {
  return finish(trip, plan.days.map((x, i) => i === d ? ids : x), { cut: [] });
}

// Mark the clock. Stops that have begun are kept exactly as they happened.
export function setNow(trip, plan, now) {
  const done = now ? plan.timed.map((day, d) => day.ok ? day.stops.filter(s => d < now.day || d === now.day && s.begin < now.min) : []) : [];
  return { ...trip, now, done };
}
