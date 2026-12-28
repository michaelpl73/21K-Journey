// Trainingslogik ohne Bluetooth und Oberfläche.
// Abschnitt: { name, type: 'time' | 'dist', amount (Sekunden oder Meter), from, to (km/h) }
export const MIN_SPEED = 1;
const STEP_UP = 0.5, STEP_DOWN = 1, STEP_EVERY = 10;
const LEVEL = 0.5;               // Stufenhöhe in steigenden und fallenden Abschnitten
export const WARN_AT = [10, 20, 30]; // Sekunden vor einem Tempowechsel
const SETTLE = 4;   // Sekunden, bis eine Abweichung als Tastendruck am Laufband gilt

const r1 = v => Math.round(v * 10) / 10;

// Steigende und fallende Abschnitte laufen in wenigen gleich langen Stufen, weil das Band bei jedem Wechsel piept
export function levels(s) {
  const n = Math.ceil(Math.abs(s.to - s.from) / LEVEL - 1e-9);
  return Array.from({ length: n + 1 }, (_, i) => n ? r1(s.from + (s.to - s.from) * i / n) : s.from);
}
export function segSeconds(s) {
  if (s.type === 'time') return s.amount;
  const l = levels(s);
  return l.reduce((a, v) => a + s.amount / l.length / (v / 3.6), 0);
}

// Anzeige vor einem Wechsel: 30, 20, dann ab 10 jede Sekunde
export function countdown(seconds) {
  const s = Math.max(1, Math.ceil(seconds - 1e-6));
  return s <= 10 ? s : Math.ceil(s / 10) * 10;
}

export class Session {
  constructor(segments, maxSpeed) {
    this.max = maxSpeed;
    this.segments = segments.map(s => ({ ...s, from: this.clamp(s.from), to: this.clamp(s.to) }));
    this.warned = 0;
    this.idx = 0;
    this.pos = 0;            // Sekunden oder Meter im aktuellen Abschnitt
    this.seconds = 0;
    this.meters = 0;
    this.status = 'ready';   // ready, starting, running, paused, done
    this.commanded = null;   // zuletzt gesendetes oder übernommenes Tempo
    this.hold = null;        // von Hand gewähltes Tempo, gilt bis zum nächsten Abschnitt
    this.sinceCommand = 0;
  }
  // Zwischenstand, um nach einem Absturz der App weiterzumachen
  snapshot() { const { segments, idx, pos, seconds, meters } = this; return { segments, idx, pos, seconds, meters }; }
  // Immer pausiert: Das Band läuft erst nach einem Tipp wieder an. null bei unbrauchbaren Daten
  static restore(d, maxSpeed) {
    const n = v => Number.isFinite(v) && v >= 0;
    if (!d || !Array.isArray(d.segments) || !d.segments.every(s => s && typeof s.name === 'string' && ['time', 'dist'].includes(s.type) && s.amount > 0 && n(s.amount) && s.from > 0 && n(s.from) && s.to > 0 && n(s.to))
      || !Number.isInteger(d.idx) || !d.segments[d.idx] || !n(d.pos) || d.pos > d.segments[d.idx].amount || !n(d.seconds) || !n(d.meters)) return null;
    const s = new Session(d.segments, maxSpeed);
    s.idx = d.idx; s.pos = d.pos; s.seconds = d.seconds; s.meters = d.meters; s.status = 'paused';
    return s.secondsLeft() > 1 ? s : null;
  }
  get segment() { return this.segments[this.idx]; }
  clamp(v) { return r1(Math.min(this.max, Math.max(MIN_SPEED, v))); }

  start() { if (this.status === 'ready' || this.status === 'paused') this.status = 'starting'; }
  pause() { if (this.status === 'running' || this.status === 'starting') this.status = 'paused'; this.commanded = null; }
  // Nach Verbindungsabbruch: Tempo übernehmen, wie es ist
  resync() { this.commanded = null; }

