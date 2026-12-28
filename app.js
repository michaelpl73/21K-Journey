import { Session, segSeconds, levels, countdown } from './engine.js';
import { Treadmill } from './treadmill.js';
import { weekPlan, buffersFrom, PHASES, SESSIONS_PER_WEEK, PLAN_WEEKS, TEST_SESSION, calendarWeek, weekDates, daysBetween } from './plan.js';
import { newWorkout, newSegment, newInterval, expand, check, topSpeed, weekSums, addWeight, validWeight, addEntry, removeEntry } from './workouts.js';

// Bei jeder Veröffentlichung erhöhen, zusammen mit CACHE in service-worker.js und README.md
export const VERSION = '1.6.0';
const KEY = 'laufbandcoach.v1', LIVE = 'laufbandcoach.live';
const $ = id => document.getElementById(id);
const FEEL = { easy: 'leicht', ok: 'passend', hard: 'zu schwer' };
const KIND = { belt: 'Laufband', out: 'Draußen', bike: 'Rad' };

// ---------- Hilfen ----------
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in e ? e[k] = v : e.setAttribute(k, v);
  e.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return e;
}
const num = (v, d = 1) => v.toFixed(d).replace('.', ',');
const clock = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const km = m => num(m / 1000, 2) + ' km';
const km1 = m => num(m / 1000) + ' km';
const dur = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const signed = v => (v > 0.05 ? '+' : v < -0.05 ? '−' : '±') + num(Math.abs(v));
const sum = segs => segs.reduce((a, s) => a + segSeconds(s), 0);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const deDate = iso => iso.split('-').reverse().join('.');

// ---------- Speicher ----------
const FRESH = { maxSpeed: 6, adjust: 0, sound: true, race: '', week: 1, runs: 0, bikes: 0, cycle: 0, log: [], workouts: [], weights: [], exported: '', firstUse: today() };
function valid(d) {
  const iso = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s);
  return d && Array.isArray(d.log) && d.maxSpeed >= 3 && d.maxSpeed <= 14 && Number.isInteger(d.week) && d.week >= 1 && d.week <= PLAN_WEEKS && d.adjust >= -1 && d.adjust <= 1.5
    && Number.isInteger(d.runs) && Number.isInteger(d.bikes) && Number.isInteger(d.cycle) && (d.race === '' || iso(d.race)) && (d.exported === '' || iso(d.exported)) && iso(d.firstUse)
    && d.log.every(e => iso(e.date) && KIND[e.kind] && Number.isFinite(e.seconds) && Number.isFinite(e.meters))
    && Array.isArray(d.workouts) && d.workouts.every(w => !check(w)) && Array.isArray(d.weights) && d.weights.every(e => e && iso(e.date) && validWeight(e.kg));
}
let state = { ...FRESH }, storageBroken = false;
try {
  const raw = localStorage.getItem(KEY);
  if (raw) { const d = { ...FRESH, ...JSON.parse(raw) }; if (valid(d)) state = d; else storageBroken = true; }
} catch { storageBroken = true; }
if (storageBroken) try { localStorage.setItem(KEY + '.defekt', localStorage.getItem(KEY)); } catch { /* nichts zu retten */ }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { alert('Speichern fehlgeschlagen. Bitte unter „Mehr“ eine Sicherung erstellen.'); }
}

