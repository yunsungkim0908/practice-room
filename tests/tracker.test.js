// Realistic playing replayed through the same press/release logic the app uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Tracker } from '../js/tracker.js';
import { parseNote, buildChord, midiOf } from '../js/theory.js';

const N = (s) => midiOf(parseNote(s));

// Drives a Tracker like a pair of hands: tracks which keys are down, records every verdict.
function player(ex, opts = {}) {
  const held = new Set((opts.held ?? []).map(N));
  const t = new Tracker(ex, { ...opts, held });
  const verdicts = [];
  return {
    t, verdicts,
    down(...names) { for (const s of names) { const m = N(s); if (held.has(m)) continue; held.add(m); const r = t.press(m); if (r && r.status !== 'pending') verdicts.push(`${s}:${r.status}`); } },
    up(...names) { for (const s of names) { held.delete(N(s)); t.release(N(s)); } },
    tap(...names) { for (const s of names) { this.down(s); this.up(s); } },
  };
}

test('melody: fixing a wrong note by playing the right one counts', () => {
  const ex = { check: 'sequence', answer: ['C4', 'D4', 'E4'].map(parseNote) };
  const p = player(ex);
  p.tap('C4', 'D#4');  // slip on note 2
  p.tap('D4', 'E4');   // correct it and carry on
  assert.deepEqual(p.verdicts, ['D#4:wrong', 'E4:right']);
});

test('phrase: fixing a melody note while the left hand keeps holding', () => {
  const ex = {
    check: 'steps', split: 60,
    steps: [
      { bar: 0, beat: 0, notes: ['C3', 'G3', 'E4'].map(parseNote) },
      { bar: 0, beat: 2, notes: [parseNote('D4')] },
      { bar: 1, beat: 0, notes: ['G2', 'D3', 'C4'].map(parseNote) },
    ],
  };
  const p = player(ex);
  p.down('C3', 'G3');  // left hand holds the bar
  p.tap('F4');         // slip
  p.tap('E4', 'D4');   // fix it, carry on, left hand still down
  p.up('C3', 'G3');
  p.down('G2', 'D3', 'C4');
  assert.deepEqual(p.verdicts, ['F4:wrong', 'C4:right']);
});

test('phrase: a bass note held over into the next bar counts', () => {
  const ex = {
    check: 'steps', split: 60,
    steps: [
      { bar: 0, beat: 0, notes: ['C2', 'G2', 'E4'].map(parseNote) },
      { bar: 1, beat: 0, notes: ['G2', 'D3', 'D4'].map(parseNote) },
      { bar: 1, beat: 2, notes: [parseNote('C4')] },
    ],
  };
  const p = player(ex);
  p.down('C2', 'G2'); p.tap('E4');
  p.up('C2'); p.down('D3'); p.tap('D4');  // G2 stays down: it's in both bars
  p.tap('C4');
  assert.deepEqual(p.verdicts, ['C4:right']);
});

test('chord: a brushed neighbour key is flagged, and the chord still counts once it is lifted', () => {
  const ex = { check: 'set', answer: buildChord(parseNote('C4'), 'maj') };
  const p = player(ex);
  p.down('C4', 'E4');
  p.tap('F4');         // brushed the neighbour key and let go
  p.down('G4');
  assert.deepEqual(p.verdicts, ['F4:wrong', 'G4:right']);
});

test('chord: after a miss, fixing one note while holding the others counts', () => {
  const ex = { check: 'set', answer: buildChord(parseNote('A3'), 'min') }; // A C E
  const p = player(ex);
  p.down('A3', 'C4', 'F4');   // wrong top note
  p.up('F4');
  p.down('E4');               // fix it, A and C still held
  assert.deepEqual(p.verdicts, ['F4:wrong', 'E4:right']);
});

test('interval: two notes played one after the other are judged', () => {
  const ex = { check: 'interval', answer: [parseNote('D4'), parseNote('B4')] };
  const p = player(ex);
  p.tap('D4', 'B4');
  assert.deepEqual(p.verdicts, ['B4:right']);
});

