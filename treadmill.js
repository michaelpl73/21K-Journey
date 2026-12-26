// Laufbandsteuerung über den Bluetooth-Standard FTMS. Geprüft mit FS-0D3773 am 26.12.2026.
const uuid = n => `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
const FTMS = uuid(0x1826), DATA = uuid(0x2acd), CONTROL = uuid(0x2ad9);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const timeout = (p, ms) => Promise.race([p, sleep(ms).then(() => { throw new Error('Laufband antwortet nicht'); })]);

export class Treadmill extends EventTarget {
  constructor() {
    super();
    this.device = null; this.cp = null; this.connected = false;
    this.speed = 0; this.lastData = 0; this.startedAt = 0;
    this.chain = Promise.resolve(); this.gen = 0; this.stopping = null;
    this.onData = e => this.parse(e.target.value);
    this.onLost = () => {
      const was = this.connected;
      this.connected = false; this.gen++;
      if (was) this.dispatchEvent(new Event('lost'));
    };
  }
  get name() { return this.device?.name || 'Laufband'; }

  async choose() {
    if (!navigator.bluetooth) throw new Error('Dieser Browser kann kein Bluetooth. Öffne die App in Chrome.');
    // Filter blendet den Lautsprecher des Laufbands aus
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [FTMS] }, { namePrefix: 'FS-' }], optionalServices: [FTMS]
    });
    this.device?.removeEventListener('gattserverdisconnected', this.onLost);
    this.device = device;
    device.addEventListener('gattserverdisconnected', this.onLost);
    await this.connect(3);
  }
  // Auf Android scheitert oft nur der erste Versuch, deshalb mehrere
  async connect(tries = 1) {
    try {
      let server;
      for (let i = 1; !server; i++) {
        try { server = await timeout(this.device.gatt.connect(), 15000); }
        catch (e) { this.device.gatt.disconnect(); if (i >= tries) throw e; await sleep(1200); }
      }
      const service = await server.getPrimaryService(FTMS);
      const data = await service.getCharacteristic(DATA);
      this.cp = await service.getCharacteristic(CONTROL);
      this.chain = Promise.resolve();
      data.addEventListener('characteristicvaluechanged', this.onData);
      await data.startNotifications();
      this.cp.addEventListener('characteristicvaluechanged', this.onReply ??= e => {
        const v = e.target.value;
        if (v.byteLength >= 3 && v.getUint8(0) === 0x80 && v.getUint8(2) !== 1)
          this.dispatchEvent(new CustomEvent('refused', { detail: v.getUint8(1) }));
      });
      await this.cp.startNotifications();
      this.lastData = Date.now();
      await this.write([0]);
      this.connected = true;
    } catch (e) {
      if (this.device.gatt.connected) this.device.gatt.disconnect();
      throw e;
    }
  }
  parse(v) {
    if (v.byteLength < 4 || (v.getUint16(0, true) & 1)) return;
    this.speed = v.getUint16(2, true) / 100;
    this.lastData = Date.now();
    this.dispatchEvent(new Event('data'));
  }
  // Nur ein Schreibvorgang gleichzeitig. Stopp überholt alles Wartende.
  write(bytes, urgent = false) {
    if (urgent) this.gen++;
    const gen = this.gen;
    const p = this.chain.then(() => gen === this.gen ? timeout(this.cp.writeValueWithResponse(new Uint8Array(bytes)), 2000) : undefined);
    this.chain = p.catch(() => {});
    return p;
  }
  start() { this.startedAt = Date.now(); return this.write([7]); }
  setSpeed(kmh) {
    if (this.stopping) return Promise.resolve();
    const n = Math.round(kmh * 100);
    return this.write([2, n & 255, n >> 8]);
  }
  // true, sobald das Band nach dem Befehl frisch 0 km/h meldet
  stop() { return this.stopping ??= this.runStop().finally(() => { this.stopping = null; }); }
  async runStop() {
    for (let i = 0; i < 8 && this.connected; i++) {
      const sent = Date.now();
      try { await this.write([8, 1], true); } catch { /* nächster Versuch */ }
      for (let t = 0; t < 15 && this.connected; t++) {
        await sleep(100);
        // Der Countdown wird nicht gemeldet, deshalb nach einem Start länger prüfen
        if (this.lastData > sent + 200 && this.speed === 0 && Date.now() - this.startedAt > 8000) return true;
      }
    }
    return false;
  }
}