// ---------- Tempokurve ----------
function curve(segments, doneSeconds = null) {
  const W = 360, H = 120, B = 22, total = segments.reduce((a, s) => a + segSeconds(s), 0);
  const top = Math.max(...segments.flatMap(s => [s.from, s.to])) * 1.2;
  const y = v => H - B - v / top * (H - B - 8), x = t => t / total * W;
  const pts = []; let t = 0;
  for (const s of segments) {
    const l = levels(s);
    for (const v of l) { pts.push([x(t), y(v)]); t += s.type === 'time' ? s.amount / l.length : s.amount / l.length / (v / 3.6); pts.push([x(t), y(v)]); }
  }
  const line = pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
  const area = `0,${H - B} ${line} ${W},${H - B}`;
  let now = '';
  if (doneSeconds !== null) {
    const px = x(Math.min(total, doneSeconds)); let i = 1;
    while (i < pts.length - 1 && pts[i][0] < px) i++;
    const [a, b] = [pts[i - 1], pts[i]], py = b[0] === a[0] ? b[1] : a[1] + (b[1] - a[1]) * (px - a[0]) / (b[0] - a[0]);
    now = `<clipPath id="past"><rect width="${px}" height="${H}"/></clipPath><polygon class="past" clip-path="url(#past)" points="${area}"/>
      <line class="pos" x1="${px}" x2="${px}" y1="4" y2="${H - B}"/><circle class="dot" cx="${Math.min(W - 8, Math.max(8, px))}" cy="${py}" r="7"/>`;
  }
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tempoverlauf der Einheit">
    <polygon class="area" points="${area}"/>${now}<polyline class="line" points="${line}"/>
    <text x="0" y="${H - 5}">Start</text><text x="${W}" y="${H - 5}" text-anchor="end">${Math.round(total / 60)} min</text></svg>`;
}
const curveBox = segs => { const d = h('div'); d.innerHTML = curve(segs); return d; };

// ---------- Ansichten ----------
let view = 'today';
function render() {
  document.querySelectorAll('nav button').forEach(b => b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('main').replaceChildren(...VIEWS[view]().filter(Boolean));
}
function setWeek(n) { state.week = n; state.runs = 0; state.bikes = 0; state.cycle++; save(); render(); }

// ---------- Editor ----------
let draft = null, dirty = false;
function edit(w) { draft = w; dirty = false; render(); scrollTo(0, 0); }
function leaveEditor() {
  if (draft && dirty && !confirm('Änderungen an der Einheit verwerfen?')) return false;
  draft = null; dirty = false; return true;
}
function editor() {
  const preview = h('div'), error = h('p', { className: 'warn', hidden: true, role: 'alert' });
  const refresh = () => {
    const bad = check(draft); preview.replaceChildren();
    if (!bad) { const segs = expand(draft); preview.append(h('p', {}, `Etwa ${dur(sum(segs))}`), curveBox(segs)); error.hidden = true; }
  };
  const changed = () => { dirty = true; refresh(); };
  const number = (label, value, set, attrs) => h('label', {}, label, h('input', { type: 'number', inputMode: 'decimal', value, ...attrs, oninput: e => { set(e.target.value === '' ? NaN : Number(e.target.value)); changed(); } }));
  const fields = s => {
    const box = h('div');
    const fill = () => box.replaceChildren(
      h('label', {}, 'Name', h('input', { value: s.name, maxLength: 30, oninput: e => { s.name = e.target.value; changed(); } })),
      h('div', { className: 'pair' },
        h('label', {}, 'Nach', h('select', { onchange: e => { s.type = e.target.value; s.amount = s.type === 'time' ? 300 : 500; changed(); fill(); } },
          h('option', { value: 'time', selected: s.type === 'time' }, 'Zeit'), h('option', { value: 'dist', selected: s.type === 'dist' }, 'Strecke'))),
        s.type === 'time' ? number('Minuten', s.amount / 60, v => { s.amount = Math.round(v * 60); }, { min: .5, max: 180, step: .5 }) : number('Meter', s.amount, v => { s.amount = v; }, { min: 50, max: 30000, step: 50 })),
      h('div', { className: 'pair' }, number('Tempo Anfang', s.from, v => { s.from = v; }, { min: 1, max: 14, step: .1 }), number('Tempo Ende', s.to, v => { s.to = v; }, { min: 1, max: 14, step: .1 })));
    fill(); return box;
  };
  const move = (i, d) => { const b = draft.blocks; [b[i], b[i + d]] = [b[i + d], b[i]]; dirty = true; render(); };
  const add = b => { draft.blocks.push(b); dirty = true; render(); document.querySelector('.block:last-of-type')?.scrollIntoView({ block: 'center' }); };
  refresh();
  return [h('h1', {}, 'Einheit bearbeiten'),
    h('label', {}, 'Name der Einheit', h('input', { value: draft.name, maxLength: 40, oninput: e => { draft.name = e.target.value; changed(); } })), preview,
    ...draft.blocks.map((b, i) => h('div', { className: 'card block' }, h('strong', {}, b.kind === 'int' ? `${i + 1}. Intervall` : `${i + 1}. Abschnitt`),
      ...(b.kind === 'int' ? [number('Wiederholungen', b.repeat, v => { b.repeat = v; }, { min: 2, max: 30, step: 1 }), h('h2', {}, 'Im Wechsel: zuerst'), fields(b.a), h('h2', {}, 'dann'), fields(b.b)] : [fields(b)]),
      h('div', { className: 'tools' }, h('button', { ariaLabel: `Block ${i + 1} nach oben`, disabled: i === 0, onclick: () => move(i, -1) }, 'Nach oben'), h('button', { ariaLabel: `Block ${i + 1} nach unten`, disabled: i === draft.blocks.length - 1, onclick: () => move(i, 1) }, 'Nach unten'),
        h('button', { className: 'quiet', ariaLabel: `Block ${i + 1} entfernen`, onclick: () => { draft.blocks.splice(i, 1); dirty = true; render(); } }, 'Entfernen')))),
    h('div', { className: 'pair', style: 'margin-top:16px' }, h('button', { onclick: () => add(newSegment()) }, '+ Abschnitt'), h('button', { onclick: () => add(newInterval()) }, '+ Intervall')),
    h('p', { className: 'soft' }, 'Das Laufband wird höchstens um 0,5 km/h je 10 Sekunden schneller. Plane schnelle Abschnitte deshalb nicht zu kurz.'), error,
    h('div', { className: 'stack' }, h('button', { className: 'main', onclick: () => {
      const bad = check(draft); if (bad) { error.textContent = bad; error.hidden = false; return; }
      draft.name = draft.name.trim();
      const at = state.workouts.findIndex(w => w.id === draft.id);
      if (at < 0) state.workouts.push(draft); else state.workouts[at] = draft;
      draft = null; dirty = false; save(); render(); scrollTo(0, 0);
    } }, 'Einheit speichern'), h('button', { onclick: () => { if (leaveEditor()) { render(); scrollTo(0, 0); } } }, 'Abbrechen'))];
}

const VIEWS = {
  today() {
    const w = weekPlan(state.week, state.adjust), out = [], notes = [], bib = h('div', { className: 'bib' }), last = state.log.at(-1), finished = state.runs >= SESSIONS_PER_WEEK;
    bib.append(h('h1', {}, h('span', { className: 'wk' }, 'Woche'), ' ', h('span', { className: 'no' }, String(state.week)), ' ', h('span', { className: 'ph' }, w.phase)));
    out.push(h('div', { className: 'hero' }, bib));
    if (state.race) {
      const days = daysBetween(today(), state.race), cw = calendarWeek(state.race, today()), behind = Math.min(cw, PLAN_WEEKS) - state.week, left = buffersFrom(state.week);
      if (days >= 0) bib.append(h('p', {}, days ? `Noch ${days} ${days === 1 ? 'Tag' : 'Tage'} bis zum Halbmarathon` : 'Heute ist dein Halbmarathon. Viel Erfolg.'));
      if (days >= 0 && cw >= 1 && behind !== 0) notes.push(h('p', { className: 'soft' }, `Laut Kalender ist Woche ${Math.min(cw, PLAN_WEEKS)} dran.`));
      if (days >= 0 && behind > left) notes.push(h('p', { className: 'warn' }, `Du liegst ${behind} ${behind === 1 ? 'Woche' : 'Wochen'} zurück, übrig ${left === 1 ? 'ist eine Pufferwoche' : `sind ${left} Pufferwochen`}. Hol das nicht durch Auslassen auf, sondern plane lieber einen späteren Halbmarathon.`));
      else if (w.buffer && behind > 0 && !finished) notes.push(h('div', { className: 'card' }, h('p', {}, 'Das ist eine Pufferwoche. Weil du zurückliegst, kannst du sie auslassen, wenn du dich gut fühlst.'), h('button', { onclick: () => setWeek(state.week + 1) }, 'Pufferwoche auslassen')));
    }
    if (storageBroken) out.push(h('p', { className: 'warn' }, 'Gespeicherte Daten waren nicht lesbar. Unter „Mehr“ kannst du eine Sicherung laden.'));
    const two = state.log.slice(-2);
    if (two.length === 2 && two.every(e => e.feel === 'hard' && e.week === state.week))
      out.push(h('div', { className: 'card' }, h('p', {}, 'Zweimal hintereinander zu schwer. Wiederhole die Woche, bevor du steigerst.'), h('button', { onclick: () => setWeek(state.week) }, 'Woche wiederholen')));

    if (finished) {
      const end = state.week === PLAN_WEEKS;
      out.push(h('div', { className: 'card' }, h('h2', { style: 'margin-top:0' }, end ? 'Plan geschafft, Glückwunsch' : 'Alle drei Einheiten geschafft'),
        h('p', {}, end ? 'Erhol dich jetzt ein bis zwei Wochen mit Gehen und Radfahren.' : 'Beginne die nächste Woche am besten erst am Montag.'),
        !end && h('div', { className: 'stack' }, h('button', { className: 'main', onclick: () => setWeek(state.week + 1) }, `Weiter mit Woche ${state.week + 1}`),
          h('button', { onclick: () => setWeek(state.week) }, 'Woche wiederholen'))));
    } else {
      const x = w.sessions[state.runs], secs = sum(x.segments), need = Math.max(...x.segments.flatMap(s => [s.from, s.to]));
      out.push(h('div', { className: 'session' },
        h('div', { className: 'laps', 'aria-hidden': 'true' }, ...Array.from({ length: SESSIONS_PER_WEEK }, (_, i) => h('i', { className: i < state.runs ? 'on' : i === state.runs ? 'now' : '' }))),
        h('div', { className: 'soft' }, `Einheit ${state.runs + 1} von ${SESSIONS_PER_WEEK}`), h('h2', {}, x.title), h('p', {}, x.info), curveBox(x.segments),
        state.week === 9 && !state.runs && h('p', {}, h('strong', {}, 'Ab jetzt wird gelaufen. Lass dich vorher ärztlich durchchecken.')),
        h('div', { className: 'stack' },
          !x.race && h('button', { className: 'main', onclick: () => openTraining(`Woche ${state.week}, ${x.short}`, x.segments, true) }, 'Auf dem Laufband'),
          h('button', { className: x.race ? 'main' : '', onclick: () => finish({ kind: 'out', title: x.race ? 'Halbmarathon' : `${x.title} draußen`, seconds: secs, meters: x.meters ?? 0, counts: true }) }, x.race ? 'Halbmarathon eintragen' : 'Draußen erledigt')),
        need > state.maxSpeed && h('div', { className: 'notice' }, h('p', {}, `Diese Einheit braucht ${num(need)} km/h. Dein Höchsttempo steht auf ${num(state.maxSpeed)} km/h, schneller läuft das Band nicht.`),
          h('button', { onclick: () => { if (confirm(`Höchsttempo auf ${num(need)} km/h erhöhen?`)) { state.maxSpeed = need; save(); render(); } } }, `Auf ${num(need)} km/h erhöhen`)),
        last && last.kind !== 'bike' && daysBetween(last.date, today()) <= 1 && h('p', { className: 'soft' }, 'Deine letzte Einheit ist höchstens einen Tag her. Ein Tag Pause oder Rad tut den Gelenken gut.'),
        !x.race && secs > 5400 && h('p', { className: 'soft' }, 'Am besten draußen. Manche Laufbänder halten nach 99 Minuten an, dann geht es mit „Weiter“ weiter.'),
        ...notes.splice(0)));
    }
    out.push(...notes);
    if (state.log.length && daysBetween(state.exported || state.firstUse, today()) >= 30)
      out.push(h('div', { className: 'card' }, h('strong', {}, 'Zeit für eine Sicherung'), h('p', {}, 'Deine Daten liegen nur auf diesem Gerät. Speichere die Datei am besten auch an einem zweiten Ort.'), h('button', { onclick: backup }, 'Sicherung speichern')));
    out.push(h('div', { className: 'bike' }, h('div', {}, h('strong', {}, 'Rad, freiwillig'), h('p', {}, state.bikes ? 'Diese Woche schon erledigt.' : `${w.bike} Minuten locker`)),
      h('button', { onclick: () => finish({ kind: 'bike', title: 'Radfahren', seconds: w.bike * 60, meters: 0, counts: true }) }, 'Radfahrt eintragen')));
    return out;
  },
  plan() {
    const row = n => {
      const w = weekPlan(n, state.adjust), names = [...new Set(w.sessions.map(s => s.short))], mark = w.buffer ? ' (Puffer)' : w.easy ? ' (leichter)' : '';
      return h('li', { className: n === state.week ? 'now' : '' }, h('span', {}, `Woche ${n}${mark}`, h('br'),
        state.race && h('span', {}, weekDates(state.race, n).map(deDate).join(' bis ')), state.race && h('br'),
        h('span', { className: 'soft' }, names.length === 1 ? `3 Einheiten: ${names[0]}` : w.sessions.map(s => s.short).join(', '))),
        n === state.week ? h('span', {}, `${state.runs} von 3`) : h('button', { ariaLabel: `Woche ${n} wählen`, onclick: () => {
          if (confirm(`Zu Woche ${n} wechseln? Sie beginnt dann von vorn.${n > state.week + 1 ? ' Wochen auszulassen erhöht das Verletzungsrisiko.' : ''}`)) { view = 'today'; setWeek(n); } } }, 'Wählen'));
    };
    return [h('h1', {}, 'Plan'), h('p', { className: 'soft' }, 'Drei Einheiten pro Woche, dazu freiwillig Rad. Pufferwochen wiederholen die Vorwoche. Liegst du zurück, darfst du sie auslassen.'),
      !state.race && h('p', { className: 'card' }, 'Trage unter „Mehr“ das Datum des Halbmarathons ein. Dann steht hier zu jeder Woche das Datum.'),
      ...PHASES.map(p => h('details', { className: 'card', open: state.week >= p.from && state.week <= p.to },
        h('summary', {}, h('strong', {}, p.name), h('br'), h('span', { className: 'soft' }, `Woche ${p.from} bis ${p.to}`)),
        h('ul', { className: 'rows' }, ...Array.from({ length: p.to - p.from + 1 }, (_, i) => row(p.from + i)))))];
  },
  own() {
    if (draft) return editor();
    return [h('h1', {}, 'Eigene Einheiten'),
      !state.workouts.length && h('p', {}, 'Stelle dir Einheiten aus Abschnitten zusammen, nach Zeit oder Strecke, auch mit Intervallen.'),
      ...state.workouts.map(w => {
        const segs = expand(w), top = topSpeed(w);
        return h('div', { className: 'card' }, h('strong', {}, w.name), h('p', {}, `Etwa ${dur(sum(segs))}, höchstens ${num(Math.min(top, state.maxSpeed))} km/h`), curveBox(segs),
          top > state.maxSpeed && h('p', { className: 'soft' }, `Geplant sind bis ${num(top)} km/h. Dein Höchsttempo unter „Mehr“ begrenzt auf ${num(state.maxSpeed)} km/h.`),
          h('div', { className: 'stack' }, h('button', { className: 'main', ariaLabel: `${w.name} auf dem Laufband`, onclick: () => openTraining(w.name, segs, false) }, 'Auf dem Laufband'),
            h('div', { className: 'pair' }, h('button', { ariaLabel: `${w.name} bearbeiten`, onclick: () => edit(structuredClone(w)) }, 'Bearbeiten'),
              h('button', { className: 'quiet', ariaLabel: `${w.name} löschen`, onclick: () => { if (confirm(`„${w.name}“ löschen?`)) { state.workouts = state.workouts.filter(x => x !== w); save(); render(); } } }, 'Löschen'))));
      }),
      h('div', { className: 'stack' }, h('button', { className: state.workouts.length ? '' : 'main', onclick: () => edit(newWorkout(String(Date.now()))) }, 'Neue Einheit'))];
  },
  log() {
    const kg = h('input', { type: 'number', min: 30, max: 250, step: .1, inputMode: 'decimal' }), ws = state.weights;
    return [h('h1', {}, 'Verlauf'),
      h('div', { className: 'card' }, h('strong', {}, 'Gewicht, freiwillig'), h('p', { className: 'soft' }, 'Einmal pro Woche reicht, am besten morgens.'),
        h('label', {}, 'Heute in kg', kg),
        h('div', { className: 'stack' }, h('button', { onclick: () => {
          const v = Number(kg.value); if (!validWeight(v)) return alert('Bitte ein Gewicht zwischen 30 und 250 kg eingeben.');
          state.weights = addWeight(ws, today(), v); save(); render(); } }, 'Gewicht speichern')),
        ws.length > 1 && h('p', {}, `Seit ${deDate(ws[0].date)}: ${signed(ws.at(-1).kg - ws[0].kg)} kg`),
        ws.length > 0 && h('details', {}, h('summary', {}, `Alle Einträge (${ws.length})`), h('ul', { className: 'rows' }, ...ws.map((e, n) => h('li', {}, h('span', {}, `${num(e.kg)} kg`, h('br'), h('span', { className: 'soft' }, deDate(e.date) + (n ? `, ${signed(e.kg - ws[n - 1].kg)} kg` : ''))),
          h('button', { className: 'quiet', ariaLabel: `Gewicht vom ${deDate(e.date)} löschen`, onclick: () => { if (confirm(`Gewicht vom ${deDate(e.date)} löschen?`)) { state.weights = ws.filter(x => x !== e); save(); render(); } } }, 'Löschen'))).reverse()))),
      !state.log.length && h('p', {}, 'Nach deiner ersten Einheit steht sie hier.'),
      ...weekSums(state.log).map(w => h('div', { className: 'card' }, h('strong', {}, `${deDate(w.from)} bis ${deDate(w.to)}`),
        h('div', { className: 'totals' }, h('div', {}, h('b', {}, String(w.count)), h('span', {}, w.count === 1 ? 'Einheit' : 'Einheiten')), h('div', {}, h('b', {}, dur(w.seconds)), h('span', {}, 'Dauer')),
          h('div', {}, h('b', {}, km1(w.foot)), h('span', {}, 'zu Fuß')), w.bike > 0 && h('div', {}, h('b', {}, km1(w.bike)), h('span', {}, 'Rad'))),
        h('ul', { className: 'rows' }, ...w.entries.map(e => h('li', {}, h('span', {}, `${deDate(e.date)}, ${KIND[e.kind]}`, h('br'), h('span', { className: 'soft' }, [clock(e.seconds) + ' min', e.meters ? km(e.meters) : '', FEEL[e.feel] || ''].filter(Boolean).join(', '))),
          h('button', { className: 'quiet', ariaLabel: `${KIND[e.kind]} vom ${deDate(e.date)} löschen`, onclick: () => { if (confirm(`Eintrag vom ${deDate(e.date)} löschen?`)) {
            // Einträge aus älteren Versionen wissen nicht, ob sie gezählt haben
            const ask = e.cycle === undefined && state.cycle === 0 && e.week === state.week && (e.kind === 'bike' ? state.bikes : state.runs) > 0;
            state = removeEntry(state, e.index, ask && confirm('Hat diese Einheit für die laufende Planwoche gezählt? OK bedeutet Ja.')); save(); render(); } } }, 'Löschen'))))))];
  },
  more() {
    const file = h('input', { type: 'file', accept: '.json,application/json', onchange: restore });
    return [h('h1', {}, 'Mehr'),
      h('div', { className: 'card' }, h('strong', {}, 'Einstellungen'),
        h('label', {}, 'Höchsttempo in km/h', h('input', { type: 'number', min: 3, max: 14, step: .5, value: state.maxSpeed.toFixed(1), onchange: e => {
          const v = Number(e.target.value); if (v >= 3 && v <= 14) { state.maxSpeed = Math.round(v * 10) / 10; save(); } e.target.value = state.maxSpeed.toFixed(1); } })),
        h('p', { className: 'soft' }, 'Schneller stellt die App das Laufband nie.'),
        h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: state.sound, onchange: e => { state.sound = e.target.checked; save(); if (state.sound) beep(); } }), 'Ton 30, 20 und 10 Sekunden vor Tempowechseln'),
        h('label', {}, 'Laufabschnitte im Plan anpassen', h('select', { onchange: e => { state.adjust = Number(e.target.value); save(); } },
          ...[-1, -.5, 0, .5, 1, 1.5].map(v => h('option', { value: v, selected: v === state.adjust }, v ? `${num(Math.abs(v))} km/h ${v < 0 ? 'langsamer' : 'schneller'}` : 'wie im Plan')))),
        h('p', { className: 'soft' }, 'Beim Laufen solltest du noch in ganzen Sätzen sprechen können.'),
        h('label', {}, 'Datum des Halbmarathons', h('input', { type: 'date', value: state.race, onchange: e => { state.race = e.target.value; save(); } }))),
      h('div', { className: 'card' }, h('strong', {}, 'Kurztest am Laufband'), h('p', {}, 'Drei Minuten mit 2 bis 3 km/h. Prüft Verbindung, sanfte Tempowechsel und Stopp.'),
        h('button', { onclick: () => openTraining('Kurztest, 3 min', TEST_SESSION, false) }, 'Kurztest öffnen')),
      h('div', { className: 'card' }, h('strong', {}, 'Sicherung'),
        h('p', {}, state.exported ? `Letzte Sicherung am ${deDate(state.exported)}.` : 'Noch keine Sicherung erstellt.'),
        daysBetween(state.exported || state.firstUse, today()) >= 30 && h('p', { className: 'warn' }, 'Deine Daten liegen nur auf diesem Gerät. Zeit für eine neue Sicherung.'),
        h('button', { onclick: backup }, 'Sicherung speichern'), h('label', {}, 'Sicherung laden', file)),
      h('p', { className: 'soft' }, 'Bei Brustschmerz, Schwindel oder ungewohnter Atemnot sofort aufhören und ärztliche Hilfe holen.'),
      h('p', { className: 'soft' }, `21K-Journey, Version ${VERSION}`)];
  }
};
function backup() {
  state.exported = today(); save();
  const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' }));
  h('a', { href: url, download: `21k-journey-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000); render();
}
async function restore(e) {
  try {
    const d = { ...FRESH, ...JSON.parse(await e.target.files[0].text()) };
    if (!valid(d)) throw 0;
    if (confirm(`Sicherung mit ${d.log.length} Einheiten laden? Die jetzigen Daten werden ersetzt.`)) { state = d; storageBroken = false; save(); }
  } catch { alert('Diese Datei ist keine gültige Sicherung.'); }
  render();
}