test('chord: keys still down from the last question are ignored until lifted', () => {
  const ex = { check: 'set', answer: buildChord(parseNote('A3'), 'min') };
  const p = player(ex, { held: ['C4', 'E4', 'G4'] });  // previous C major still held
  p.down('A3');                                       // G4 is stale, so this is not a miss
  p.up('C4', 'E4', 'G4');
  p.down('C4', 'E4');
  assert.deepEqual(p.verdicts, ['E4:right']);
});

test('chord: rolled, open voicing, and doubled notes all count', () => {
  const ex = { check: 'set', answer: buildChord(parseNote('C4'), 'maj', 1) }; // E G C
  for (const notes of [['E3', 'G3', 'C4'], ['E3', 'C4', 'G4'], ['E3', 'G3', 'C4', 'E4']]) {
    const p = player(ex);
    p.down(...notes);
    assert.equal(p.verdicts.at(-1), `${notes.at(-1)}:right`, notes.join(' '));
  }
});

test('interval: hunting for the second note, and playing it top-first', () => {
  const ex = { check: 'interval', answer: [parseNote('D4'), parseNote('B4')] };
  const p = player(ex);
  p.tap('D4', 'A4', 'B4');
  assert.deepEqual(p.verdicts, ['A4:wrong', 'B4:right']);
  const q = player(ex);
  q.tap('B4', 'D4');
  assert.deepEqual(q.verdicts, ['D4:right']);
});

test('melody: starting over from note 1 after a slip', () => {
  const ex = { check: 'sequence', answer: ['C4', 'D4', 'E4'].map(parseNote) };
  const p = player(ex);
  p.tap('C4', 'F4', 'C4', 'D4', 'E4');
  assert.deepEqual(p.verdicts, ['F4:wrong', 'E4:right']);
});

test('melody: repeated notes and any key', () => {
  const ex = { check: 'sequence', answer: ['G4', 'G4', 'E4'].map(parseNote) };
  const p = player(ex);
  p.tap('G4', 'G4', 'E4');
  assert.deepEqual(p.verdicts, ['E4:right']);
  const q = player(ex, { anyKey: true });
  q.tap('A4', 'A4', 'F#4');
  assert.deepEqual(q.verdicts, ['F#4:right']);
});

const phrase = {
  check: 'steps', split: 60,
  steps: [
    { bar: 0, beat: 0, notes: ['C3', 'G3', 'E4'].map(parseNote) },
    { bar: 0, beat: 2, notes: [parseNote('D4')] },
    { bar: 1, beat: 0, notes: ['G2', 'D3', 'B3'].map(parseNote) },
    { bar: 1, beat: 2, notes: [parseNote('C4')] },
  ],
};
phrase.split = 59; // B3 belongs to the right hand here

test('phrase: a quick right-hand tap released before the left hand lands', () => {
  const p = player(phrase);
  p.tap('E4'); p.down('C3', 'G3');
  p.tap('D4'); p.up('C3', 'G3');
  p.down('G2', 'D3'); p.tap('B3', 'C4');
  assert.deepEqual(p.verdicts, ['C4:right']);
  assert.equal(p.t.progress, 4);
});

test('phrase: wrong notes name the hand, and any key works', () => {
  const p = player(phrase);
  p.down('C3', 'A3');
  assert.equal(p.t.marks[0].ok, false);
  assert.deepEqual(p.verdicts, ['A3:wrong']);
  const q = player(phrase, { anyKey: true });
  q.down('D3', 'A3'); q.tap('F#4'); q.tap('E4'); q.up('D3', 'A3');
  q.down('A2', 'E3'); q.tap('C#4', 'D4');
  assert.deepEqual(q.verdicts, ['D4:right']);
});

test('reading is exact: the right note an octave off does not count', () => {
  const p = player({ ...phrase, exact: true });
  p.down('C3', 'G3'); p.tap('E5');
  assert.deepEqual(p.verdicts, ['E5:wrong']);
});

test('chord: notes lifted under the sustain pedal still count', () => {
  const ex = { check: 'set', answer: buildChord(parseNote('C4'), 'maj7') };
  const p = player(ex);
  p.t.setPedal(true);
  p.tap('C4', 'E4', 'G4', 'B4');   // rolled, fingers lifted, pedal holding the sound
  assert.deepEqual(p.verdicts, ['B4:right']);
  const q = player(ex);
  q.tap('C4', 'E4', 'G4', 'B4');   // no pedal: nothing is sounding together
  assert.deepEqual(q.verdicts, []);
});

