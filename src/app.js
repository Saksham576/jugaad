import { CITIES, INTERESTS } from './data.js';
import * as E from './engine.js';
import { ask, key } from './agent.js';
import { runTool } from './tools.js';
import { rainForecast, liveCity } from './live.js';

const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rs = n => '₹' + Math.round(n).toLocaleString('en-IN');
const toMin = v => { const [h, m] = v.split(':'); return h * 60 + +m; }, toTime = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const day = (t, d, o) => E.dateOf(t, d).toLocaleDateString('en-IN', { timeZone: 'UTC', ...o });
const STORE = 'jugaad-trip-1';

const ctx = {
  trip: null, plan: null, backups: {}, proposal: null,
  propose(trip, title, plan = E.repairPlan(trip, this.plan)) {
    const diff = E.diff(this.trip, this.plan, trip, plan);
    this.proposal = { trip, plan, title, diff };
    const first = [...diff.added.map(x => x.to.d), ...diff.removed.map(x => x.from.d), ...diff.moved.map(x => x.to.d), ...diff.retimed.map(x => x.to.d)].sort()[0];
    if (first !== undefined) shown = first;
    return diff;
  },
};
let shown = 0, history = [], weather = '';

function setTrip(trip, plan) {
  ctx.trip = trip; ctx.plan = plan; ctx.backups = E.backups(trip, plan); ctx.proposal = null;
  shown = Math.min(shown, trip.days - 1);
  localStorage.setItem(STORE, JSON.stringify({ trip, days: plan.days }));
  render();
}

// Several problems can stack up: a new proposal starts from the one on screen, not from the old plan.
function desk() {
  const from = ctx.proposal || ctx, view = { trip: from.trip, plan: from.plan, backups: ctx.backups, proposal: null }, titles = ctx.proposal ? [ctx.proposal.title] : [];
  view.propose = (t, title, p = E.repairPlan(t, view.plan)) => {
    const d = E.diff(view.trip, view.plan, t, p);
    titles.push(title); ctx.propose(t, titles.join('. '), p);
    Object.assign(view, { proposal: ctx.proposal, trip: t, plan: p });
    return d;
  };
  return view;
}
function trouble(a) { try { runTool(desk(), 'report_problem', a); } catch (e) { say(e.message); } render(); $('#proposal').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }

function render() {
  const live = ctx.proposal || ctx, t = live.trip, plan = live.plan, diff = ctx.proposal?.diff;
  $('#local').textContent = t.local; $('#city').textContent = t.city;
  $('#facts').textContent = `${day(t, 0, { day: 'numeric', month: 'short' })} to ${day(t, t.days - 1, { day: 'numeric', month: 'short' })}, ${t.people} ${t.people === 1 ? 'person' : 'people'}`;
  $('#problems').innerHTML = E.conflicts(ctx.trip).map(c => `<p>${esc(c.text)} <button class="link" data-unpin="${esc(c.id)}">Remove this booking</button></p>`).join('');
  renderProposal();
  const hit = new Set(diff ? [...diff.removed.map(x => x.from.d), ...diff.added.map(x => x.to.d), ...diff.moved.flatMap(x => [x.from.d, x.to.d]), ...diff.retimed.map(x => x.to.d)] : []);
  $('#tabs').innerHTML = plan.days.map((_, d) => `<button class="tab${hit.has(d) ? ' hit' : ''}" data-day="${d}" aria-pressed="${d === shown}"><b>Day ${d + 1}</b><span>${day(t, d, { weekday: 'short', day: 'numeric', month: 'short' })}</span></button>`).join('');
  shown = Math.min(shown, t.days - 1);
  $('#day').innerHTML = `<div class="sheet"><div class="sheet-top"><ol class="stops">${timeline(t, plan, shown, diff)}</ol>${map(t, plan, shown)}</div></div>`;
  renderSide(t, plan);
}

