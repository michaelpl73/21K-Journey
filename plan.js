// Trainingsplan über 66 Wochen: Gehen, Gehen und Laufen im Wechsel, Aufbau, Halbmarathon.
export const PLAN_WEEKS = 66;
export const SESSIONS_PER_WEEK = 3;
export const HALF = 21097.5;
export const PHASES = [
  { from: 1, to: 8, name: 'Zügig gehen' },
  { from: 9, to: 20, name: 'Gehen und Laufen im Wechsel' },
  { from: 21, to: 40, name: 'Aufbau bis 10 km' },
  { from: 41, to: 52, name: 'Lange Läufe bis 15 km' },
  { from: 53, to: 64, name: 'Halbmarathon-Training' },
  { from: 65, to: 66, name: 'Ausruhen und Wettkampf' }
];
// Wochen 1 bis 8: [Minuten gesamt, Tempo]
const WALK = [[30, 4.5], [35, 4.5], [40, 5], [30, 4.5], [40, 5], [45, 5], [45, 5.5], [35, 5]];
// Wochen 9 bis 19: [Wiederholungen, Minuten laufen, Minuten gehen]
const MIX = [[8, 1, 2], [10, 1, 2], [8, 2, 2], [8, 1, 2], [7, 3, 2], [6, 4, 1.5], [5, 5, 1.5], [5, 3, 2], [4, 7, 1.5], [3, 10, 1.5], [2, 15, 2]];
// Wochen 21 bis 65: [erste Einheit in Minuten, zweite in Minuten, langer Lauf in km], jeweils mit Ein- und Ausgehen bzw. ohne
const RUN = [
  [35, 35, 3.5], [40, 35, 4], [40, 40, 4.5], [35, 35, 3.5], [40, 40, 5], [45, 40, 5.5], [45, 40, 5.5], [35, 35, 4.5],
  [45, 40, 6], [45, 40, 6.5], [45, 40, 7], [35, 35, 5], [45, 40, 7.5], [45, 40, 8], [45, 40, 8], [35, 35, 6],
  [45, 45, 8.5], [45, 45, 9], [45, 45, 10], [35, 35, 6],
  [45, 45, 10], [45, 45, 11], [45, 45, 11], [35, 35, 8], [45, 45, 12], [45, 45, 13], [45, 45, 13], [35, 35, 9], [45, 45, 13], [45, 45, 14], [45, 45, 15], [35, 35, 10],
  [45, 45, 15], [45, 45, 16], [45, 45, 16], [35, 35, 11], [45, 45, 16], [45, 45, 17], [45, 45, 17], [35, 35, 12], [45, 45, 18], [45, 45, 19], [45, 45, 16], [35, 35, 13],
  [35, 35, 10]];
// Pufferwochen wiederholen die Vorwoche. Wer zurückliegt, darf sie überspringen.
const BUFFERS = [27, 35, 47, 55, 59];

const time = (name, minutes, from, to = from) => ({ name, type: 'time', amount: minutes * 60, from, to });
const dist = (name, meters, speed) => ({ name, type: 'dist', amount: meters, from: speed, to: speed });
const de = v => String(v).replace('.', ',');
const WALK_SPEED = 5;

export function buildWalk(minutes, speed) {
  return [time('Eingehen', 5, 3, speed), time('Hauptteil', minutes - 10, speed), time('Ausgehen', 5, speed, 3)];
}
const wrap = (...main) => [time('Eingehen', 5, 3, WALK_SPEED), ...main, time('Ausgehen', 5, WALK_SPEED, 3)];
const repeat = (n, a, b) => Array.from({ length: n }, (_, i) => [a, b].map(s => ({ ...s, name: `${s.name} ${i + 1} von ${n}` }))).flat();

