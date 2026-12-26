import test from 'node:test';
import assert from 'node:assert/strict';
import { weekPlan, buffersFrom, PLAN_WEEKS, PHASES, HALF } from '../plan.js';
import { Session, segSeconds } from '../engine.js';

const all = Array.from({ length: PLAN_WEEKS }, (_, i) => weekPlan(i + 1));
const minutes = s => s.segments.reduce((a, x) => a + segSeconds(x), 0) / 60;
const longKm = w => w.sessions[2].meters / 1000;

test('66 Wochen mit je drei Einheiten, Phasen lückenlos', () => {
  assert.ok(all.every(w => w.sessions.length === 3 && w.sessions.every(s => s && s.info && !/NaN|undefined/.test(s.info + s.short))));
  assert.equal(PHASES[0].from, 1); assert.equal(PHASES.at(-1).to, 66);
  PHASES.slice(1).forEach((p, i) => assert.equal(p.from, PHASES[i].to + 1));
});
test('Zeitgrenze: bis Woche 20 höchstens 45 min, danach nur der lange Lauf länger', () => {
  for (const w of all) for (const [i, s] of w.sessions.entries()) if (w.week <= 20 || i < 2) assert.ok(minutes(s) <= 45.01, `Woche ${w.week}: ${minutes(s)}`);
});
test('angegebene Minuten stimmen', () => {
  for (const w of all) for (const s of w.sessions) { const m = s.info.match(/^(\d+) Minuten/); if (m) assert.ok(Math.abs(minutes(s) - m[1]) < 0.01, `Woche ${w.week}`); }
});
test('langer Lauf wächst höchstens 1 km über das bisherige Maximum, Höhepunkt 19 km', () => {
  let max = 3.5;
  for (const w of all.slice(20, 65)) { assert.ok(longKm(w) <= max + 1, `Woche ${w.week}`); max = Math.max(max, longKm(w)); }
  assert.equal(max, 19); assert.equal(longKm(all[61]), 19);
  assert.equal(longKm(all[38]), 10); assert.equal(longKm(all[50]), 15);
  assert.ok(longKm(all[62]) > longKm(all[63]) && longKm(all[63]) > longKm(all[64]));
});
test('jede vierte Woche ist kürzer als die davor', () => {
  const total = w => w.sessions.reduce((a, s) => a + minutes(s), 0);
  for (let n = 4; n <= 64; n += 4) { assert.ok(all[n - 1].easy); assert.ok(total(all[n - 1]) < total(all[n - 2]), `Woche ${n}`); }
});
test('Pufferwochen gleichen der Vorwoche', () => {
  const b = all.filter(w => w.buffer); assert.equal(b.length, 5);
  for (const w of b) assert.deepEqual(w.sessions, all[w.week - 2].sessions);
  assert.equal(buffersFrom(1), 5); assert.equal(buffersFrom(48), 2); assert.equal(buffersFrom(60), 0);
});
test('Wettkampf ist die letzte Einheit', () => { const r = all[65].sessions[2]; assert.ok(r.race); assert.equal(r.meters, HALF); });
test('Anpassung ändert nur Laufabschnitte', () => {
  assert.deepEqual(weekPlan(3, 1), weekPlan(3)); const s = weekPlan(9, -0.5).sessions[0].segments;
  assert.equal(s[1].from, 6); assert.equal(s[2].from, 5);
});
test('jede Einheit läuft auf dem Band bis zum Ende', () => {
  for (const w of all) for (const x of w.sessions) {
    const s = new Session(x.segments, 9); s.start(); let v = 1, n = 0;
    while (s.status !== 'done' && n++ < 20000) { const o = s.tick(1, v); if (o.send !== null) { assert.ok(o.send - v <= 0.51 && o.send <= 9); v = o.send; } }
    assert.equal(s.status, 'done', `Woche ${w.week}`);
  }
});
