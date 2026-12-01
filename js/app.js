import * as audio from './audio.js';
import { connectMidi, enableSysex } from './midi.js';
import { renderStaff } from './staff.js';
import { createKeyboard } from './keyboard.js';
import { nameChord } from './chordname.js';
import { MODES, LEFT_HAND, KEYS, specsFor, pickSpec, makeExercise } from './exercises.js';
import { Tracker, SEQUENTIAL } from './tracker.js';
import { TECHNIQUE, KEY_RANGES, maxOctaves } from './technique.js';
import { chordFingering, lineFingering } from './fingering.js';
import { CHORDS, INTERVALS, INVERSION_NAMES, midiOf, noteName, parseNote, spellMidi } from './theory.js';

// ---------- persisted state ----------
const DEFAULTS = {
  mode: 'chords',
  chordQualities: ['maj', 'min', 'dim', 'aug', 'maj7', 'dom7', 'min7'],
  inversions: [0, 1, 2],
  intervals: ['m2', 'M2', 'm3', 'M3', 'P4', 'A4', 'P5', 'm6', 'M6', 'm7', 'M7', 'P8'],
  drillDirections: ['up'],
  earDirections: ['up', 'down'],
  scales: ['major'],
  melodyLength: 4,
  strict: false,
  showHint: true,
  echo: false,
  autoAdvance: false,  // go to the next item by itself when right (off: wait for Next)
  techScales: ['major', 'minor'],
  nameChords: true,
  anyKey: false,
  leftHand: ['root', 'fifth', 'octave'],
  handsMaterial: ['chords', 'phrases'],
  phraseBars: 2,
  majorKeys: [],      // empty: every key
  techKinds: ['scale', 'arpeggio', 'triads', 'chromatic'],
  techHands: 'both',
  techOctaves: 1,
  fingering: true,
  midiButtons: {},    // action -> { sig, label }: buttons on the MIDI keyboard
  sideTab: 'practice',
  keyRange: 61,       // the player's keyboard: 61 (C2 to C7) or 88 keys
  minorKeys: [],
};

const load = (key, fallback) => {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return { ...fallback }; }
};
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

const settings = load('pr-settings', DEFAULTS);
let stats = load('pr-stats', {});

// ---------- session state ----------
const ALL_MODES = { ...MODES, free: { label: 'Free play', ear: false } };
const state = {
  started: false,
  ex: null,
  phase: 'idle',      // idle | asking | right | revealed
  tracker: null,      // judges key presses for the current exercise
  marks: [],          // judged notes from the latest press
  held: new Set(),
  progress: 0,        // phrase steps completed
  viewPage: null,     // page of a long exercise you've flipped to (null: follow your playing)
  learning: null,     // action waiting for a MIDI button press
  pedal: false,       // sustain pedal down
  recorded: false,    // stats already counted for this exercise
  lastKey: null,
  session: { right: 0, total: 0, streak: 0, best: 0 },
  nextTimer: null,
};

const $ = (id) => document.getElementById(id);
// The on-screen keyboard matches the player's: 61 keys (C2 to C7) or 88.
let piano;
function buildPiano() {
  const [lo, hi] = KEY_RANGES[settings.keyRange] ?? KEY_RANGES[61];
  piano = createKeyboard($('piano'), { lo, hi, onPress: (m) => onNote(m, true, 0.8, 'screen'), onRelease: (m) => onNote(m, false, 0, 'screen') });
}
buildPiano();

// ---------- exercise flow ----------
function nextExercise() {
  clearTimeout(state.nextTimer);
  audio.stopPlayback();
  Object.assign(state, { tracker: null, marks: [], recorded: false, ex: null, progress: 0, viewPage: null });
  if (settings.mode === 'free') {
    state.phase = 'idle';
    render();
    return;
  }
  const specs = specsFor(settings.mode, settings);
  if (!specs.length) {
    state.phase = 'idle';
    render('Nothing is selected in the practice set. Pick at least one item on the right.');
    return;
  }
  const spec = pickSpec(specs, stats, state.lastKey);
  state.lastKey = spec.key;
  state.ex = makeExercise(settings.mode, spec, settings);
  state.tracker = newTracker();
  state.phase = 'asking';
  render();
  if (MODES[settings.mode].ear) setTimeout(() => audio.play(state.ex.playback), 250);
}

// Keys already down (say, the last answer still held) are ignored until they're lifted.
function newTracker() {
  const t = new Tracker(state.ex, { strict: settings.strict, anyKey: anyKeyNow(), held: state.held });
  t.setPedal(state.pedal);
  return t;
}

function record(ok) {
  if (state.recorded) return;
  state.recorded = true;
  const s = stats[state.ex.statKey] ?? { recent: [], seen: 0, right: 0 };
  s.recent = [...s.recent, ok].slice(-12);
  s.seen += 1;
  s.right += ok ? 1 : 0;
  stats[state.ex.statKey] = s;
  save('pr-stats', stats);
  state.session.total += 1;
  if (ok) {
    state.session.right += 1;
    state.session.streak += 1;
    state.session.best = Math.max(state.session.best, state.session.streak);
  } else {
    state.session.streak = 0;
  }
}