function timeline(t, plan, d, diff) {
  const w = plan.timed[d], from = d === 0 ? t.gate : E.stayOf(t), done = new Set((t.done[d] || []).map(s => s.id)), rows = [];
  const added = new Set(diff ? [...diff.added, ...diff.moved].map(x => x.id) : []), when = Object.fromEntries((diff?.retimed || []).map(x => [x.id, x.from.begin]));
  const row = (at, cls, body) => rows.push({ at, html: `<li class="stop ${cls}"><span class="t">${E.clock(at)}</span><span class="track"></span><div class="body">${body}</div></li>` });
  const start = d === 0 ? t.arrive : Math.min(t.dayStart, w.stops[0] ? w.stops[0].arrive - w.stops[0].travel.min : t.dayStart);
  row(start, 'end', `<h3>${d === 0 ? 'Arrive at ' : 'Leave '}${esc(from.name)}</h3>`);
  w.stops.forEach((s, i) => {
    const p = E.placeOf(t, s.id), b = ctx.backups[s.id], pin = t.pins[s.id], free = s.begin - s.arrive;
    if (free >= 30) row(s.arrive, 'rest', `${free} minutes free`);
    const tag = added.has(s.id) ? 'New' : when[s.id] != null ? `was ${E.clock(when[s.id])}` : done.has(s.id) ? 'Done' : pin ? 'Booked' : '';
    row(s.begin, added.has(s.id) ? 'new' : done.has(s.id) ? 'done' : '', `<h3>${esc(p.name)}${tag && `<span class="tag">${tag}</span>`}</h3>
      <p>${s.travel.mode}, ${s.travel.min} min. ${p.fee ? rs(p.fee) + ' each' : 'Free entry'}. Until ${E.clock(s.end)}.${p.note && (!p.best || s.begin >= p.best[0] && s.begin <= p.best[1]) ? ' ' + esc(p.note) + '.' : ''}${p.sure ? '' : ' Check hours first.'}</p>
      ${ctx.proposal || done.has(s.id) ? '' : `<p>If it's shut: <b>${b ? esc(E.placeOf(t, b).name) : 'keep the time free'}</b></p><div class="acts"><button class="link" data-shut="${esc(s.id)}">It's shut</button>${pin ? `<button class="link" data-unpin="${esc(s.id)}">Remove booking</button>` : `<button class="link" data-pin="${esc(s.id)}">I have a ticket</button>`}</div>`}`);
  });
  if (w.lunch) row(w.lunch.begin, 'rest', `Lunch near ${esc(w.lunch.after ? E.placeOf(t, w.stops[w.lunch.after - 1].id).name : from.name)}`);
  for (const x of diff?.removed.filter(x => x.from.d === d) || []) row(x.from.begin, 'gone', `<h3>${esc(E.placeOf(ctx.trip, x.id).name)}<span class="tag">Removed</span></h3>`);
  rows.sort((a, b) => a.at - b.at);
  const last = d === t.days - 1;
  if (last) { row(w.backAt, 'rest', `Reach ${esc(t.gate.name)}`); row(t.depart, 'end', '<h3>Departure</h3>'); } else row(w.backAt, 'end', `<h3>Back at ${esc(w.home)}</h3><p>Evening free for dinner.</p>`);
  return rows.map(r => r.html).join('');
}