// ---------- Einheit speichern ----------
function finish({ kind, title, seconds, meters, counts, resume, date = today() }) {
  const isBelt = kind === 'belt', form = $('f-form');
  const mins = h('input', { type: 'number', min: 1, max: 600, value: Math.max(1, Math.round(seconds / 60)), required: true });
  const dist = h('input', { type: 'number', min: 0, max: 300, step: .01, inputMode: 'decimal', value: meters ? Math.round(meters / 10) / 100 : '' });
  const when = h('input', { type: 'date', value: date, min: '2020-01-01', max: today(), required: true });
  const count = h('input', { type: 'checkbox', checked: counts });
  form.replaceChildren(...[h('h1', {}, title),
    isBelt ? h('p', {}, `${clock(seconds)} min, ${km(meters)}`) : h('label', {}, 'Dauer in Minuten', mins),
    !isBelt && h('label', {}, 'Datum', when),
    !isBelt && h('label', {}, 'Strecke in km, falls bekannt', dist),
    h('fieldset', {}, h('legend', {}, 'Wie war es?'), h('div', { className: 'feel' }, ...Object.entries(FEEL).map(([k, t]) => h('label', {}, h('input', { type: 'radio', name: 'feel', value: k, checked: k === 'ok' }), h('span', {}, t))))),
    h('label', { className: 'check' }, count, 'Für den Plan zählen'),
    h('div', { className: 'stack' }, h('button', { className: 'main', value: 'save' }, 'Speichern'),
      resume && h('button', { type: 'button', onclick: () => { $('finish').close('resume'); resume(); } }, 'Training fortsetzen'),
      h('button', { type: 'button', onclick: () => { if (!isBelt || confirm('Einheit wirklich verwerfen?')) $('finish').close('drop'); } }, isBelt ? 'Verwerfen' : 'Abbrechen'))].filter(Boolean));
  const dlg = $('finish');
  dlg.returnValue = '';
  dlg.oncancel = e => { if (isBelt) e.preventDefault(); };
  dlg.onclose = () => {
    if (dlg.returnValue === 'resume') return;
    if (dlg.returnValue === 'save') {
      state.log = addEntry(state.log, { date: isBelt ? date : when.value, cycle: count.checked ? state.cycle : null, kind, title, week: state.week, feel: form.elements.feel.value,
        seconds: isBelt ? Math.round(seconds) : mins.value * 60, meters: isBelt ? Math.round(meters) : Math.round(dist.value * 1000) });
      if (count.checked) kind === 'bike' ? state.bikes++ : state.runs++;
      save();
    }
    if (isBelt) { localStorage.removeItem(LIVE); closeTraining(); }
    render();
  };
  dlg.showModal();
}

