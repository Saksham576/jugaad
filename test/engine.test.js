import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES, INTERESTS } from '../src/data.js';
import * as E from '../src/engine.js';

const trip = (c = 'jaipur', o) => E.newTrip(CITIES[c], o);
const clean = (t, p) => assert.deepEqual(E.audit(t, p), []);

test('a first plan is valid, in budget and respects closed days', () => {
  const t = trip(), p = E.buildPlan(t);
  clean(t, p);
  assert.ok(p.days.every(d => d.length >= 2), JSON.stringify(p.days));
  assert.ok(p.cost.total <= t.budget);
});

test('closing a stop replaces it and leaves the other days alone', () => {
  const t = trip(), p = E.buildPlan(t), id = p.days[1][0];
  const t2 = { ...t, shut: { [id]: 'all' } }, q = E.repairPlan(t2, p);
  clean(t2, q);
  assert.ok(!q.days.flat().includes(id));
  assert.deepEqual(q.days[0], p.days[0]);
  assert.deepEqual(q.days[2], p.days[2]);
  const same = E.diff(t, p, t2, q).same;
  assert.ok(same >= p.days.flat().length - 2, `only ${same} stops kept their time`);
});

test('a late train moves day 1 and never plans a stop before arrival', () => {
  const t = trip(), p = E.buildPlan(t), t2 = { ...t, arrive: t.arrive + 240 }, q = E.repairPlan(t2, p);
  clean(t2, q);
  assert.ok(q.timed[0].stops.every(s => s.begin >= t2.arrive + 30));
});

test('rain keeps only indoor stops in the wet hours', () => {
  const t = trip('mumbai'), p = E.buildPlan(t), t2 = { ...t, rain: { 1: [660, 1080] } }, q = E.repairPlan(t2, p);
  clean(t2, q);
});

test('finished stops stay exactly as they happened', () => {
  const t = trip(), p = E.buildPlan(t), first = p.timed[1].stops[0];
  let t2 = E.setNow(t, p, { day: 1, min: first.begin + 200 });
  const q = E.repairPlan(t2, p);
  clean(t2, q);
  assert.deepEqual(q.timed[1].stops[0], first);
  assert.deepEqual(q.days[0], p.days[0]);
});

test('a booking is kept at its time, and clashing bookings are reported', () => {
  const t = trip('jaipur', { pins: { albert: { day: 1, at: 840 } } }), p = E.buildPlan(t);
  clean(t, p);
  assert.equal(p.timed[1].stops.find(s => s.id === 'albert').begin, 840);
  assert.equal(E.conflicts(t).length, 0);
  assert.equal(E.conflicts({ ...t, pins: { ...t.pins, palace: { day: 1, at: 860 } } }).length, 1);
  assert.equal(E.conflicts({ ...t, pins: { anokhi: { day: 3, at: 700 } }, days: 4 }).length, 1, 'day 4 is a Monday');
});

test('a smaller budget removes paid stops, not bookings', () => {
  const t = trip('jaipur', { pins: { palace: { day: 1, at: 660 } } }), p = E.buildPlan(t);
  const t2 = { ...t, budget: p.cost.total - 600 }, q = E.repairPlan(t2, p);
  clean(t2, q);
  assert.ok(q.cost.total <= t2.budget);
  assert.ok(q.days[1].includes('palace'));
});

test('canFit answers match a real plan', () => {
  const t = trip(), p = E.buildPlan(t);
  for (const pl of t.places) for (let d = 0; d < t.days; d++) {
    const r = E.canFit(t, p, pl.id, d);
    if (r.ok && r.ids) clean(t, E.withDay(t, p, d, r.ids));
  }
});

test('400 random trips with random trouble: every repair passes the audit', () => {
  let s = 7; const R = n => (s = s * 48271 % 2147483647) % n;
  let kept = 0, total = 0;
  for (let n = 0; n < 400; n++) {
    const t = trip(R(2) ? 'jaipur' : 'mumbai', {
      start: new Date(Date.UTC(2027, 0, 2 + R(300))).toISOString().slice(0, 10), days: 1 + R(5), people: 1 + R(5), budget: 6000 + R(60000),
      interests: INTERESTS.filter(() => R(3) === 0), pace: ['relaxed', 'normal', 'packed'][R(3)], arrive: 360 + R(500), depart: 840 + R(500), stay: R(3),
    });
    const p = E.buildPlan(t); clean(t, p);
    let t2 = t, d = R(t.days);
    if (R(2)) t2 = E.setNow(t2, p, { day: d, min: 600 + R(500) });
    const live = p.days.flat().filter(id => !t2.done.flat().some(x => x.id === id));
    const k = R(6);
    if (k === 0 && live.length) t2 = { ...t2, shut: { [live[R(live.length)]]: 'all' } };
    if (k === 1 && !t2.now) t2 = { ...t2, arrive: t2.arrive + R(400) };
    if (k === 2) t2 = { ...t2, rain: { [d]: [600 + R(200), 900 + R(300)] } };
    if (k === 3) t2 = { ...t2, budget: Math.round(t2.budget * .7) };
    if (k === 4 && !t2.now) t2 = { ...t2, days: 1 + R(5) };
    if (k === 5) t2 = { ...t2, stay: R(3) };
    const q = E.repairPlan(t2, p); clean(t2, q);
    const live2 = p.days.slice(0, t2.days).flat();
    total += live2.length; kept += live2.filter(id => q.days.flat().includes(id)).length;
  }
  assert.ok(kept / total > .8, `kept ${kept} of ${total}`);
  console.log(`kept ${kept} of ${total} stops`);
});
