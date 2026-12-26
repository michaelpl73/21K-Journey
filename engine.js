// Trainingslogik ohne Bluetooth und Oberfläche.
// Abschnitt: { name, type: 'time' | 'dist', amount (Sekunden oder Meter), from, to (km/h) }
export const MIN_SPEED = 1;
const STEP_UP = 0.5, STEP_DOWN = 1, STEP_EVERY = 10, SMALLEST = 0.2;
const SETTLE = 4;   // Sekunden, bis eine Abweichung als Tastendruck am Laufband gilt

const r1 = v => Math.round(v * 10) / 10;

export function segSeconds(s) {
  return s.type === 'time' ? s.amount : s.amount / ((s.from + s.to) / 2 / 3.6);
}

export class Session {
  constructor(segments, maxSpeed) {
    this.segments = segments;
    this.max = maxSpeed;
    this.idx = 0;
    this.pos = 0;            // Sekunden oder Meter im aktuellen Abschnitt
    this.seconds = 0;
    this.meters = 0;
    this.status = 'ready';   // ready, starting, running, paused, done
    this.commanded = null;   // zuletzt gesendetes oder übernommenes Tempo
    this.hold = null;        // von Hand gewähltes Tempo, gilt bis zum nächsten Abschnitt
    this.sinceCommand = 0;
  }
  get segment() { return this.segments[this.idx]; }
  clamp(v) { return r1(Math.min(this.max, Math.max(MIN_SPEED, v))); }

  start() { if (this.status === 'ready' || this.status === 'paused') this.status = 'starting'; }
  pause() { if (this.status === 'running' || this.status === 'starting') this.status = 'paused'; this.commanded = null; }
  // Nach Verbindungsabbruch: Tempo übernehmen, wie es ist
  resync() { this.commanded = null; }

  planned() {
    const s = this.segment;
    return this.clamp(s.from + (s.to - s.from) * Math.min(1, this.pos / s.amount));
  }

  // Einmal je Laufbandmeldung. Liefert { send, segmentChanged, stopped, done }.
  tick(dt, actual) {
    const out = { send: null, segmentChanged: false, stopped: false, done: false };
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
    const s = this.segment;
    const small = Math.abs(diff) < SMALLEST && target !== this.clamp(s.to);
    if (diff !== 0 && !small && this.sinceCommand >= STEP_EVERY) {
      out.send = this.command(this.commanded + Math.max(-STEP_DOWN, Math.min(STEP_UP, diff)));
    }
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