function map(t, plan, d) {
  const w = plan.timed[d], a = d === 0 ? t.gate : E.stayOf(t), z = d === t.days - 1 ? t.gate : E.stayOf(t);
  const pts = [{ ...a, end: 1 }, ...w.stops.map((s, i) => ({ ...E.placeOf(t, s.id), i: i + 1 })), { ...z, end: 1 }];
  const W = 300, pad = 34, k = Math.cos(a.lat * Math.PI / 180), xs = pts.map(p => p.lon * k), ys = pts.map(p => -p.lat);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), sx = Math.max(...xs) - x0, sy = Math.max(...ys) - y0, H = Math.max(200, Math.min(380, sy / (sx || 1e-3) * (W - 2 * pad) + 2 * pad)), f = Math.min((W - 2 * pad) / (sx || 1e-3), (H - 2 * pad) / (sy || 1e-3));
  const q = pts.map((p, i) => ({ ...p, x: W / 2 + (xs[i] - x0 - sx / 2) * f, y: H / 2 + (ys[i] - y0 - sy / 2) * f }));
  // Nudge overlapping markers apart so each number can be read.
  for (let n = 0; n < 60; n++) for (const p of q) for (const o of q) if (p !== o && !(p.end && o.end)) { const dx = p.x - o.x || .1, dy = p.y - o.y || .1, r = Math.hypot(dx, dy); if (r < 28) { const m = (28 - r) / 4; p.x += dx / r * m; p.y += dy / r * m; o.x -= dx / r * m; o.y -= dy / r * m; } }
  for (const p of q) { p.x = Math.max(16, Math.min(W - 16, p.x)); p.y = Math.max(16, Math.min(H - 16, p.y)); }
  const boxes = q.map(p => [p.x - 13, p.y - 13, p.x + 13, p.y + 13]), labels = [];
  for (const p of q.slice(0, -1)) {
    const s = p.name.length > 22 ? p.name.slice(0, 21) + '…' : p.name, wd = s.length * 6.9;
    const spot = [[p.x + 16, p.y + 5], [p.x - 16 - wd, p.y + 5], [p.x - wd / 2, p.y - 19], [p.x - wd / 2, p.y + 28]].find(([x, y]) => { const b = [x, y - 12, x + wd, y + 4]; return x > 2 && x + wd < W - 2 && y > 14 && y < H - 4 && !boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]); });
    if (spot) { boxes.push([spot[0], spot[1] - 12, spot[0] + wd, spot[1] + 4]); labels.push(`<text x="${spot[0].toFixed()}" y="${spot[1].toFixed()}">${esc(s)}</text>`); }
  }
  return `<svg class="map" viewBox="0 0 ${W} ${H}" role="img" aria-label="Route for day ${d + 1}, about ${Math.round(w.km)} kilometres"><polyline points="${q.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ')}" fill="none" stroke="#1b4f9c" stroke-width="4" stroke-linejoin="round"/>${q.map(p => p.end ? `<rect x="${p.x - 8}" y="${p.y - 8}" width="16" height="16" rx="3" fill="#ffd21f" stroke="#15181d" stroke-width="3"/>` : `<circle cx="${p.x}" cy="${p.y}" r="12" fill="#15181d"/><text class="n" x="${p.x}" y="${p.y + 5}">${p.i}</text>`).join('')}${labels.join('')}</svg>`;
}

function renderProposal() {
  const p = ctx.proposal, box = $('#proposal');
  if (!p) return void (box.innerHTML = '');
  const x = p.diff, n = (t, i) => esc(E.placeOf(t, i).name), at = y => `day ${y.d + 1}, ${E.clock(y.begin)}`;
  const li = [
    ...(p.trip.stay !== ctx.trip.stay ? [`<li class="a"><b>New stay</b> ${esc(E.stayOf(p.trip).name)}</li>`] : []),
    ...x.removed.map(r => `<li class="r"><b>Out</b> ${n(ctx.trip, r.id)}</li>`), ...x.added.map(r => `<li class="a"><b>In</b> ${n(p.trip, r.id)}, ${at(r.to)}</li>`),
    ...x.moved.map(r => `<li><b>Moved</b> ${n(p.trip, r.id)}, now ${at(r.to)}</li>`), ...x.retimed.map(r => `<li><b>New time</b> ${n(p.trip, r.id)}, ${E.clock(r.from.begin)} to ${E.clock(r.to.begin)}</li>`),
  ];
  const over = p.plan.cost.total - p.trip.budget, night = E.stayOf(p.trip).night;
  const cheaper = (over > 0 || p.plan.cut?.length) && p.trip.stays.map((s, i) => ({ ...s, i })).filter(s => s.night < night).sort((a, b) => b.night - a.night)[0];
  box.innerHTML = `<div class="prop"><h2>${esc(p.title)}</h2><p>${x.same} of ${ctx.plan.days.flat().length} stops stay exactly as they were. ${x.cost ? `The trip costs ${rs(Math.abs(x.cost))} ${x.cost > 0 ? 'more' : 'less'}.` : 'The cost stays the same.'}${over > 0 ? ` <span class="over">It is ${rs(over)} over budget.</span>` : ''}</p>
    <ul>${li.join('') || '<li>Your plan still works as it is.</li>'}</ul><div class="row"><button class="btn dark" id="yes">Use this plan</button><button class="btn" id="no">Keep the old one</button></div>
    ${cheaper ? `<p style="margin-top:12px">Or save ${rs((night - cheaper.night) * (p.trip.days - 1) * Math.ceil(p.trip.people / 2))} on the room and keep more stops. <button class="link" id="room">${esc(cheaper.name)}</button></p>` : ''}
    ${p.plan.trace ? `<details class="small"><summary>How it decided</summary>${p.plan.trace.map(s => `<p>${esc(s)}</p>`).join('')}</details>` : ''}</div>`;
  $('#yes').onclick = () => setTrip(p.trip, p.plan);
  if (cheaper) $('#room').onclick = () => { ctx.propose({ ...p.trip, stay: cheaper.i }, 'A cheaper room, same budget'); render(); };
  $('#no').onclick = () => { ctx.proposal = null; render(); };
}