  planned() {
    const l = levels(this.segment);
    return l[Math.min(l.length - 1, Math.floor(this.pos / this.segment.amount * l.length + 1e-9))];
  }
  // Nächster geplanter Wechsel: { seconds, speed }, speed 0 = Ende der Einheit
  nextChange() {
    const now = this.hold ?? this.planned();
    let seconds = 0;
    for (let i = this.idx; i < this.segments.length; i++) {
      const s = this.segments[i], l = levels(s), part = s.amount / l.length;
      for (let k = 0; k < l.length; k++) {
        const end = part * (k + 1), at = i === this.idx ? this.pos : 0;
        if (end <= at + 1e-9) continue;
        const held = i === this.idx && this.hold !== null, v = held ? this.hold : l[k];
        if (v !== now) return { seconds, speed: v };
        const left = end - Math.max(at, part * k);
        seconds += s.type === 'time' ? left : left / (v / 3.6);
      }
    }
    return { seconds, speed: 0 };
  }

  // Einmal je Laufbandmeldung. Liefert { send, warn, segmentChanged, stopped, done }.
  tick(dt, actual) {
    const out = { send: null, warn: 0, segmentChanged: false, stopped: false, done: false };
    if (this.status === 'starting') {
      if (actual <= 0) return out;
      this.status = 'running';
      this.commanded = null;
      dt = 0;
    }
    if (this.status !== 'running') return out;
    if (actual <= 0) { this.pause(); out.stopped = true; return out; }

    this.advance(dt, actual, out);
    if (out.done) return out;

    if (this.commanded === null) { this.commanded = r1(actual); this.sinceCommand = STEP_EVERY; }
    else this.sinceCommand += dt;

    if (this.sinceCommand >= SETTLE && Math.abs(actual - this.commanded) >= 0.1 - 1e-9) {
      this.commanded = this.hold = r1(actual);
    }
    if (out.segmentChanged) this.hold = null;

    const target = this.hold ?? this.planned();
    const diff = r1(target - this.commanded);
    if (diff !== 0 && this.sinceCommand >= STEP_EVERY) {
      out.send = this.command(this.commanded + Math.max(-STEP_DOWN, Math.min(STEP_UP, diff)));
    }
    const left = this.nextChange().seconds, mark = WARN_AT.find(m => left <= m) ?? 0;
    if (mark && mark !== this.warned) out.warn = mark;
    this.warned = mark;
    return out;
  }
  advance(dt, actual, out) {
    const mps = actual / 3.6;
    while (dt > 0) {
      const s = this.segment, rate = s.type === 'time' ? 1 : mps;
      const use = Math.min(dt, (s.amount - this.pos) / rate);
      this.pos += use * rate; this.seconds += use; this.meters += use * mps; dt -= use;
      if (this.pos < s.amount - 1e-6) return;
      if (this.idx === this.segments.length - 1) { this.status = 'done'; out.done = true; return; }
      this.idx++; this.pos = 0; out.segmentChanged = true;
    }
  }
  command(v) { this.commanded = this.clamp(v); this.sinceCommand = 0; return this.commanded; }
  // Plus und Minus in der App: wirkt sofort
  nudge(delta) {
    if (this.status !== 'running' || this.commanded === null) return null;
    this.hold = this.clamp((this.hold ?? this.commanded) + delta);
    if (this.hold === this.commanded) return null;
    return this.command(this.hold);
  }

  segmentLeft() { return Math.max(0, this.segment.amount - this.pos); }
  totalSeconds() { return this.segments.reduce((a, s) => a + segSeconds(s), 0); }
  doneSeconds() {
    if (this.status === 'done') return this.totalSeconds();
    return this.segments.slice(0, this.idx).reduce((a, s) => a + segSeconds(s), 0)
      + segSeconds(this.segment) * this.pos / this.segment.amount;
  }
  secondsLeft() { return Math.max(0, this.totalSeconds() - this.doneSeconds()); }
}