function succeed() {
  const firstTry = !state.recorded;
  record(true);
  state.phase = 'right';
  const msg = firstTry ? pick(['Right.', 'Yes, that’s it.', 'Correct.', 'Nailed it.']) : 'That’s it.';
  render(`${msg} ${state.ex.answerTitle}, ${lowerFirst(state.ex.answerDetail)}.` + (settings.autoAdvance ? '' : ' Press Next when you’re ready.'));
  if (MODES[settings.mode].ear && !SEQUENTIAL.includes(state.ex.check)) setTimeout(() => audio.play(state.ex.playback), 150);
  if (settings.autoAdvance) state.nextTimer = setTimeout(nextExercise, 1600);
}

function fail(res) {
  record(false);
  const ex = state.ex;
  let msg = 'Not quite. Try again.';
  if (ex.check === 'steps') {
    msg = `Bar ${res.step.bar + 1}, beat ${res.step.beat + 1}: the ${res.hand} hand is off. Play that note again.`;
  } else if (res.hands) {
    const { left, right } = res.hands;
    msg = !left && !right ? 'Both hands are off. Try again.'
      : !left ? 'Right hand is good. Check the left hand.' : 'Left hand is good. Check the right hand.';
  } else if (ex.check === 'sequence') {
    msg = `Note ${res.at + 1} was off. Play it again, or start over from the first note.`;
  } else if (rightNamesOnly(res)) {
    msg = ex.check === 'interval' ? 'Right notes, wrong distance. Check the octave.' : 'Right notes, wrong bass. Check the inversion.';
  }
  render(msg);
}

// Every note name was in the answer; only the voicing (bass, or interval span) was off.
function rightNamesOnly(res) {
  const ok = new Set([...state.ex.answer, ...(state.ex.optional ?? [])].map((n) => midiOf(n) % 12));
  return !settings.strict && res.marks.every((m) => ok.has(m.midi % 12));
}

function reveal() {
  if (!state.ex || state.phase !== 'asking') return;
  record(false);
  state.phase = 'revealed';
  Object.assign(state, { tracker: newTracker(), marks: [], progress: 0 });
  audio.play(state.ex.playback);
  render(`It was ${state.ex.answerTitle}, ${lowerFirst(state.ex.answerDetail)}. Play it to move on.`);
}

// ---------- input ----------
function onNote(m, on, velocity, source) {
  if (on) {
    if (state.held.has(m)) return;
    state.held.add(m);
    if (source !== 'midi' || settings.echo) audio.noteOn(m, velocity);
    if (state.started) answerNote(m);
  } else {
    state.held.delete(m);
    if (source !== 'midi' || settings.echo) audio.noteOff(m);
    state.tracker?.release(m);
  }
  render();
}

function answerNote(m) {
  const ex = state.ex;
  if (!ex || (state.phase !== 'asking' && state.phase !== 'revealed')) return;
  state.viewPage = null; // playing brings the staff back to where you are
  const res = state.tracker.press(m);
  state.marks = res.marks;
  state.progress = state.tracker.progress;
  if (res.status === 'right') {
    if (state.phase === 'revealed') {
      state.phase = 'right';
      render(settings.autoAdvance ? 'That’s it.' : 'That’s it. Press Next when you’re ready.');
      if (settings.autoAdvance) state.nextTimer = setTimeout(nextExercise, 1200);
    } else {
      succeed();
    }
  } else if (res.status === 'wrong') {
    if (state.phase === 'asking') fail(res);
    else render('Not that. The answer is on the staff.');
  }
}

const QWERTY = 'awsedftgyhujkolp;\'';
let qwertyBase = 60;
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (QWERTY.includes(k) && k.length === 1) {
    if (!e.repeat) onNote(qwertyBase + QWERTY.indexOf(k), true, 0.8, 'qwerty');
    e.preventDefault();
  } else if (k === 'z' || k === 'x') {
    qwertyBase = Math.max(36, Math.min(84, qwertyBase + (k === 'z' ? -12 : 12)));
    render(`Computer keys now start at C${qwertyBase / 12 - 1}.`);
  } else if (e.key === ' ') {
    e.preventDefault();
    if (!state.started) start(); else playCurrent();
  } else if (e.key === 'Enter') {
    if (e.target.closest('button')) return;
    e.preventDefault();
    if (!state.started) start(); else nextExercise();
  } else if (e.key === 'Backspace') {
    e.preventDefault();
    reveal();
  } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && state.pages > 1) {
    e.preventDefault();
    turnPage(e.key === 'ArrowLeft' ? -1 : 1);
  } else if (e.key === 'Escape' && state.learning) {
    state.learning = null;
    buildButtons();
  }
});
document.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (QWERTY.includes(k) && k.length === 1) onNote(qwertyBase + QWERTY.indexOf(k), false, 0, 'qwerty');
});