function mix([n, run, walk], speed) {
  return { title: 'Gehen und Laufen', short: `${n} × ${de(run)} min laufen`, info: `${n} × ${de(run)} min laufen mit ${de(speed)} km/h, dazwischen ${de(walk)} min gehen`,
    segments: wrap(...repeat(n, time('Laufen', run, speed), time('Gehen', walk, WALK_SPEED))) };
}
function easy(minutes, speed) {
  return { title: 'Lockerer Lauf', short: `${minutes} min locker`, info: `${minutes} Minuten mit Ein- und Ausgehen, Lauftempo ${de(speed)} km/h`, segments: wrap(time('Laufen', minutes - 10, speed)) };
}
function faster(minutes, speed) {
  const rest = minutes - 10 - 5 - 20;
  return { title: 'Lauf mit schnellen Abschnitten', short: `${minutes} min mit Tempo`, info: `${minutes} Minuten, darin 4 × 3 min mit ${de(speed + 1)} km/h`,
    segments: wrap(time('Locker', 5, speed), ...repeat(4, time('Schnell', 3, speed + 1), time('Locker', 2, speed)), time('Locker', rest, speed)) };
}
function long(km, speed) {
  return { title: 'Langer Lauf', short: `${de(km)} km`, info: `${de(km)} km ruhig mit ${de(speed)} km/h, dazu Ein- und Ausgehen. Gehpausen sind erlaubt.`, meters: km * 1000, segments: wrap(dist('Laufen', km * 1000, speed)) };
}

// adjust: persönliche Anpassung der Laufabschnitte in km/h
export function weekPlan(n, adjust = 0) {
  const w = { week: n, easy: n % 4 === 0, buffer: BUFFERS.includes(n), phase: PHASES.find(p => n <= p.to).name };
  w.bike = w.easy || n > 64 ? 30 : 40;
  const v = x => Math.round((x + adjust) * 10) / 10;
  if (n <= 8) {
    const [minutes, speed] = WALK[n - 1];
    w.sessions = Array(3).fill({ title: 'Gehen', short: `${minutes} min gehen`, info: `${minutes} Minuten, Hauptteil ${de(speed)} km/h`, segments: buildWalk(minutes, speed) });
  } else if (n <= 19) w.sessions = Array(3).fill(mix(MIX[n - 9], v(6.5)));
  else if (n === 20) {
    const m = mix([2, 10, 2], v(6.5));
    w.sessions = [m, m, { ...easy(40, v(6.5)), title: '30 Minuten am Stück' }];
  } else if (n < PLAN_WEEKS) {
    const [a, b, km] = RUN[n - 21], base = n <= 40 ? 7 : 7.5;
    w.sessions = [easy(a, v(base)), n >= 37 && !w.easy && n < 65 ? faster(b, v(base)) : easy(b, v(base)), long(km, v(base - .5))];
  } else w.sessions = [easy(35, v(7)), easy(30, v(7)), { title: 'Halbmarathon', short: '21,1 km', info: '21,1 km. Lauf ruhig los und mach Gehpausen, wann immer du sie brauchst. Ruh dich die zwei Tage davor aus.', meters: HALF, race: true, segments: [dist('Halbmarathon', HALF, v(7))] }];
  return w;
}
export const buffersFrom = week => BUFFERS.filter(b => b >= week).length;

export const TEST_SESSION = [time('Langsam', 0.5, 2), time('Steigern', 1.5, 2, 3), time('Auslaufen', 1, 2)];

const day = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
// Der Wettkampftag ist der letzte Tag der letzten Planwoche.
export function calendarWeek(raceIso, todayIso) {
  return Math.floor((day(todayIso) - (day(raceIso) - PLAN_WEEKS * 7 + 1)) / 7) + 1;
}
// Montag bis Sonntag einer Planwoche als ISO-Daten
export function weekDates(raceIso, week) {
  const first = day(raceIso) - PLAN_WEEKS * 7 + 1 + (week - 1) * 7, iso = d => new Date(d * 864e5).toISOString().slice(0, 10);
  return [iso(first), iso(first + 6)];
}
export function daysBetween(aIso, bIso) { return day(bIso) - day(aIso); }