function renderSide(t, plan) {
  const c = plan.cost, over = c.total - t.budget;
  $('#money').innerHTML = `<p class="total">${rs(c.total)}</p><p class="${over > 0 ? 'over' : 'small'}">${over > 0 ? rs(over) + ' over' : rs(-over) + ' left from'} your ${rs(t.budget)} budget</p><div class="bar ${over > 0 ? 'bad' : ''}"><i style="width:${Math.min(100, c.total / t.budget * 100)}%"></i></div>
    <table>${[['Getting there and back', c.fare], ['Stay', c.stay], ['Food', c.food], ['Tickets', c.tickets], ['Autos and cabs', c.local]].map(([a, b]) => `<tr><td>${a}</td><td>${rs(b)}</td></tr>`).join('')}</table>
    <h3 style="margin:16px 0 4px;font-size:20px">Spent per day</h3><table>${c.perDay.map((x, d) => `<tr><td>Day ${d + 1}</td><td>${rs(x.total)}</td></tr>`).join('')}</table><p class="small" style="margin-top:8px">Stay, food and cab costs are estimates.</p>`;
  $('#bookings').innerHTML = `<p><b>Arrive</b>${esc(t.gate.name)}, ${day(t, 0, { day: 'numeric', month: 'short' })}, ${E.clock(t.arrive)}</p><p><b>Stay, ${t.days - 1} ${t.days === 2 ? 'night' : 'nights'}</b>${esc(E.stayOf(t).name)}</p>${Object.entries(t.pins).map(([id, p]) => `<p><b>${esc(E.placeOf(t, id).name)}</b>Day ${p.day + 1}, ${E.clock(p.at)}</p>`).join('')}<p><b>Leave</b>${esc(t.gate.name)}, ${day(t, t.days - 1, { day: 'numeric', month: 'short' })}, ${E.clock(t.depart)}</p>`;
  const now = t.now;
  $('#now-day').innerHTML = `<option value="">before the trip</option>` + plan.days.map((_, d) => `<option value="${d}"${now?.day === d ? ' selected' : ''}>day ${d + 1}</option>`).join('');
  $('.at').hidden = !now; if (now) $('#now-time').value = toTime(now.min);
  $('#fixes').innerHTML = `<button data-fix="place">A place is shut</button><button data-fix="train">${now ? "I'm running late" : 'My train is late'}</button><button data-fix="rain">It's going to rain</button><button data-fix="hotel">My hotel cancelled</button>`;
  $('#weather').textContent = weather;
  const s = plan.timed[Math.min(1, t.days - 1)].stops, other = t.places.find(p => !plan.days.flat().includes(p.id));
  $('#hints').innerHTML = history.length ? '' : ['What should I do tomorrow morning?', other && `Can I fit ${other.name} into today?`, 'What is close to my hotel?', s[0] && `What if ${E.placeOf(t, s.at(-1).id).name} is cancelled?`].filter(Boolean).map(h => `<button class="link" data-ask="${esc(h)}">${esc(h)}</button>`).join('');
}

function say(text, note = '') { $('#log').insertAdjacentHTML('beforeend', `<div class="msg it">${esc(text)}${note && `<small>${esc(note)}</small>`}</div>`); $('#log').scrollTop = 1e6; }
const STEP = { read_trip: 'Reading your plan', check_fit: 'Testing if it fits', places_near: 'Measuring distances', what_if_cancelled: 'Trying the trip without it', report_problem: 'Repairing the plan', change_trip: 'Replanning', add_booking: 'Checking the booking' };