// ---------- MIDI keyboard buttons ----------
// Actions that can live on a button or pad of the MIDI keyboard, learned by pressing it.
const ACTIONS = {
  next: { label: 'Next (and Start)', key: 'Enter', run: () => (state.started ? nextExercise() : start()) },
  replay: { label: 'Replay / Hear it', key: 'Space', run: () => (state.started ? playCurrent() : start()) },
  reveal: { label: 'Show answer', key: '⌫', run: () => reveal() },
};

function onMidi(msg) {
  if (state.learning) {
    if (!msg.pressed) return;
    const action = state.learning;
    // One button does one thing: take it off any other action first.
    for (const [k, b] of Object.entries(settings.midiButtons)) if (b.sig === msg.sig) delete settings.midiButtons[k];
    settings.midiButtons[action] = { sig: msg.sig, label: msg.label };
    state.learning = null;
    save('pr-settings', settings);
    buildButtons();
    render(`${ACTIONS[action].label} is now on your keyboard's ${msg.label}.`);
    return;
  }
  const action = Object.entries(settings.midiButtons).find(([, b]) => b.sig === msg.sig)?.[0];
  if (action) {
    if (msg.pressed) ACTIONS[action].run(); // a button's release is swallowed, so it never sounds as a note
    return;
  }
  if (msg.kind === 'note') onNote(msg.number, msg.pressed, msg.value / 127, 'midi');
  else if (msg.kind === 'cc' && msg.number === 64) {
    state.pedal = msg.value >= 64;
    state.tracker?.setPedal(state.pedal);
  }
}

function buildButtons() {
  $('buttons').replaceChildren(...Object.entries(ACTIONS).map(([action, { label, key }]) => {
    const row = document.createElement('div');
    row.className = 'midi-button';
    const bound = settings.midiButtons[action];
    const learning = state.learning === action;
    row.innerHTML = '<span><strong></strong><small></small></span><button type="button" class="learn"></button>';
    row.querySelector('strong').textContent = label;
    row.querySelector('small').textContent = learning ? 'Press a button or pad on your keyboard… (Esc cancels)'
      : bound ? `On the ${bound.label}` : `Not set; ${key} on your computer keyboard`;
    const learn = row.querySelector('.learn');
    learn.textContent = learning ? 'Cancel' : 'Learn';
    learn.classList.toggle('active', learning);
    learn.addEventListener('click', () => {
      state.learning = learning ? null : action;
      buildButtons();
      // Some transport buttons only come through with system-exclusive access: ask for it now, when it's needed.
      if (state.learning) enableSysex();
    });
    if (bound && !learning) {
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'learn';
      clear.textContent = 'Clear';
      clear.addEventListener('click', () => {
        delete settings.midiButtons[action];
        save('pr-settings', settings);
        buildButtons();
        render();
      });
      row.appendChild(clear);
    }
    return row;
  }));
}

function playCurrent() {
  if (!state.ex) return;
  if (MODES[settings.mode].ear || state.phase !== 'asking') audio.play(state.ex.playback);
}

async function start() {
  if (state.started) return;
  state.started = true;
  audio.play([]); // unlocks audio inside this click or key press
  render('Loading the piano…');
  // Wait for the piano samples, but never more than a few seconds.
  await Promise.race([audio.ready(), new Promise((r) => setTimeout(r, 5000))]);
  nextExercise();
}

// ---------- rendering ----------
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Text with ♯ ♭ set in the music font, which draws them properly.
function setSymbol(el, text) {
  el.replaceChildren(...text.split(/([♯♭𝄪𝄫])/).filter(Boolean).map((part) => {
    if (!/[♯♭𝄪𝄫]/.test(part)) return document.createTextNode(part);
    return Object.assign(document.createElement('span'), { className: 'sym', textContent: part });
  }));
}
const lowerFirst = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s); // keeps note names like "F major"

function spellingContext() {
  const ex = state.ex;
  const ctx = ex && !anyKeyNow() ? [...ex.answer, ...(ex.optional ?? [])] : [];
  const flats = ctx.some((n) => n.acc < 0) || !ctx.some((n) => n.acc > 0);
  const preferred = (pc) => ctx.find((n) => midiOf(n) % 12 === pc) ?? null;
  return { ctx, preferred, spell: (m) => spellMidi(m, ctx, flats) };
}

// Listening modes with "any key" on: answers are checked by shape, not pitch.
const anyKeyNow = () => settings.anyKey && ALL_MODES[settings.mode].ear;

// What the held notes form, spelled to match the current exercise where possible.
function heldChord() {
  return state.held.size ? nameChord([...state.held], spellingContext().preferred) : null;
}

function staffColumns() {
  const ex = state.ex;
  let { spell } = spellingContext();
  // Free play and any-key answers have no fixed key, so spell from the chord being held.
  if (!ex || anyKeyNow()) {
    const tones = heldChord()?.tones;
    const fallback = spell;
    spell = (m) => (tones?.has(m % 12) ? spellMidi(m, [tones.get(m % 12)]) : fallback(m));
  }
  if (!ex) {
    const held = [...state.held].sort((a, b) => a - b);
    return { columns: held.length ? [{ notes: held.map((m) => ({ n: spell(m), cls: 'held' })) }] : [], carry: false };
  }
  if (ex.check === 'steps') return phraseColumns(ex, spell);
  return ex.check === 'sequence' ? melodyColumns(ex, spell) : chordColumns(ex, spell);
}