test('two hands: either hand may be played in another octave, as long as the left hand is lowest', () => {
  const chord = { check: 'hands', lh: ['C3', 'G3'].map(parseNote), rh: ['E4', 'G4', 'B4'].map(parseNote), split: 62 };
  chord.answer = [...chord.lh, ...chord.rh];
  for (const [notes, want] of [
    [['C4', 'G4', 'B4', 'E5', 'G5'], 'right'],  // left hand up an octave, right hand above it
    [['C2', 'G2', 'E3', 'G3', 'B3'], 'right'],  // both hands down an octave
    [['C3', 'G3', 'E5', 'G5', 'B5'], 'right'],  // right hand up an octave
    [['G2', 'C3', 'E4', 'G4', 'B4'], 'wrong'],  // G in the bass
  ]) {
    const p = player(chord);
    p.down(...notes);
    assert.equal(p.verdicts.at(-1)?.split(':')[1], want, notes.join(' '));
  }
  const phraseUp = player(phrase);
  phraseUp.down('C4', 'G4', 'E5');               // the whole first step up an octave
  assert.equal(phraseUp.t.progress, 1);
  assert.deepEqual(phraseUp.verdicts, []);
  const read = player({ ...chord, exact: true });
  read.down('C4', 'G4', 'B4', 'E5', 'G5');
  assert.equal(read.verdicts.at(-1), 'G5:wrong');  // reading still wants the written octave
});

// Phrases where the same pitches come back.
const again = {
  check: 'steps', split: 60,
  steps: [
    { bar: 0, beat: 0, notes: ['C3', 'G3', 'E4'].map(parseNote) },
    { bar: 0, beat: 2, notes: [parseNote('D4')] },
    { bar: 1, beat: 0, notes: ['C3', 'G3', 'E4'].map(parseNote) }, // same chord and melody note again
    { bar: 1, beat: 2, notes: [parseNote('C4')] },
  ],
};

test('same notes again: struck again with the sustain pedal down', () => {
  const p = player(again);
  p.t.setPedal(true);
  p.tap('C3', 'G3', 'E4', 'D4');   // bar 1, everything ringing on the pedal
  p.tap('C3', 'G3', 'E4', 'C4');   // bar 2 played in full
  assert.deepEqual(p.verdicts, ['C4:right']);
});

test('same notes again: bass held over the bar, then struck again', () => {
  const p = player(again);
  p.down('C3', 'G3'); p.tap('E4', 'D4');
  p.tap('E4');                      // melody comes in a hair before the bass is re-struck
  p.up('C3', 'G3'); p.down('C3', 'G3');
  p.tap('C4');
  assert.deepEqual(p.verdicts, ['C4:right']);
});

test('same notes again: bass simply held through the repeated chord', () => {
  const p = player(again);
  p.down('C3', 'G3'); p.tap('E4', 'D4', 'E4', 'C4');
  assert.deepEqual(p.verdicts, ['C4:right']);
});

test('broken triads: a left-hand note held a little long, then struck again', () => {
  const tri = {
    check: 'steps', split: 0, exact: true,
    steps: [['C3', 'C4'], ['E3', 'E4'], ['G3', 'G4'], ['E3', 'E4'], ['D3', 'D4']]
      .map((ns, i) => ({ bar: 0, beat: i / 2, notes: ns.map(parseNote), split: 54 + (i === 1 || i === 3 ? 4 : i === 2 ? 7 : i === 4 ? 2 : 0) })),
  };
  const p = player(tri);
  p.tap('C3', 'C4');
  p.down('E3'); p.tap('E4');
  p.down('G3'); p.tap('G4');        // E3 still held under G3 (over-holding)
  p.tap('E4');                      // right hand first …
  p.up('E3'); p.down('E3');         // … then the left hand strikes E3 again
  p.up('G3', 'E3');
  p.tap('D3', 'D4');
  assert.deepEqual(p.verdicts, ['D4:right']);
});
