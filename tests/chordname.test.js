import test from 'node:test';
import assert from 'node:assert/strict';
import { nameChord } from '../js/chordname.js';
import { noteName, parseNote } from '../js/theory.js';

const N = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
// Notes are stacked upward from octave 3 so the first one is the bass.
function chord(names) {
  let last = -1;
  return names.split(' ').map((n) => { let m = 48 + N[n]; while (m <= last) m += 12; last = m; return m; });
}
const name = (s) => nameChord(chord(s)).symbol;

const cases = {
  'C E G': 'C', 'E G C': 'C/E', 'G C E': 'C/G', 'A C E': 'Am', 'B D F': 'B°', 'C E Ab': 'C+',
  'C F G': 'Csus4', 'C D G': 'Csus2',
  'C E G B': 'Cmaj7', 'C E G Bb': 'C7', 'A C E G': 'Am7', 'C Eb Gb Bb': 'Cm7♭5', 'C Eb Gb A': 'C°7',
  'C Eb G B': 'Cm(maj7)', 'C F G Bb': 'C7sus4', 'C E Ab Bb': 'C7♯5', 'Bb C E G': 'C7/B♭',
  'C E G A': 'C6', 'A C E G B': 'Am9', 'C Eb G A': 'Cm6', 'C E G D': 'Cadd9', 'C E A D': 'C6/9',
  'C E G Bb D': 'C9', 'C E Bb D': 'C9', 'C E B D': 'Cmaj9', 'C Eb Bb D': 'Cm9', 'C F Bb D': 'C9sus4',
  'C Eb Bb D F': 'Cm11', 'C E Bb D A': 'C13', 'C E Bb A': 'C13', 'C Eb Bb D A': 'Cm13', 'C E B D A': 'Cmaj13',
  'C E Bb Db': 'C7♭9', 'C E Bb Eb': 'C7♯9', 'C E Bb D Gb': 'C9♯11', 'C E G Bb Ab': 'C7♭13',
  'C E Bb D Gb A': 'C13♯11', 'C E B Gb': 'Cmaj7♯11', 'C E Bb Db Eb': 'C7(♭9,♯9)', 'C E G Bb Db Ab': 'C7(♭9,♭13)', 'C E Bb Db Ab': 'C7(♯5,♭9)', 'Bb Db E Ab C': 'B♭m7♭5(9)',
};

test('names common and extended chords', () => {
  for (const [notes, expected] of Object.entries(cases)) assert.equal(name(notes), expected, notes);
});

test('two-note shapes and single notes', () => {
  assert.equal(nameChord([48, 55]).symbol, 'C5');
  assert.equal(nameChord([48, 52]).detail, 'major 3rd');
  assert.equal(nameChord([24, 31, 36]).symbol, 'C5');        // C G C: still a power chord
  assert.equal(nameChord([52, 60]).detail, 'minor 6th');     // E below C
  assert.equal(nameChord([60, 64, 72]).detail, 'major 3rd'); // doubled root doesn't change the interval
  assert.equal(nameChord([60]).symbol, 'C');
  assert.equal(nameChord([]), null);
});

test('uses the caller spelling', () => {
  assert.equal(nameChord([49, 53, 56], (pc) => (pc === 1 ? parseNote('C#') : null)).symbol, 'C♯');
  assert.equal(nameChord([49, 53, 56]).symbol, 'D♭');
});

test('spells chord tones by function', () => {
  const spelled = (s) => { const r = nameChord(chord(s)); return [...r.tones.values()].map((n) => noteName(n)).sort().join(' '); };
  assert.equal(spelled('C E Bb D Gb A'), 'A B♭ C D E F♯');  // ♯11, not G♭
  assert.equal(spelled('C E Bb Eb'), 'B♭ C D♯ E');          // ♯9, not E♭
  assert.equal(spelled('Ab C Eb'), 'A♭ C E♭');
  assert.equal(nameChord(chord('Db F Ab')).symbol, 'D♭');
  assert.equal(nameChord(chord('Ab B Eb')).symbol, 'G♯m');
});