async function question(text) {
  $('#log').insertAdjacentHTML('beforeend', `<div class="msg me">${esc(text)}</div><div class="msg it" id="wait">Thinking</div>`); $('#log').scrollTop = 1e6;
  $('#hints').innerHTML = ''; $('#ask button').disabled = true;
  const steps = [], view = desk();
  const r = await ask(view, history, text, n => { steps.push(STEP[n] || n); const w = $('#wait'); if (w) w.textContent = steps.at(-1); });
  $('#wait')?.remove(); $('#ask button').disabled = false;
  history.push({ role: 'user', content: text }, { role: 'assistant', content: r.text });
  say(r.text, [...new Set(steps)].join(', then ').toLowerCase().replace(/^./, c => c.toUpperCase()) + (r.by === 'ai' ? '' : `${steps.length ? '. ' : ''}Answered by the built-in helper, because the AI model isn't available.`));
  render();
}

function pick(title, body, done) {
  const f = $('#pick-form');
  f.innerHTML = `<h2 id="pick-h">${title}</h2>${body}<div class="row"><button class="btn dark" value="ok">Continue</button><button class="btn" value="" formnovalidate>Cancel</button></div>`;
  $('#pick').onclose = () => { if ($('#pick').returnValue === 'ok') done(Object.fromEntries(new FormData(f))); };
  $('#pick').returnValue = ''; $('#pick').showModal();
}
const daySelect = t => `<label>Which day?<select name="day">${Array.from({ length: t.days }, (_, d) => `<option value="${d + 1}"${d === (t.now?.day ?? shown) ? ' selected' : ''}>Day ${d + 1}</option>`).join('')}</select></label>`;

document.addEventListener('click', e => {
  const b = e.target.closest('button'), t = ctx.trip; if (!b) return;
  const x = b.dataset, nm = id => E.placeOf(t, id).name;
  if (x.day) { shown = +x.day; render(); $(`[data-day="${shown}"]`).focus(); }
  if (x.shut) trouble({ kind: 'place_closed', place: nm(x.shut) });
  if (x.ask) question(x.ask);
  if (x.unpin) { const pins = { ...t.pins }; delete pins[x.unpin]; const t2 = { ...t, pins }; setTrip(t2, E.repairPlan(t2, ctx.plan)); }
  if (x.pin) pick(esc(nm(x.pin)) + ' ticket', daySelect(t) + `<label>What time?<input name="time" type="time" required value="${toTime(ctx.plan.timed.flatMap(d => d.stops).find(s => s.id === x.pin).begin)}"></label>`, v => {
    try { const r = runTool(desk(), 'add_booking', { place: nm(x.pin), day: +v.day, time: v.time }); if (r.problems) say(r.problems.join(' ')), $('#log').scrollIntoView({ block: 'center' }); } catch (err) { say(err.message); } render();
  });
  if (x.fix === 'place') { const left = ctx.plan.days.flat().filter(id => !t.done.flat().some(s => s.id === id)); pick('Which place is shut?', `<label>Place<select name="place">${left.map(id => `<option>${esc(nm(id))}</option>`).join('')}</select></label>`, v => trouble({ kind: 'place_closed', place: v.place })); }
  if (x.fix === 'train') pick(t.now ? 'How late are you?' : 'How late is your train?', `<label>Delay<select name="m">${[30, 60, 120, 180, 240, 360].map(m => `<option value="${m}"${m === 180 && !t.now ? ' selected' : ''}>${m < 60 ? m + ' minutes' : m / 60 + (m === 60 ? ' hour' : ' hours')}</option>`).join('')}</select></label>`, v => trouble({ kind: t.now ? 'running_late' : 'late_arrival', minutes: +v.m }));
  if (x.fix === 'rain') pick('When will it rain?', daySelect(t) + '<label>From<input name="from" type="time" value="12:00" required></label><label>To<input name="to" type="time" value="17:00" required></label>', v => trouble({ kind: 'rain', day: +v.day, from: v.from, to: v.to }));
  if (x.fix === 'hotel') trouble({ kind: 'hotel_cancelled' });
});
$('#ask').onsubmit = e => { e.preventDefault(); const q = $('#q').value.trim(); if (q && !$('#ask button').disabled) { $('#q').value = ''; question(q); } };
$('#key').value = key.get(); $('#key').onchange = e => key.set(e.target.value.trim());
const moveClock = () => {
  const d = $('#now-day').value, now = d === '' ? null : { day: +d, min: toMin($('#now-time').value || '11:00') };
  ctx.proposal = null; if (now) shown = now.day;
  setTrip(E.setNow(ctx.trip, ctx.plan, now), ctx.plan);
};
$('#now-day').onchange = moveClock; $('#now-time').onchange = moveClock;

