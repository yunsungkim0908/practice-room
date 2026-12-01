// Grading edge cases found by auditing the tracker: realistic playing that should be judged fairly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Tracker } from '../js/tracker.js';
import { parseNote, midiOf } from '../js/theory.js';

const N = (s) => midiOf(parseNote(s));
function player(ex, opts = {}) {
  const t = new Tracker(ex, opts);
  const verdicts = [];
  return {
    t, verdicts,
    down(...ns) { for (const s of ns) { const r = t.press(N(s)); if (r && r.status !== 'pending') verdicts.push(`${s}:${r.status}`); } },
    up(...ns) { for (const s of ns) t.release(N(s)); },
    tap(...ns) { for (const s of ns) { this.down(s); this.up(s); } },
  };
}

const handsChord = { check: 'hands', lh: [parseNote('C3')], rh: ['E4', 'G4', 'C5'].map(parseNote), split: 55 };
handsChord.answer = [...handsChord.lh, ...handsChord.rh];

test('two-hand chord: left hand doubled in octaves is never marked wrong', () => {
  const p = player(handsChord);
  p.down('C2', 'C3', 'E4', 'G4', 'C5');
  // C2 | C3 E4 G4 is already a C chord across two hands, so it may count before C5; it must not say wrong.
  assert.ok(p.verdicts.length && p.verdicts.every((v) => v.endsWith(':right')), p.verdicts.join(' '));
});

test('two-hand chord: wrong bass or a stray note is still caught', () => {
  const bass = player(handsChord);
  bass.down('E3', 'E4', 'G4', 'C5');
  assert.equal(bass.verdicts.at(-1), 'C5:wrong');
  const stray = player(handsChord);
  stray.down('C3', 'E4', 'G4', 'B4');
  assert.equal(stray.verdicts.at(-1), 'B4:wrong');
});

test('two-hand chord: right hand first, left hand last', () => {
  const p = player(handsChord);
  p.down('E4', 'G4', 'C5', 'C3');
  assert.deepEqual(p.verdicts, ['C3:right']);
});

const melody = { check: 'sequence', answer: ['C4', 'D4', 'E4'].map(parseNote) };

test('any key: a slip on the very first note can be recovered by starting again', () => {
  const p = player(melody, { anyKey: true });
  p.tap('F4');              // slipped onto F, which sets the key
  p.tap('C4', 'D4', 'E4');  // starts over on C: C D E is the right shape
  assert.deepEqual(p.verdicts, ['C4:wrong', 'E4:right']);
});

const phrase = {
  check: 'steps', split: 60,
  steps: [
    { bar: 0, beat: 0, notes: ['C3', 'E4'].map(parseNote) },
    { bar: 0, beat: 1, notes: [parseNote('D4')] },
    { bar: 0, beat: 2, notes: [parseNote('E4')] },
    { bar: 1, beat: 0, notes: ['G2', 'D4'].map(parseNote) },
    { bar: 1, beat: 2, notes: [parseNote('C4')] },
  ],
};

test('phrase: re-striking the bar’s bass under the melody is not a wrong note', () => {
  const p = player(phrase);
  p.tap('C3', 'E4', 'D4');
  p.tap('C3');              // bass re-struck on beat 3
  p.tap('E4', 'G2', 'D4', 'C4');
  assert.deepEqual(p.verdicts, ['C4:right']);
});

test('phrase in any key: a slip on the first chord can be recovered', () => {
  const p = player(phrase, { anyKey: true });
  p.tap('D3', 'G4');        // wrong shape for the first step (a 4th + an octave above, not a 10th)
  p.tap('D3', 'F#4', 'E4', 'F#4', 'A2', 'E4', 'D4');
  assert.ok(p.verdicts.at(-1) === 'D4:right', p.verdicts.join(' '));
});

test('chord: a wrong note left ringing on the pedal is reported, and lifting the pedal clears it', () => {
  const ex = { check: 'set', answer: ['C4', 'E4', 'G4'].map(parseNote) };
  const p = player(ex);
  p.t.setPedal(true);
  p.tap('F4');              // slip, still ringing
  p.down('C4', 'E4', 'G4');
  assert.equal(p.verdicts.at(-1), 'G4:wrong');
  p.up('C4', 'E4', 'G4');
  p.t.setPedal(false);      // clear the pedal
  p.down('C4', 'E4', 'G4');
  assert.equal(p.verdicts.at(-1), 'G4:right');
});

test('phrase: a melody note with the same name as the bass (F♯2 F♯3 under F♯4) needs all three', () => {
  const ex = {
    check: 'steps', split: 60,
    steps: [
      { bar: 0, beat: 0, notes: ['F#2', 'F#3', 'F#4'].map(parseNote) },
      { bar: 0, beat: 2, notes: [parseNote('G#4')] },
    ],
  };
  const p = player(ex);
  p.tap('F#2', 'F#3', 'F#4', 'G#4');
  assert.deepEqual(p.verdicts, ['G#4:right']);
});

// Every mode: generated exercises, played exactly as written (chords held, everything else tapped in order),
// must be accepted, with no "wrong" on the way.
test('sweep: every mode accepts its own answers, played as written', async () => {
  const { MODES, specsFor, makeExercise } = await import('../js/exercises.js');
  const { CHORDS } = await import('../js/theory.js');
  const settings = {
    chordQualities: Object.keys(CHORDS), inversions: [0, 1, 2, 3],
    intervals: ['m2', 'M2', 'm3', 'M3', 'P4', 'A4', 'P5', 'm6', 'M6', 'm7', 'M7', 'P8'],
    drillDirections: ['up', 'down'], earDirections: ['up', 'down', 'harmonic'],
    scales: ['major', 'minor'], techScales: ['major', 'minor', 'melodic'], melodyLength: 6, showHint: true,
    leftHand: ['root', 'fifth', 'octave', 'shell'], handsMaterial: ['chords', 'phrases'], phraseBars: 4,
    techKinds: ['scale', 'arpeggio', 'triads', 'chromatic'], techHands: 'both', techOctaves: 2, keyRange: 61,
    majorKeys: [], minorKeys: [],
  };
  let runs = 0;
  for (const anyKey of [false, true]) {
    for (const mode of Object.keys(MODES)) {
      for (const spec of specsFor(mode, settings)) {
        for (let i = 0; i < 6; i++) {
          const ex = makeExercise(mode, spec, { ...settings, anyKey });
          const useAnyKey = anyKey && MODES[mode].ear;
          const t = new Tracker(ex, { anyKey: useAnyKey });
          const shift = useAnyKey ? 3 : 0; // in any key, play it a minor third higher
          const verdicts = [];
          const press = (m) => { const r = t.press(m + shift); if (r.status !== 'pending') verdicts.push(r.status); };
          if (ex.check === 'steps') {
            for (const st of ex.steps) for (const n of st.notes) { press(midiOf(n)); t.release(midiOf(n) + shift); }
          } else if (ex.check === 'sequence' || ex.check === 'interval') {
            for (const n of ex.answer) { press(midiOf(n)); t.release(midiOf(n) + shift); }
          } else {
            for (const n of ex.answer) press(midiOf(n)); // chords: held together
          }
          runs += 1;
          assert.ok(!verdicts.includes('wrong') && verdicts.includes('right'), `${spec.key}${useAnyKey ? ' (any key)' : ''}: ${verdicts.join(' ')}`);
        }
      }
    }
  }
  assert.ok(runs > 1000);
});