// ---------- Hinweiston ----------
let audio = null;
function beep() {
  if (!state.sound) return;
  try {
    audio ??= new AudioContext(); audio.resume();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.frequency.value = 660; g.gain.setValueAtTime(.001, t); g.gain.exponentialRampToValueAtTime(.4, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + .35);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .4);
  } catch { /* ohne Ton weiter */ }
}

// ---------- Training am Laufband ----------
const belt = new Treadmill();
let ses = null, meta = null, lastTick = 0, lastSave = 0, wake = null, busy = false, reconnecting = false;

function tell(t, warn = false) { $('t-msg').textContent = t; $('t-msg').className = warn ? 'warn' : 'soft'; }
const active = () => !!ses && (ses.status === 'running' || ses.status === 'starting');

function openTraining(title, segments, counts, restored = null) {
  ses = restored ?? new Session(segments, state.maxSpeed);
  meta = { title, counts };
  $('t-title').textContent = title;
  $('training').hidden = false; $('main').inert = $('nav').inert = true;
  history.pushState({ training: true }, '');
  tell(belt.connected ? 'Clip anlegen und auf die seitlichen Trittflächen stellen. Dann das Band starten.' : 'Laufband einschalten und FitShow schließen.');
  draw();
}
function closeTraining() {
  $('main').inert = $('nav').inert = false;
  ses = null; wake?.release().catch(() => {}); wake = null;
  if (!$('training').hidden) { $('training').hidden = true; if (history.state?.training) history.back(); }
}
// Läuft mit eigener Uhr, weil sich das Laufband nicht genau jede Sekunde meldet
function drawSoon() {
  const box = $('t-soon');
  if (ses?.status !== 'running' || !belt.connected) { box.hidden = true; return; }
  const ch = ses.nextChange(), left = ch.seconds - (lastTick ? Math.min(2, (Date.now() - lastTick) / 1000) : 0);
  box.hidden = left > 30;
  const n = String(countdown(left)), text = `${n === '1' ? 'Sekunde' : 'Sekunden'}, dann ${ch.speed ? num(ch.speed) + '\u00a0km/h' : 'stoppt das Band'}`;
  if (!box.hidden && box.textContent !== n + text) box.replaceChildren(h('b', {}, n), h('span', {}, text));
}
setInterval(drawSoon, 200);
function draw() {
  if (!ses) return;
  const s = ses, seg = s.segment, next = s.segments[s.idx + 1], run = active(), on = belt.connected;
  $('t-speed').textContent = on ? num(belt.speed) : '–'; // ohne Verbindung ist das Tempo unbekannt
  $('t-target').textContent = s.hold !== null ? `Von Hand gewählt: ${num(s.hold)} km/h bis zum nächsten Abschnitt` : `Ziel gerade ${num(s.planned())} km/h`;
  drawSoon();
  $('t-seg').textContent = seg.name;
  $('t-segleft').textContent = 'noch ' + (seg.type === 'time' ? clock(s.segmentLeft()) : Math.ceil(s.segmentLeft()) + ' m');
  $('t-left').textContent = clock(s.secondsLeft()); $('t-done').textContent = clock(s.seconds); $('t-dist').textContent = km(s.meters);
  $('t-next').textContent = next ? `Danach: ${next.name}, ${num(s.clamp(next.from))}${next.to !== next.from ? ' bis ' + num(s.clamp(next.to)) : ''} km/h` : 'Letzter Abschnitt, danach stoppt das Band.';
  $('t-curve').innerHTML = curve(s.segments, s.doneSeconds());
  $('t-connect').hidden = on; $('t-connect').disabled = busy || reconnecting;
  $('t-connect').textContent = belt.device ? 'Neu verbinden' : 'Mit Laufband verbinden';
  $('t-start').hidden = !on || run || s.status === 'done';
  $('t-start').textContent = s.status === 'paused' ? 'Weiter' : 'Band starten';
  $('t-start').disabled = busy || !!belt.stopping || belt.speed > 0;
  $('t-run').hidden = !on || !run;
  $('t-minus').disabled = $('t-plus').disabled = s.status !== 'running';
  $('t-stop').hidden = !on && !s.seconds && !run;
  $('t-close').hidden = run || s.seconds > 0;
}
async function keepAwake() { try { if (active() && !document.hidden) wake = await navigator.wakeLock?.request('screen'); } catch { /* nicht verfügbar */ } }