// Planning form
const form = $('#trip-form');
$('#likes').innerHTML = INTERESTS.map(i => `<label><input type="checkbox" name="likes" value="${i}">${i}</label>`).join('');
const cityKey = s => Object.keys(CITIES).find(k => k === s.trim().toLowerCase());
function stays() { const c = CITIES[cityKey(form.city.value)]; form.stay.innerHTML = (c?.stays || [{ name: 'Budget room', night: 2000 }, { name: 'Mid-range hotel', night: 5000 }, { name: 'Comfortable hotel', night: 11000 }]).map((s, i) => `<option value="${i}">${s.name}, about ${rs(s.night)} a night</option>`).join(''); form.stay.value = ctx.trip.stay; }
form.city.onchange = stays;
$('#edit').onclick = () => {
  const t = ctx.trip;
  for (const k of ['city', 'start', 'days', 'people', 'budget', 'fare', 'pace']) form[k].value = t[k];
  form.arrive.value = toTime(t.arrive); form.depart.value = toTime(t.depart); stays();
  form.querySelectorAll('[name=likes]').forEach(i => { i.checked = t.interests.includes(i.value); });
  $('#form-note').textContent = ''; $('#setup').showModal();
};
$('#cancel').onclick = () => $('#setup').close();
form.onsubmit = async e => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(form)), k = cityKey(v.city), go = $('#go');
  if (+v.days === 1 && toMin(v.depart) - toMin(v.arrive) < 240) return void ($('#form-note').textContent = 'A one-day trip needs at least 4 hours between arriving and leaving.');
  go.disabled = true; go.textContent = k ? 'Planning' : 'Looking up places'; $('#form-note').textContent = '';
  try {
    const t = E.newTrip(k ? CITIES[k] : await liveCity(v.city), { start: v.start, days: +v.days, people: +v.people, budget: +v.budget, fare: +v.fare, pace: v.pace, stay: +v.stay, arrive: toMin(v.arrive), depart: toMin(v.depart), interests: [...form.querySelectorAll('[name=likes]:checked')].map(i => i.value) });
    shown = 0; history = []; $('#log').innerHTML = ''; setTrip(t, E.buildPlan(t)); $('#setup').close(); watchWeather();
  } catch (err) { $('#form-note').textContent = err.message + ' Jaipur and Mumbai always work.'; }
  go.disabled = false; go.textContent = 'Make the plan';
};

// Weather watch: checks the forecast now and every 30 minutes, and proposes a repair when rain hits an outdoor stop.
async function watchWeather() {
  try {
    const t = ctx.trip, wet = await rainForecast(t);
    if (ctx.trip.city !== t.city || ctx.trip.start !== t.start) return;
    if (!wet) weather = 'Rain forecasts open 15 days before your last day.';
    else if (!Object.keys(wet).length) weather = 'Forecast checked: no rain expected on your trip.';
    else {
      weather = 'Rain expected: ' + Object.entries(wet).map(([d, r]) => `day ${+d + 1}, ${E.clock(r[0])} to ${E.clock(r[1])}`).join('; ') + '.';
      if (!ctx.proposal && Object.entries(wet).some(([d, r]) => String(ctx.trip.rain[d]) !== String(r))) ctx.propose({ ...ctx.trip, rain: { ...ctx.trip.rain, ...wet } }, 'Rain is in the forecast');
    }
  } catch { weather = 'The weather service didn\'t answer, so tell me if it rains.'; }
  render();
}
setInterval(watchWeather, 18e5);

const friday = () => { const d = new Date(Date.now() + 4 * 864e5); d.setUTCDate(d.getUTCDate() + (5 - d.getUTCDay() + 7) % 7); return d.toISOString().slice(0, 10); };
try { const s = JSON.parse(localStorage.getItem(STORE)); setTrip(s.trip, { days: s.days, timed: s.days.map((x, d) => E.walkDay(s.trip, d, x)), cost: E.costs(s.trip, s.days) }); } catch { const t = E.newTrip(CITIES.jaipur, { start: friday() }); setTrip(t, E.buildPlan(t)); }
watchWeather();
