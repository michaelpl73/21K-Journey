// Wochen 1 bis 8: zügig gehen. minutes = gesamte Einheit mit Ein- und Ausgehen.
export const PLAN_WEEKS = 66;
export const SESSIONS_PER_WEEK = 3;
export const WEEKS = [
  { minutes: 30, speed: 4.5, bike: 30 },
  { minutes: 35, speed: 4.5, bike: 30 },
  { minutes: 40, speed: 5.0, bike: 40 },
  { minutes: 30, speed: 4.5, bike: 30, easy: true },
  { minutes: 40, speed: 5.0, bike: 40 },
  { minutes: 45, speed: 5.0, bike: 45 },
  { minutes: 45, speed: 5.5, bike: 45 },
  { minutes: 35, speed: 5.0, bike: 30, easy: true }
];

const time = (name, minutes, from, to = from) => ({ name, type: 'time', amount: minutes * 60, from, to });

export function buildWalk(minutes, speed) {
  return [time('Eingehen', 5, 3, speed), time('Hauptteil', minutes - 10, speed), time('Ausgehen', 5, speed, 3)];
}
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