$('t-connect').onclick = async () => {
  busy = true; draw(); tell('Suche Laufband …');
  try {
    if (belt.device) await belt.connect(); else await belt.choose();
    connectedAgain();
  } catch (e) {
    tell(e.name === 'NotFoundError' ? 'Kein Laufband ausgewählt. Ist Bluetooth an und FitShow überall geschlossen?' : connectHelp(e), true);
    if (e.name !== 'NotFoundError' && !ses?.seconds) belt.device = null;
  }
  busy = false; draw();
};
function connectHelp(e) {
  if (!belt.device) return e.message;
  const speaker = belt.device.name?.endsWith('-A') ? 'Dieser Eintrag ist vermutlich der Lautsprecher. Wähle den Namen ohne „-A“. Fehlt er, ist' : 'Vielleicht ist';
  return `${belt.name}: Verbindung fehlgeschlagen. ${speaker} das Laufband noch mit FitShow oder einem anderen Gerät verbunden. Trenne es dort und schalte das Laufband kurz aus und ein. (${e.message})`;
}
function connectedAgain() {
  lastTick = 0; ses?.resync();
  tell(active() ? 'Wieder verbunden.' : `Verbunden mit ${belt.name}. Clip anlegen und auf die seitlichen Trittflächen stellen.`);
}
$('t-start').onclick = async () => {
  if (!ses || belt.speed > 0) return;
  beep(); busy = true; ses.stopWanted = false; ses.start(); lastTick = 0; draw(); tell('Das Band läuft gleich an.');
  try { await belt.start(); }
  catch (e) { ses?.pause(); tell('Start fehlgeschlagen: ' + e.message, true); belt.stop(); }
  busy = false; keepAwake(); draw();
};
async function halt() {
  if (ses) ses.stopWanted = true;
  ses?.pause(); draw(); tell('Band wird gestoppt …');
  if (!belt.connected) { tell('Keine Verbindung. Läuft das Band noch, zieh den Sicherheitsclip!', true); return false; }
  const p = belt.stop(); draw();
  const ok = await p;
  ok ? tell('Band steht.') : tell('Das Band bestätigt den Stopp nicht. Läuft es noch, zieh den Sicherheitsclip!', true);
  draw(); return ok;
}
const enough = () => meta.counts && ses.doneSeconds() >= ses.totalSeconds() * .6;
function finishBelt() {
  if (!ses || $('finish').open) return;
  if (ses.seconds < 1) return;
  finish({ kind: 'belt', title: ses.status === 'done' ? 'Geschafft' : 'Training beendet', seconds: ses.seconds, meters: ses.meters,
    counts: enough(), resume: ses.status === 'done' ? null : () => { tell('Pause. Mit „Weiter“ läuft das Band wieder an.'); draw(); } });
}
$('t-pause').onclick = halt;
$('t-stop').onclick = async () => { if (await halt()) finishBelt(); else if (!belt.connected) finishBelt(); };
$('t-minus').onclick = () => nudge(-.2);
$('t-plus').onclick = () => nudge(.2);
$('t-close').onclick = closeTraining;
function nudge(d) { const v = ses?.nudge(d); if (v !== null && v !== undefined) sendSpeed(v); draw(); }
function sendSpeed(v) { belt.setSpeed(v).catch(e => tell('Tempo nicht übertragen: ' + e.message, true)); }

