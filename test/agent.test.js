import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../src/data.js';
import * as E from '../src/engine.js';
import { helper, ask, strayNumbers } from '../src/agent.js';
import { readHours, wetHours, toPlaces } from '../src/live.js';
import { findPlace, runTool } from '../src/tools.js';

globalThis.localStorage = { getItem: () => 'test', setItem() {}, removeItem() {} };
const make = o => {
  const trip = E.newTrip(CITIES.jaipur, o), plan = E.buildPlan(trip);
  return { trip, plan, backups: E.backups(trip, plan), proposal: null, propose(t, title, p = E.repairPlan(t, this.plan)) { this.proposal = { trip: t, plan: p, title }; assert.deepEqual(E.audit(t, p), []); return E.diff(this.trip, this.plan, t, p); } };
};

test('the four questions from the brief get real answers', () => {
  const c = make();
  assert.match(helper(c, 'What should I do tomorrow morning?').text, /^Day 2: .* AM/);
  assert.match(helper(c, "Can I fit Birla Mandir into today's schedule?").text, /^(Yes|No|Birla)/);
  assert.match(helper(c, 'Which activities are close to my hotel?').text, /Closest to Mid-range stay/);
  c.proposal = null;
  const before = c.plan, r = helper(c, 'What happens to my itinerary if my Amber Fort booking is cancelled?');
  assert.match(r.text, /Amber Fort/); assert.equal(c.plan, before); assert.equal(c.proposal, null, 'a question must not propose a change');
});

test('reported trouble becomes a proposal, and the trip itself is untouched', () => {
  for (const [say, title] of [['Amber Fort is closed', /Amber Fort/], ['my train is 3 hours late', /3 hours/], ['it will rain on day 2', /Rain on day 2/], ['my hotel got cancelled', /hotel/], ["I'm running 45 minutes late", /45 minutes/], ['make my budget ₹15,000', /settings/], ['make it 4 days', /settings/], ['I am tired', /settings/], ['I have a ticket for City Palace on day 2 at 11 am', /City Palace booked/]]) {
    const c = make(), trip = c.trip; helper(c, say);
    assert.match(c.proposal?.title ?? 'none', title, say); assert.equal(c.trip, trip);
  }
});

test('running late keeps the stop you are at and moves the ones you have not reached', () => {
  const c = make(); c.trip = E.setNow(c.trip, c.plan, { day: 1, min: 840 });
  const coming = c.plan.timed[1].stops.filter(s => s.begin >= 840).map(s => s.id);
  runTool(c, 'report_problem', { kind: 'running_late', minutes: 120 });
  const q = c.proposal.plan.timed[1].stops;
  assert.ok(coming.length); for (const id of coming) { const s = q.find(s => s.id === id); assert.ok(!s || s.begin >= 960, id); }
});

test('moving a stop to a booked day does not push out its old neighbours', () => {
  const c = make(), r = runTool(c, 'add_booking', { place: 'City Palace', day: 2, time: '11:00' });
  assert.deepEqual(r.moved.filter(x => /day 1|day 3/.test(x)), []); assert.deepEqual(r.removed.filter(x => x === 'Hawa Mahal'), []);
});

test('place names are matched loosely but not wildly', () => {
  const t = make().trip;
  assert.equal(findPlace(t, 'amer? no, amber').id, 'amber');
  assert.equal(findPlace(t, 'the anokhi museum').id, 'anokhi');
  assert.equal(findPlace(t, 'Eiffel Tower'), null);
});

test('the AI loop runs tools, and falls back when the service fails', async () => {
  const c = make(), steps = [];
  const replies = [{ tool_calls: [{ id: '1', function: { name: 'report_problem', arguments: '{"kind":"place_closed","place":"Amber Fort"}' } }] }, { content: 'I found a replacement.' }];
  let sent; globalThis.fetch = async (u, o) => { sent = JSON.parse(o.body); return { ok: true, json: async () => ({ choices: [{ message: replies.shift() }] }) }; };
  const r = await ask(c, [], 'Amber is shut', n => steps.push(n));
  assert.equal(r.by, 'ai'); assert.deepEqual(steps, ['report_problem']); assert.ok(c.proposal);
  assert.match(sent.messages.at(-1).content, /"removed":\["Amber Fort"\]/);
  globalThis.fetch = async () => { throw new Error('offline'); };
  const f = await ask(make(), [], 'Amber Fort is closed', () => {});
  assert.equal(f.by, 'helper'); assert.match(f.text, /Amber Fort would go/);
});

test('bad tool input from a model is refused, not guessed', () => {
  const c = make();
  for (const [n, a] of [['check_fit', { place: 'Taj Mahal', day: 1 }], ['check_fit', { place: 'Amber Fort', day: 9 }], ['add_booking', { place: 'Amber Fort', day: 1, time: 'noon' }], ['delete_all', {}]]) assert.throws(() => runTool(c, n, a));
});

test('live data readers', () => {
  assert.deepEqual(readHours('Tu-Su 09:00-17:30'), { open: 540, close: 1050, closed: [1] });
  assert.deepEqual(readHours('Mo-Su 10:00-18:00; We off'), { open: 600, close: 1080, closed: [3] });
  assert.equal(readHours('sunrise-sunset'), null);
  const hours = Array(48).fill(0); hours[24 + 13] = hours[24 + 15] = 80;
  assert.deepEqual(wetHours(hours), { 1: [780, 960] });
  assert.equal(toPlaces([{ type: 'node', id: 1, lat: 1, lon: 2, tags: { name: 'A', tourism: 'museum' } }, { type: 'way', id: 2, center: { lat: 1, lon: 2 }, tags: { name: 'a', tourism: 'museum' } }]).length, 1);
});

test('numbers no tool gave are caught, and a second try is asked for', async () => {
  assert.deepEqual(strayNumbers('Agra is 240 km away. Amber costs ₹1,200 at 9:30.', ['{"cost":1200,"at":"9:30 AM"}']), ['240']);
  const replies = ['Agra is 240 km away.', "I don't have that."];
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: replies.shift() } }] }) });
  const r = await ask(make(), [], 'How far is the Taj Mahal?', () => {});
  assert.equal(r.text, "I don't have that."); assert.equal(r.by, 'ai');
});
