import test from 'node:test';
import assert from 'node:assert/strict';
import { Session, countdown } from '../engine.js';
import { buildWalk, calendarWeek, weekDates, TEST_SESSION } from '../plan.js';

const seg = (amount, from, to = from, type = 'time') => ({ name: 'x', type, amount, from, to });
// Laufband, das jedem Befehl sofort folgt
function run(s, seconds, belt = { v: 1 }, hook) {
  const sent = [];
  for (let t = 1; t <= seconds; t++) {
    hook?.(t, belt);
    const o = s.tick(1, belt.v);
    if (o.send !== null) { sent.push([t, o.send]); belt.v = o.send; }
    if (o.done || o.stopped) return { sent, belt, o, t };
  }
  return { sent, belt };
}
const go = (segs, max = 6) => { const s = new Session(segs, max); s.start(); return s; };

test('sendet nichts, solange nicht gestartet oder Countdown', () => {
  const s = new Session([seg(60, 3)], 6);
  assert.equal(s.tick(1, 1).send, null);
  s.start();
  for (let i = 0; i < 20; i++) assert.equal(s.tick(1, 0).send, null);
  assert.equal(s.seconds, 0);
});
test('beschleunigt höchstens 0,5 km/h je 10 s', () => {
  const { sent } = run(go([seg(300, 5)]), 120);
  let last = [-9, 1];
  for (const [t, v] of sent) { assert.ok(v - last[1] <= 0.5 + 1e-9); assert.ok(t - last[0] >= 10); last = [t, v]; }
  assert.equal(last[1], 5);
});
test('überschreitet nie das Höchsttempo', () => {
  const s = go([seg(600, 12)], 6);
  const { sent } = run(s, 300);
  assert.equal(Math.max(...sent.map(x => x[1])), 6);
  for (let i = 0; i < 20; i++) { const v = s.nudge(0.2); assert.ok(v === null || v <= 6); }
});
test('Tempo an den Laufbandtasten bleibt bis zum nächsten Abschnitt', () => {
  const s = go([seg(100, 3), seg(100, 4)]);
  const { sent } = run(s, 95, { v: 1 }, (t, b) => { if (t === 60) b.v = 2.4; });
  assert.ok(sent.every(([t]) => t < 60));
  assert.equal(s.hold, 2.4);
  run(s, 100, { v: 2.4 });
  assert.equal(s.commanded, 4);
});
test('Laufbandtasten über Höchsttempo: App sendet nichts dagegen', () => {
  const s = go([seg(300, 3)], 6);
  const { sent } = run(s, 200, { v: 1 }, (t, b) => { if (t === 100) b.v = 7; });
  assert.ok(sent.every(([t]) => t < 100));
});
test('Band steht unerwartet: Pause, kein weiterer Befehl', () => {
  const s = go([seg(300, 3)]);
  const { o } = run(s, 100, { v: 1 }, (t, b) => { if (t === 50) b.v = 0; });
  assert.equal(o.stopped, true); assert.equal(s.status, 'paused');
  assert.equal(s.tick(1, 2).send, null);
});
test('Pause hält Zeit an und beschleunigt danach wieder sanft', () => {
  const s = go([seg(300, 4)]); run(s, 100);
  const at = s.seconds; s.pause(); s.tick(30, 0); assert.equal(s.seconds, at);
  s.start(); const { sent } = run(s, 5, { v: 1 });
  assert.deepEqual(sent, [[1, 1.5]]);
});
test('lange Lücke im Hintergrund: nur ein kleiner Schritt', () => {
  const s = go([seg(60, 2), seg(300, 5)]); const { belt } = run(s, 50);
  const o = s.tick(120, belt.v);
  assert.equal(s.idx, 1); assert.equal(o.send, 2.5);
});
test('nach Verbindungsabbruch wird das Bandtempo übernommen', () => {
  const s = go([seg(300, 3)]); run(s, 100);
  s.resync(); const o = s.tick(1, 1.2);
  assert.ok(o.send <= 1.7);
});
test('Abschnitt nach Strecke', () => {
  const s = go([seg(100, 3.6, 3.6, 'dist'), seg(10, 3)]);
  s.tick(1, 3.6); s.tick(99, 3.6); assert.equal(s.idx, 0);
  s.tick(2, 3.6); assert.equal(s.idx, 1); assert.ok(Math.abs(s.meters - 101) < 0.01);
});
test('ganze Einheit: Dauer, Ende und Restzeit', () => {
  const s = go(buildWalk(30, 4.5));
  assert.equal(s.secondsLeft(), 1800);
  const { o, t } = run(s, 2000);
  assert.equal(o.done, true); assert.equal(t, 1801); assert.equal(s.secondsLeft(), 0);
  assert.ok(s.meters > 1800 && s.meters < 2200);
});
test('Plus und Minus wirken sofort, Minimum 1 km/h', () => {
  const s = go([seg(300, 3)]); run(s, 100);
  assert.equal(s.nudge(0.2), 3.2);
  for (let i = 0; i < 20; i++) s.nudge(-0.2);
  assert.equal(s.commanded, 1);
});
test('warnt 30, 20 und 10 s vor jedem Wechsel und vor dem Ende', () => {
  const s = go([seg(120, 3, 4), seg(60, 4), seg(60, 3)]); const w = []; let v = 1;
  for (let t = 1; t <= 260 && s.status !== 'done'; t++) { const o = s.tick(1, v); if (o.send !== null) v = o.send; if (o.warn) w.push([Math.round(s.seconds), o.warn]); }
  assert.deepEqual(w, [40, 80, 180, 240].flatMap(c => [[c - 30, 30], [c - 20, 20], [c - 10, 10]]));
});
test('nächster Wechsel berücksichtigt von Hand gewähltes Tempo', () => {
  const s = go([seg(120, 3, 4), seg(60, 4)]); run(s, 60); s.nudge(0.2);
  assert.equal(s.nextChange().speed, 4); assert.ok(Math.abs(s.nextChange().seconds - 61) <= 1);
});
test('Woche 1 braucht nur wenige Tempowechsel', () => {
  const { sent } = run(go(buildWalk(30, 4.5)), 2000);
  assert.deepEqual(sent.map(x => x[1]), [1.5, 2, 2.5, 3, 3.5, 4, 4.5, 4, 3.5, 3]);
});
test('Countdown zählt ab 10 jede Sekunde', () => {
  assert.deepEqual([30, 21, 20, 11, 10, 9.2, 9, 3, 1, 0.3, 0].map(countdown), [30, 30, 20, 20, 10, 10, 9, 3, 1, 1, 1]);
});
test('Plan passt zum Entwurf', () => {
  assert.ok(TEST_SESSION.every(s => Math.max(s.from, s.to) <= 3));
  assert.deepEqual(weekDates('2030-06-30', 1), ['2029-03-26', '2029-04-01']);
  assert.equal(weekDates('2030-06-30', 66)[1], '2030-06-30');
  assert.equal(calendarWeek('2030-06-30', '2029-03-25'), 0);
  assert.equal(calendarWeek('2030-06-30', '2029-03-26'), 1);
  assert.equal(calendarWeek('2030-06-30', '2030-06-30'), 66);
});

test('Unterbrochenes Training geht pausiert an derselben Stelle weiter', () => {
  const seg = (amount, v) => ({ name: 'x', type: 'time', amount, from: v, to: v });
  const a = new Session([seg(60, 3), seg(60, 4)], 6); a.start(); for (let i = 0; i < 80; i++) a.tick(1, 3);
  const d = JSON.parse(JSON.stringify(a.snapshot())), b = Session.restore(d, 6);
  assert.equal(b.status, 'paused'); assert.equal(b.idx, 1); assert.equal(b.pos, a.pos); assert.equal(b.seconds, a.seconds); assert.equal(b.secondsLeft(), a.secondsLeft());
  assert.equal(b.tick(1, 3).send, null); b.start(); assert.equal(b.status, 'starting');
  for (const bad of [null, {}, { ...d, idx: 9 }, { ...d, pos: 999 }, { ...d, segments: [{}] }, { ...d, seconds: 'x' }, { ...d, pos: 60 }]) assert.equal(Session.restore(bad, 6), null);
  assert.equal(Session.restore(d, 3.5).segment.from, 3.5);
});