belt.addEventListener('data', () => {
  if (!ses) return;
  const now = Date.now(), dt = lastTick ? (now - lastTick) / 1000 : 0;
  lastTick = now;
  const was = ses.status, o = ses.tick(dt, belt.speed);
  if (was === 'starting' && ses.status === 'running') tell('Bandlauf gestartet.');
  // Nach einem Neustart der App kann das Band noch laufen
  if (ses.status === 'paused' && belt.speed > 0 && !belt.stopping && !ses.stopWanted) tell('Das Band läuft noch. Drücke STOPP, danach kannst du fortsetzen.', true);
  // Stopp gilt auch über einen Verbindungsabbruch hinweg
  if (ses.stopWanted && belt.speed > 0 && !belt.stopping) halt();
  if (o.send !== null) sendSpeed(o.send);
  if (o.warn) { beep(); navigator.vibrate?.(250); }
  if (o.segmentChanged) navigator.vibrate?.([200, 100, 200]);
  if (o.stopped) tell('Das Band wurde angehalten. Mit „Weiter“ läuft es wieder an.');
  if (now - lastSave > 5000 && ses.seconds) { lastSave = now; localStorage.setItem(LIVE, JSON.stringify({ title: meta.title, plan: meta.counts, counts: enough(), seconds: ses.seconds, meters: ses.meters, at: now, date: today(), session: ses.snapshot() })); }
  if (o.done) { navigator.vibrate?.(600); halt().then(finishBelt); }
  draw();
});
belt.addEventListener('refused', e => e.detail !== 8 && tell(`Das Laufband hat Befehl ${e.detail} abgelehnt.`, true));
belt.addEventListener('lost', async () => {
  if (!ses) return;
  const run = active();
  tell(run ? 'Verbindung verloren! Das Band kann weiterlaufen. Im Zweifel den Sicherheitsclip ziehen.' : 'Verbindung verloren.', run);
  if (run) navigator.vibrate?.([400, 150, 400, 150, 400]);
  reconnecting = true; draw();
  for (let i = 0; i < 6 && ses && !belt.connected; i++) {
    await new Promise(r => setTimeout(r, 1500));
    try { await belt.connect(); connectedAgain(); } catch { /* nächster Versuch */ }
  }
  reconnecting = false; draw();
});
setInterval(() => {
  if (active() && belt.connected && Date.now() - belt.lastData > 5000) tell('Das Laufband meldet sich nicht. Im Zweifel den Sicherheitsclip ziehen.', true);
}, 2000);