// Reading: the written phrase, turning green as you go. Listening: what you've played so far.
function phraseColumns(ex, spell) {
  const done = state.phase === 'right' ? ex.steps.length : state.progress;
  const missed = state.marks.some((x) => !x.ok);
  // Written notes (reading, technique, a revealed answer): a page of up to 16 steps, turning as you play.
  // Also once a phrase you were listening to is right: show it as written, with its fingering.
  if (state.phase === 'revealed' || ex.exact || (state.phase === 'right' && !anyKeyNow())) {
    // Page through long exercises 16 notes at a time. The view follows your playing unless you've paged
    // somewhere else with ‹ › (or ← →); playing a note brings it back.
    const PAGE = 16;
    const pages = Math.ceil(ex.steps.length / PAGE);
    const following = Math.min(Math.floor(done / PAGE), pages - 1);
    const viewing = Math.max(0, Math.min(pages - 1, state.viewPage ?? following));
    state.pages = pages;
    state.pageShown = viewing;
    const start = viewing * PAGE;
    const page = ex.steps.slice(start, start + PAGE);
    const cls = (i) => (state.phase === 'revealed' ? 'answer' : i < done ? 'right' : i === done && missed ? 'wrong' : 'given');
    const columns = page.map((st, k) => ({
      notes: st.notes.map((n) => ({ n, cls: cls(start + k), finger: settings.fingering ? n.finger : null, staff: n.staff })),
      bar: k > 0 && st.beat === 0,
    }));
    const pager = pages > 1 ? `Notes ${start + 1}–${start + page.length} of ${ex.steps.length}` : '';
    return { columns, carry: true, pager };
  }
  const columns = [];
  const played = state.tracker.playedSteps;
  for (let i = 0; i < done; i++) {
    columns.push({ notes: played[i].map((m) => ({ n: spell(m), cls: 'right' })), bar: i > 0 && ex.steps[i].beat === 0 });
  }
  if (state.phase !== 'right' && state.marks.length) {
    columns.push({ notes: state.marks.map((x) => ({ n: spell(x.midi), cls: x.ok ? 'held' : 'wrong' })), bar: done > 0 && ex.steps[done]?.beat === 0 });
  }
  if (!columns.length && settings.showHint && ex.hint !== null) columns.push({ notes: [{ n: ex.steps[0].notes[0], cls: 'given' }], label: 'Starts here' });
  return { columns, carry: true };
}

function melodyColumns(ex, spell) {
  // Suggested fingers along the line, for the answer and for a melody you've got right.
  const lineFingers = (midis) => (settings.fingering ? lineFingering(midis, Math.min(...midis) >= 55 ? 'right' : 'left') : []);
  if (state.phase === 'revealed') {
    const f = lineFingers(ex.answer.map(midiOf));
    return { columns: ex.answer.map((n, i) => ({ notes: [{ n, cls: 'answer', finger: f[i] }] })), carry: true };
  }
  const right = state.phase === 'right';
  // When right, show the answer as written unless it was played in another key.
  // Correct notes so far, then the slip (if the latest press was one).
  const missed = state.marks.filter((x) => !x.ok).map((x) => x.midi);
  const shown = right && !anyKeyNow() ? ex.answer.map(midiOf) : [...state.tracker.played, ...missed];
  const f = right ? lineFingers(shown) : [];
  const cols = shown.map((m, i) => ({
    notes: [{
      n: right && !anyKeyNow() ? ex.answer[i] : spell(m),
      cls: right ? 'right' : i >= state.tracker.played.length ? 'wrong' : 'held',
      finger: f[i],
    }],
  }));
  if (!cols.length && settings.showHint && ex.hint !== null) cols.push({ notes: [{ n: ex.answer[0], cls: 'given' }], label: 'Starts here' });
  return { columns: cols, carry: true };
}

// Suggested fingers for notes sounding together: one hand when they fit under it (the right hand from G3 up,
// else the left), otherwise split at the widest gap, left hand below and right hand above.
// Returns midi -> { finger, staff }: each hand's notes are written on its own staff, as printed music does.
function chordFingers(midis) {
  const sorted = [...new Set(midis)].sort((a, b) => a - b);
  const out = new Map();
  if (!settings.fingering || sorted.length < 2) return out;
  let cut = 0;
  let widest = 0;
  sorted.forEach((m, i) => { if (i && m - sorted[i - 1] > widest) { widest = m - sorted[i - 1]; cut = i; } });
  const split = (sorted.at(-1) - sorted[0] > 12 || sorted.length > 5) && widest >= 5;
  const groups = split ? [[sorted.slice(0, cut), 'left'], [sorted.slice(cut), 'right']] : [[sorted, sorted[0] >= 55 ? 'right' : 'left']];
  for (const [group, hand] of groups) {
    if (group.length === 1 && !split) continue;
    chordFingering(group, hand).forEach((f, i) => out.set(group[i], { finger: f, staff: hand === 'left' ? 'bass' : 'treble' }));
  }
  return out;
}

