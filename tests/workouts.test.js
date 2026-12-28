import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { newWorkout, newSegment, newInterval, expand, check, topSpeed, mondayOf, weekSums, addWeight, validWeight, addEntry, removeEntry } from '../workouts.js';
import { Session } from '../engine.js';

test('Vorlage ist gültig und 30 Minuten lang', () => {
  const w = newWorkout('a'); assert.equal(check(w), ''); assert.equal(new Session(expand(w), 6).totalSeconds(), 1800);
});
test('Intervalle werden ausgerollt', () => {
  const w = { ...newWorkout('a'), blocks: [newSegment(), { ...newInterval(), repeat: 3 }] }, s = expand(w);
  assert.equal(s.length, 7); assert.equal(s[1].name, 'Schnell 1 von 3'); assert.equal(s[6].name, 'Locker 3 von 3'); assert.equal(topSpeed(w), 5);
});
test('ungültige Eingaben werden erkannt', () => {
  const bad = patch => check({ ...newWorkout('a'), blocks: [{ ...newSegment(), ...patch }] });
  for (const p of [{ amount: NaN }, { amount: 0 }, { from: 0.5 }, { to: 15 }, { name: ' ' }, { type: 'x' }, { type: 'dist', amount: 20 }, { from: '4' }]) assert.notEqual(bad(p), '', JSON.stringify(p));
  assert.notEqual(check({ name: 'x', blocks: [] }), ''); assert.notEqual(check(null), '');
  assert.notEqual(check({ name: 'x', blocks: [{ ...newInterval(), repeat: 1 }] }), '');
  assert.notEqual(check({ name: 'x', blocks: [null] }), '');
  assert.notEqual(check({ name: 'x', blocks: [{ ...newInterval(), repeat: 30, a: { ...newInterval().a, amount: 10800 } }] }), '');
});
test('Einheit nach Strecke läuft bis zum Ende und hält das Höchsttempo ein', () => {
  const w = { name: 'x', blocks: [{ ...newSegment(), type: 'dist', amount: 500, from: 8, to: 8 }] };
  const s = new Session(expand(w), 6); s.start(); let v = 1, top = 0, o;
  for (let i = 0; i < 2000 && s.status !== 'done'; i++) { o = s.tick(1, v); if (o.send) v = o.send; top = Math.max(top, v); }
  assert.equal(s.status, 'done'); assert.equal(top, 6); assert.ok(Math.abs(s.meters - 500) < 0.01);
});
test('Wochen gehen von Montag bis Sonntag, auch über Neujahr', () => {
  assert.equal(mondayOf('2026-12-28'), '2026-12-28'); assert.equal(mondayOf('2027-01-03'), '2026-12-28'); assert.equal(mondayOf('2027-01-04'), '2027-01-04');
});
test('Wochensummen trennen Fuß und Rad', () => {
  const e = (date, kind, seconds, meters) => ({ date, kind, seconds, meters });
  const r = weekSums([e('2026-12-28', 'belt', 1800, 2000), e('2027-01-03', 'bike', 1800, 9000), e('2027-01-04', 'out', 600, 700), e('2026-12-29', 'out', 600, 500)]);
  assert.deepEqual(r.map(w => [w.from, w.to, w.count, w.seconds, w.foot, w.bike]), [['2027-01-04', '2027-01-10', 1, 600, 700, 0], ['2026-12-28', '2027-01-03', 3, 4200, 2500, 9000]]);
  assert.deepEqual(r[1].entries.map(x => x.index), [1, 3, 0]);
});
test('Gewicht: ein Wert je Tag, sortiert', () => {
  let l = addWeight([], '2027-01-10', 100.04); l = addWeight(l, '2027-01-03', 101); l = addWeight(l, '2027-01-10', 99.5);
  assert.deepEqual(l, [{ date: '2027-01-03', kg: 101 }, { date: '2027-01-10', kg: 99.5 }]);
  assert.ok(!validWeight(NaN) && !validWeight(10) && validWeight(80));
});
test('Offline-Liste enthält alle Module', () => {
  const root = new URL('../', import.meta.url), sw = fs.readFileSync(new URL('service-worker.js', root), 'utf8');
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.js') && f !== 'service-worker.js')) assert.ok(sw.includes(`'${f}'`), f);
});
test('Löschen nimmt nur mitgezählte Einheiten der laufenden Woche zurück', () => {
  const s = { cycle: 2, runs: 2, bikes: 1, log: [{ kind: 'out', cycle: 1 }, { kind: 'belt', cycle: 2 }, { kind: 'belt', cycle: null }, { kind: 'bike', cycle: 2 }, { kind: 'out' }] };
  const r = (i, l) => { const x = removeEntry(s, i, l); assert.equal(x.log.length, 4); return [x.runs, x.bikes]; };
  assert.deepEqual([r(0), r(1), r(2), r(3), r(4), r(4, true)], [[2, 1], [1, 1], [2, 1], [2, 0], [2, 1], [1, 1]]);
  assert.equal(s.log.length, 5); assert.equal(removeEntry({ ...s, runs: 0 }, 1).runs, 0);
});
test('Nachgetragene Einheiten stehen an ihrem Datum', () => {
  const l = addEntry([{ date: '2027-01-01', n: 1 }, { date: '2027-01-03', n: 2 }], { date: '2027-01-01', n: 3 });
  assert.deepEqual(l.map(e => e.n), [1, 3, 2]);
});