// ---------- Rahmen ----------
$('nav').onclick = e => { const v = e.target.closest('button')?.dataset.view; if (v && leaveEditor()) { view = v; render(); scrollTo(0, 0); } };
document.addEventListener('visibilitychange', keepAwake);
document.addEventListener('keydown', e => { if (e.code === 'Space' && active()) { e.preventDefault(); $('t-stop').click(); } }, true);
addEventListener('popstate', () => {
  if ($('training').hidden) return;
  if (active() || ses?.seconds) { history.pushState({ training: true }, ''); tell('Zum Verlassen erst STOPP drücken.', true); }
  else closeTraining();
});
addEventListener('beforeunload', e => { if (active() || (draft && dirty)) e.preventDefault(); });
render();
try {
  const l = JSON.parse(localStorage.getItem(LIVE));
  if (l && l.seconds >= 60) {
    // Fortsetzen nur, solange die Unterbrechung höchstens zwei Stunden her ist
    const again = Date.now() - l.at < 7.2e6 ? Session.restore(l.session, state.maxSpeed) : null;
    finish({ kind: 'belt', title: 'Unterbrochenes Training', seconds: l.seconds, meters: l.meters, counts: !!l.counts, date: l.date,
      resume: again && (() => openTraining(l.title, null, l.plan, again)) });
  } else localStorage.removeItem(LIVE);
} catch { localStorage.removeItem(LIVE); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('service-worker.js', { updateViaCache: 'none' }).catch(() => {});