// Notes of a chord answer, with suggested fingers.
function fingered(midis, toNote, cls) {
  const fingers = chordFingers(midis);
  return midis.map((m) => ({ n: toNote(m), cls, finger: fingers.get(m)?.finger, staff: fingers.get(m)?.staff }));
}

function chordColumns(ex, spell) {
  const columns = [];
  const given = ex.given.length ? ex.given : (settings.showHint && ex.hint !== null ? [spell(ex.hint)] : []);
  const notesDown = state.held.size ? [...state.held] : state.marks.map((x) => x.midi);
  const playedCls = (m) => {
    const mark = state.marks.find((x) => x.midi === m);
    return mark && !mark.ok ? 'wrong' : 'held';
  };
  const answerMidis = ex.answer.map(midiOf);
  const answerNote = (m) => ex.answer[answerMidis.indexOf(m)];
  if (state.phase === 'right') {
    // What you played, with suggested fingers for it.
    columns.push({ notes: notesDown.length ? fingered(notesDown, spell, 'right') : fingered(answerMidis, answerNote, 'right'), label: 'You' });
  } else {
    const givenLabel = ex.check === 'hands' && ex.given.length ? 'Play this' : ex.given.length ? 'Given' : 'Starts here';
    if (given.length) columns.push({ notes: given.map((n) => ({ n, cls: 'given', finger: settings.fingering ? n.finger : null, staff: n.staff })), label: givenLabel });
    if (notesDown.length) columns.push({ notes: notesDown.map((m) => ({ n: spell(m), cls: playedCls(m) })), label: 'You' });
    if (state.phase === 'revealed') columns.push({ notes: fingered(answerMidis, answerNote, 'answer'), label: 'Answer' });
  }
  return { columns, carry: false };
}

function keyStates() {
  const states = new Map();
  const add = (m, c) => states.set(m, `${states.get(m) || ''} ${c}`.trim());
  const ex = state.ex;
  if (ex) {
    if (!ex.exact) ex.given.forEach((n) => add(midiOf(n), 'given')); // reading: the staff is the only clue
    if (settings.showHint && ex.hint !== null && state.phase === 'asking' && !ex.given.length) add(ex.hint, 'hint');
    if (state.phase === 'revealed') ex.answer.forEach((n) => add(midiOf(n), 'answer'));
  }
  for (const m of state.held) {
    const mark = state.marks.find((x) => x.midi === m);
    add(m, state.phase === 'right' ? 'right' : mark && !mark.ok ? 'wrong' : 'held');
  }
  return states;
}

function render(message) {
  const ex = state.ex;
  const mode = settings.mode;
  const ear = ALL_MODES[mode].ear;

  if (!state.started) {
    $('title').textContent = 'Ready when you are';
    $('subtitle').textContent = 'Press Start, then answer on your keyboard. Sound needs one click or key press to turn on.';
  } else if (mode === 'free') {
    $('title').textContent = 'Free play';
    $('subtitle').textContent = 'Play anything. The staff and the chord name follow your hands.';
  } else if (ex) {
    const solved = state.phase === 'right' || state.phase === 'revealed';
    setSymbol($('title'), ear && solved ? ex.answerTitle : ex.title);
    $('subtitle').textContent = ear && solved ? ex.answerDetail : ex.subtitle;
  }
  document.body.dataset.phase = state.phase;

  state.pages = 0;
  const { columns, carry, pager } = staffColumns();
  renderStaff($('staff'), columns, { carry, keySig: state.ex?.keySig ?? 0 });
  $('pager').hidden = !pager;
  $('page-label').textContent = pager ?? '';
  // Arrows on the staff's edges, each only when there's a page that way.
  $('page-prev').hidden = !state.pages || state.pageShown <= 0;
  $('page-next').hidden = !state.pages || state.pageShown >= state.pages - 1;
  $('staff').parentElement.classList.toggle('paged', state.pages > 1); // room beside the staff for the arrows
  piano.paint(keyStates());

  // Live chord name for whatever is held down.
  const named = settings.nameChords ? heldChord() : null;
  $('readout').classList.toggle('empty', !named);
  setSymbol($('readout-chord'), named ? named.symbol : (settings.nameChords ? 'Hold some notes' : 'Chord names are off'));
  $('readout-alts').textContent = named
    ? [named.alternatives.length ? `or ${named.alternatives.join(', ')}` : '', named.detail].filter(Boolean).join('. ')
    : '';

  if (message !== undefined) $('feedback').textContent = message;
  else if (state.phase === 'asking' && !state.marks.length) $('feedback').textContent = ear ? 'Listen, then play it back.' : '';

  $('btn-start').hidden = state.started;
  $('btn-play').hidden = !state.started || !ex;
  $('btn-play').firstChild.textContent = ear ? 'Replay ' : 'Hear it ';
  $('btn-play').disabled = !ear && state.phase === 'asking';
  $('btn-reveal').hidden = !state.started || !ex;
  $('btn-reveal').disabled = state.phase !== 'asking';
  $('btn-next').hidden = !state.started || mode === 'free';
  $('btn-next').firstChild.textContent = state.phase === 'asking' ? 'Skip ' : 'Next ';
  // Show the learned MIDI button (or the computer key) on each control.
  for (const [id, action] of [['btn-play', 'replay'], ['btn-reveal', 'reveal'], ['btn-next', 'next']]) {
    $(id).querySelector('kbd').textContent = settings.midiButtons[action]?.label ?? ACTIONS[action].key;
  }

  renderSession();
}

