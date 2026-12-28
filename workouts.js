// Eigene Einheiten, Wochensummen und Gewicht. Ohne Oberfläche und Speicher.
// Block: { kind: 'seg', ...Abschnitt } oder { kind: 'int', repeat, a: Abschnitt, b: Abschnitt }
import { segSeconds } from './engine.js';

const seg = (name, minutes, from, to = from) => ({ name, type: 'time', amount: minutes * 60, from, to });
export const newSegment = () => ({ kind: 'seg', ...seg('Abschnitt', 5, 4) });
export const newInterval = () => ({ kind: 'int', repeat: 4, a: seg('Schnell', 1, 5), b: seg('Locker', 2, 4) });
export const newWorkout = id => ({ id, name: 'Meine Einheit', blocks: [
  { kind: 'seg', ...seg('Eingehen', 5, 3, 4.5) }, { kind: 'seg', ...seg('Hauptteil', 20, 4.5) }, { kind: 'seg', ...seg('Ausgehen', 5, 4.5, 3) }] });

const plain = ({ name, type, amount, from, to }) => ({ name, type, amount, from, to });
export function expand(w) {
  return w.blocks.flatMap(b => b.kind === 'seg' ? [plain(b)]
    : Array.from({ length: b.repeat }, (_, i) => [b.a, b.b].map(s => ({ ...plain(s), name: `${s.name} ${i + 1} von ${b.repeat}` }))).flat());
}

const within = (v, min, max) => typeof v === 'number' && v >= min && v <= max;
function checkSegment(s) {
  if (!s || typeof s.name !== 'string' || !s.name.trim() || s.name.length > 30) return 'Jeder Abschnitt braucht einen Namen mit höchstens 30 Zeichen.';
  if (s.type === 'time') { if (!within(s.amount, 30, 10800)) return `${s.name}: Die Dauer muss zwischen 0,5 und 180 Minuten liegen.`; }
  else if (s.type === 'dist') { if (!within(s.amount, 50, 30000)) return `${s.name}: Die Strecke muss zwischen 50 und 30000 Metern liegen.`; }
  else return 'Unbekannte Art von Abschnitt.';
  if (!within(s.from, 1, 14) || !within(s.to, 1, 14)) return `${s.name}: Das Tempo muss zwischen 1 und 14 km/h liegen.`;
  return '';
}
// Liefert '' oder die erste Fehlermeldung
export function check(w) {
  if (!w || typeof w.name !== 'string' || !w.name.trim() || w.name.length > 40) return 'Gib der Einheit einen Namen mit höchstens 40 Zeichen.';
  if (!Array.isArray(w.blocks) || !w.blocks.length) return 'Die Einheit braucht mindestens einen Abschnitt.';
  if (w.blocks.length > 30) return 'Höchstens 30 Abschnitte sind möglich.';
  for (const b of w.blocks) {
    if (b?.kind === 'int') {
      if (!Number.isInteger(b.repeat) || !within(b.repeat, 2, 30)) return 'Wiederholungen müssen zwischen 2 und 30 liegen.';
      const e = checkSegment(b.a) || checkSegment(b.b); if (e) return e;
    } else if (b?.kind === 'seg') { const e = checkSegment(b); if (e) return e; }
    else return 'Unbekannte Art von Abschnitt.';
  }
  if (expand(w).reduce((a, s) => a + segSeconds(s), 0) > 18000) return 'Die Einheit ist länger als 5 Stunden.';
  return '';
}
export const topSpeed = w => Math.max(...expand(w).flatMap(s => [s.from, s.to]));

const day = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const iso = d => new Date(d * 864e5).toISOString().slice(0, 10);
export const mondayOf = date => { const d = day(date); return iso(d - (d + 3) % 7); };
// Neueste Woche zuerst. entries behalten ihren Platz im Protokoll (index).
export function weekSums(log) {
  const weeks = new Map();
  log.forEach((e, index) => {
    const from = mondayOf(e.date);
    if (!weeks.has(from)) weeks.set(from, { from, to: iso(day(from) + 6), count: 0, seconds: 0, foot: 0, bike: 0, entries: [] });
    const w = weeks.get(from);
    w.count++; w.seconds += e.seconds; w[e.kind === 'bike' ? 'bike' : 'foot'] += e.meters; w.entries.push({ ...e, index });
  });
  for (const w of weeks.values()) w.entries.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.index - a.index);
  return [...weeks.values()].sort((a, b) => a.from < b.from ? 1 : -1);
}

// Eintrag löschen und den Wochenstand zurücknehmen, wenn er in der laufenden Woche mitgezählt hat.
// cycle zählt die begonnenen Wochen. Ältere Einträge haben keinen, dann entscheidet legacy.
export function removeEntry(state, index, legacy = false) {
  const e = state.log[index], counted = e.cycle === undefined ? legacy : e.cycle !== null && e.cycle === state.cycle, key = e.kind === 'bike' ? 'bikes' : 'runs';
  return { ...state, log: state.log.filter((_, i) => i !== index), [key]: counted ? Math.max(0, state[key] - 1) : state[key] };
}
export const addEntry = (log, e) => [...log, e].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

export const validWeight = kg => within(kg, 30, 250);
// Ein Wert je Tag, nach Datum sortiert
export function addWeight(list, date, kg) {
  return [...list.filter(e => e.date !== date), { date, kg: Math.round(kg * 10) / 10 }].sort((a, b) => a.date < b.date ? -1 : 1);
}