function renderSession() {
  const s = state.session;
  $('session').textContent = s.total
    ? `${s.right} of ${s.total} right first time, streak ${s.streak} (best ${s.best})`
    : '';
  const specs = specsFor(settings.mode, settings);
  const weak = specs
    .map((sp) => ({ sp, st: stats[sp.key] }))
    .filter((x) => x.st && x.st.recent.length >= 2)
    .map((x) => ({ ...x, acc: x.st.recent.filter(Boolean).length / x.st.recent.length }))
    .filter((x) => x.acc < 1)
    .sort((a, b) => a.acc - b.acc)
    .slice(0, 5);
  $('weak').replaceChildren(...(weak.length ? weak.map(({ sp, acc }) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="weak-label"></span><span class="bar"><span style="width:${Math.round(acc * 100)}%"></span></span><span class="pct">${Math.round(acc * 100)}%</span>`;
    li.querySelector('.weak-label').textContent = sp.label;
    return li;
  }) : [Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Anything you miss shows up here, and comes up more often.' })]));
}

// ---------- settings UI ----------
// all: adds an "All" chip that stands for an empty selection (and lets the selection be emptied).
// fold: shows the group folded up behind its title and a count of what's selected.
const openGroups = new Set();
const seenGroups = new Set();
function chipGroup(title, items, key, { single = false, all = false, fold = false } = {}) {
  const wrap = document.createElement('fieldset');
  wrap.className = 'chips';
  wrap.innerHTML = `<legend>${title}</legend>`;
  if (fold) {
    const picked = items.filter(([v]) => settings[key].includes(v)).length;
    const details = document.createElement('details');
    details.className = 'chip-fold';
    if (!seenGroups.has(title)) { // first time: open the groups that have something selected
      seenGroups.add(title);
      if (picked) openGroups.add(title);
    }
    details.open = openGroups.has(title);
    details.innerHTML = '<summary><span class="fold-title"></span><span class="fold-count"></span></summary>';
    details.querySelector('.fold-title').textContent = title;
    details.querySelector('.fold-count').textContent = picked ? `${picked} of ${items.length}` : 'none';
    details.addEventListener('toggle', () => { if (details.open) openGroups.add(title); else openGroups.delete(title); });
    wrap.querySelector('legend').remove();
    details.appendChild(wrap);
    // Build the chips into the fieldset, then hand back the folding wrapper.
    chipButtons(wrap, items, key, { single, all });
    return details;
  }
  chipButtons(wrap, items, key, { single, all });
  return wrap;
}

function chipButtons(wrap, items, key, { single, all }) {
  if (all) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'All';
    b.setAttribute('aria-pressed', settings[key].length === 0);
    b.addEventListener('click', () => changed(key, []));
    wrap.appendChild(b);
  }
  for (const [value, label] of items) {
    const b = document.createElement('button');
    b.type = 'button';
    setSymbol(b, String(label));
    const on = () => (single ? settings[key] === value : settings[key].includes(value));
    b.setAttribute('aria-pressed', on());
    b.addEventListener('click', () => {
      if (single) return changed(key, value);
      if (!on()) return changed(key, [...settings[key], value]);
      if (settings[key].length === 1 && !all) return flash('Keep at least one selected.');
      changed(key, settings[key].filter((v) => v !== value));
    });
    wrap.appendChild(b);
  }
}

function changed(key, value) {
  settings[key] = value;
  save('pr-settings', settings);
  if (key === 'keyRange') { buildPiano(); buildOptions(); }
  buildPool();
  if (state.started) nextExercise(); else render();
}

// Key pickers for the scales in use (harmonic and melodic minor share the minor keys); nothing picked = every key.
function keyGroups(pool, scales = settings.scales) {
  for (const scale of [...new Set(scales.map((x) => (x === 'major' ? 'major' : 'minor')))]) {
    const label = (k) => noteName(parseNote(k)) + (scale === 'minor' ? 'm' : '');
    pool.appendChild(chipGroup(`${scale[0].toUpperCase() + scale.slice(1)} keys`, KEYS[scale].map((k) => [k, label(k)]), `${scale}Keys`, { all: true }));
  }
}

function flash(msg) { $('feedback').textContent = msg; }

function buildPool() {
  const pool = $('pool');
  pool.replaceChildren();
  const mode = settings.mode;
  showTab(settings.sideTab);
  const hands = mode === 'ear-hands' || mode === 'read-hands';
  if (mode === 'chords' || mode === 'ear-chords' || hands) {
    const groups = {};
    for (const [q, c] of Object.entries(CHORDS)) (groups[c.group] ??= []).push([q, c.symbol ? `C${c.symbol}` : 'C']);
    for (const [g, items] of Object.entries(groups)) pool.appendChild(chipGroup(g, items, 'chordQualities', { fold: true }));
    const note = document.createElement('p');
    note.className = 'pool-note';
    if (hands) {
      pool.prepend(chipGroup('Play', [['phrases', 'Melodies over a bass'], ['chords', 'Single chords']], 'handsMaterial'));
      if (settings.handsMaterial.includes('phrases')) {
        pool.appendChild(chipGroup('Melody scale', [['major', 'Major'], ['minor', 'Minor']], 'scales'));
        keyGroups(pool);
        pool.appendChild(chipGroup('Melody length', [[2, '2 bars'], [4, '4 bars']], 'phraseBars', { single: true }));
      }
      pool.appendChild(chipGroup('Left hand', Object.entries(LEFT_HAND).map(([k, v]) => [k, v[0].toUpperCase() + v.slice(1)]), 'leftHand'));
      note.textContent = 'Chord types apply to single chords. Melodies follow common progressions (I IV V I and friends) with the left hand on each downbeat. Root and 7th applies to single 7th chords only.';
    } else {
      pool.appendChild(chipGroup('Inversions', INVERSION_NAMES.map((n, i) => [i, i ? n.replace(' inversion', '') : 'Root']), 'inversions'));
      note.textContent = 'Extended and added-note chords are always in root position. Their 5th (and a 13th chord’s 9th) is optional.';
    }
    pool.appendChild(note);
  } else if (mode === 'intervals' || mode === 'ear-intervals') {
    pool.appendChild(chipGroup('Intervals', Object.keys(INTERVALS).filter((k) => INTERVALS[k].semis > 0 && INTERVALS[k].semis <= 12 && !['d5', 'A5', 'd7'].includes(k))
      .map((k) => [k, k === 'A4' ? 'Tritone' : k]), 'intervals'));
    if (mode === 'intervals') pool.appendChild(chipGroup('Direction', [['up', 'Above'], ['down', 'Below']], 'drillDirections'));
    else pool.appendChild(chipGroup('How it’s played', [['up', 'Rising'], ['down', 'Falling'], ['harmonic', 'Together']], 'earDirections'));
  } else if (mode === 'technique') {
    pool.appendChild(chipGroup('Exercise', Object.entries(TECHNIQUE).map(([k, v]) => [k, v[0].toUpperCase() + v.slice(1)]), 'techKinds'));
    pool.appendChild(chipGroup('Scale', [['major', 'Major'], ['minor', 'Harmonic minor'], ['melodic', 'Melodic minor']], 'techScales'));
    keyGroups(pool, settings.techScales);
    pool.appendChild(chipGroup('Hands', [['both', 'Together'], ['right', 'Right'], ['left', 'Left']], 'techHands', { single: true }));
    const most = maxOctaves(settings);
    if (settings.techOctaves > most) settings.techOctaves = most;
    pool.appendChild(chipGroup('Range', [1, 2, 3, 4].slice(0, most).map((n) => [n, `${n} octave${n > 1 ? 's' : ''}`]), 'techOctaves', { single: true }));
    if (most < 4) {
      pool.appendChild(Object.assign(document.createElement('p'), {
        className: 'pool-note',
        textContent: 'Four octaves with both hands needs more keys than C2 to C7. Practise one hand at a time for four octaves, or set an 88-key keyboard in Options.',
      }));
    }
  } else if (mode === 'ear-melody') {
    pool.appendChild(chipGroup('Scale', [['major', 'Major'], ['minor', 'Minor']], 'scales'));
    keyGroups(pool);
    pool.appendChild(chipGroup('Length', [3, 4, 5, 6, 8].map((n) => [n, `${n} notes`]), 'melodyLength', { single: true }));
  }
}

function buildOptions() {
  const opts = [
    ['strict', 'Exact octave', 'Count it only if every pitch matches, not just the note names.'],
    ['anyKey', 'Any key when listening', 'Play back what you hear from any note. Only the shape has to match, and no starting note is shown.', true],
    ['showHint', 'Show the starting note', 'In listening modes, mark the first or lowest note.', true],
    ['fingering', 'Show fingering', 'Suggested fingers on written music, and on every answer once you’ve played it or asked for it.'],
    ['nameChords', 'Name what I play', 'Show the chord name for the notes you hold.'],
    ['autoAdvance', 'Move on when right', 'Go to the next item by itself. Off: stay on the answer until you press Next.'],
    ['echo', 'Play my MIDI keyboard through the app', 'Turn on if your keyboard has no speakers of its own.'],
  ];
  const size = chipGroup('My keyboard', [[61, '61 keys (C2 to C7)'], [88, '88 keys']], 'keyRange', { single: true });
  $('options').replaceChildren(size, ...opts.map(([key, label, help, remake]) => {
    const row = document.createElement('label');
    row.className = 'toggle';
    row.innerHTML = `<input type="checkbox"><span><strong></strong><small></small></span>`;
    row.querySelector('strong').textContent = label;
    row.querySelector('small').textContent = help;
    const input = row.querySelector('input');
    input.checked = settings[key];
    input.addEventListener('change', () => {
      settings[key] = input.checked;
      save('pr-settings', settings);
      if (key === 'strict' && state.tracker) state.tracker.strict = settings.strict || !!state.ex.exact;
      // Options that change the question itself start a fresh one.
      if (remake && state.started && ALL_MODES[settings.mode].ear) nextExercise(); else render();
    });
    return row;
  }));
}

// The mode bar, grouped by what you do: play from a prompt, play back what you hear, read, or drill technique.
const MODE_GROUPS = [
  ['Play', [['chords', 'Chords'], ['intervals', 'Intervals']]],
  ['Hear', [['ear-intervals', 'Intervals'], ['ear-chords', 'Chords'], ['ear-melody', 'Melodies'], ['ear-hands', 'Both hands']]],
  ['Read', [['read-hands', 'Both hands']]],
  ['', [['technique', 'Technique'], ['free', 'Free play']]],
];

function buildModes() {
  $('modes').replaceChildren(...MODE_GROUPS.map(([group, modes]) => {
    const wrap = document.createElement('div');
    wrap.className = 'mode-group';
    if (group) wrap.appendChild(Object.assign(document.createElement('span'), { className: 'mode-group-label', textContent: group }));
    for (const [key, label] of modes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.setAttribute('aria-pressed', settings.mode === key);
      b.addEventListener('click', () => {
        settings.mode = key;
        save('pr-settings', settings);
        buildModes();
        buildPool();
        if (state.started) nextExercise(); else render();
      });
      wrap.appendChild(b);
    }
    return wrap;
  }));
}

// Side panel tabs; the last one used is remembered.
function showTab(name) {
  const free = settings.mode === 'free';
  if (free && name === 'practice') name = 'options';
  settings.sideTab = name;
  save('pr-settings', settings);
  document.querySelectorAll('.tabs [role=tab]').forEach((b) => {
    b.setAttribute('aria-selected', b.dataset.tab === name);
    b.hidden = free && b.dataset.tab === 'practice';
  });
  document.querySelectorAll('.tab-panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
}
document.querySelectorAll('.tabs [role=tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function turnPage(step) {
  state.viewPage = Math.max(0, Math.min(state.pages - 1, (state.pageShown ?? 0) + step));
  render();
}
$('page-prev').addEventListener('click', () => turnPage(-1));
$('page-next').addEventListener('click', () => turnPage(1));

$('btn-start').addEventListener('click', start);
$('btn-play').addEventListener('click', playCurrent);
$('btn-reveal').addEventListener('click', reveal);
$('btn-next').addEventListener('click', nextExercise);

// Plain MIDI access, unless a transport button that needs system-exclusive access was learned before
// (Chrome remembers that permission, so asking again doesn't prompt).
connectMidi(onMidi, ({ ok, text }) => {
  $('midi-status').classList.toggle('ok', ok);
  $('midi-status').querySelector('.text').textContent = text;
}, { sysex: Object.values(settings.midiButtons).some((b) => b.sig.includes('|mmc|')) });

if (!ALL_MODES[settings.mode]) settings.mode = 'chords';
buildModes();
buildPool();
buildOptions();
buildButtons();
render();
document.fonts?.ready.then(() => render()); // clefs are measured once the music font is in

// Dev aid for screenshots: ?sim=48,52,58 (or ?sim=answer) holds those notes; &reveal shows the answer.
const params = new URLSearchParams(location.search);
if (params.has('mode') && ALL_MODES[params.get('mode')]) { settings.mode = params.get('mode'); buildModes(); buildPool(); }
if (params.has('anyKey')) settings.anyKey = true; // not saved
if (params.has('oct')) settings.techOctaves = Number(params.get('oct'));
if (params.has('tech')) settings.techKinds = [params.get('tech')];
if (params.has('scale')) settings.techScales = [params.get('scale')];
if (params.has('phrase')) Object.assign(settings, { handsMaterial: ['phrases'], phraseBars: Number(params.get('phrase')) || 4 });
if (params.has('sim') || params.has('reveal')) {
  state.started = true;
  nextExercise();
  if (params.has('reveal')) reveal();
  // ?sim=answer:N plays only the first N steps of a phrase or technique exercise.
  const [simKind, simSteps] = (params.get('sim') || '').split(':');
  if (simSteps && state.ex?.steps) state.ex = { ...state.ex, answer: state.ex.steps.slice(0, Number(simSteps)).flatMap((st) => st.notes) };
  const sim = simKind === 'answer' ? (state.ex?.answer ?? []).map(midiOf) : (params.get('sim') || '').split(',').filter(Boolean).map(Number);
  // Melodic answers are tapped so repeated notes count; chords (and any listed notes) are held.
  const tap = simKind === 'answer' && (SEQUENTIAL.includes(state.ex?.check) || state.ex?.check === 'interval');
  sim.forEach((m) => { onNote(m, true, 0.8, 'midi'); if (tap) onNote(m, false, 0, 'midi'); });
}

// A handle for poking at the app from the browser console (and for testing MIDI input without hardware).
window.practiceRoom = { onMidi, state, settings };
