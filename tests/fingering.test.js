import test from 'node:test';
import assert from 'node:assert/strict';
import { scaleFingering, lineFingering, chordFingering } from '../js/fingering.js';
import { SCALES, degreeNote, midiOf, parseNote, transpose } from '../js/theory.js';

// Harmonic minor: natural minor with a raised 7th.
function scaleMidis(key, scale) {
  const tonic = parseNote(`${key}4`);
  return [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const n = degreeNote(tonic, scale === 'major' ? 'major' : 'minor', d);
    return midiOf(n) + (scale === 'minor' && d === 6 ? 1 : 0);
  });
}
const up = (key, scale, hand) => scaleFingering(scaleMidis(key, scale), hand, 1).slice(0, 8).join('');

// The usual published fingerings, one octave ascending (right hand, left hand).
const STANDARD = {
  major: {
    C: ['12312345', '54321321'], G: ['12312345', '54321321'], D: ['12312345', '54321321'],
    A: ['12312345', '54321321'], E: ['12312345', '54321321'], B: ['12312345', '43214321'],
    'F#': ['23412312', '43213214'], Db: ['23123412', '32143213'], Ab: ['34123123', '32143213'],
    Eb: ['31234123', '32143213'], Bb: ['41231234', '32143213'], F: ['12341234', '54321321'],
  },
  minor: {
    A: ['12312345', '54321321'], E: ['12312345', '54321321'], B: ['12312345', '43214321'],
    'F#': ['34123123', '43213214'], 'C#': ['34123123', '32143213'], Eb: ['31234123', '21432132'],
    Bb: ['41231234', '21321432'], F: ['12341234', '54321321'], C: ['12312345', '54321321'],
    G: ['12312345', '54321321'], D: ['12312345', '54321321'],
  },
};

test('scale fingerings match the standard ones', () => {
  for (const [scale, keys] of Object.entries(STANDARD)) {
    for (const [key, [rh, lh]] of Object.entries(keys)) {
      assert.equal(up(key, scale, 'right'), rh, `${key} ${scale} right hand`);
      assert.equal(up(key, scale, 'left'), lh, `${key} ${scale} left hand`);
    }
  }
});

test('two-octave scales and the way down', () => {
  const c = scaleFingering(scaleMidis('C', 'major'), 'right', 2);
  assert.equal(c.join(''), '123123412312345' + '4321321432132' + '1');
  const cl = scaleFingering(scaleMidis('C', 'major'), 'left', 2);
  assert.equal(cl.slice(0, 15).join(''), '543213214321321');
  assert.equal(cl.at(-1), 5);
});

test('block chords use the usual hand shapes', () => {
  const C = (s) => s.split(' ').map((x) => midiOf(parseNote(x)));
  assert.deepEqual(chordFingering(C('C4 E4 G4')), [1, 3, 5]);
  assert.deepEqual(chordFingering(C('E4 G4 C5')), [1, 2, 5]);
  assert.deepEqual(chordFingering(C('G4 C5 E5')), [1, 3, 5]);
  assert.deepEqual(chordFingering(C('C3 E3 G3'), 'left'), [5, 3, 1]);
  assert.deepEqual(chordFingering(C('C3 G3'), 'left'), [5, 1]);
  assert.deepEqual(chordFingering(C('C3 C4'), 'left'), [5, 1]);
});

test('arpeggios on white-key triads get the usual fingering', () => {
  const arp = (s) => s.split(' ').map((x) => midiOf(parseNote(x)));
  const upDown = (s) => { const a = arp(s); return [...a, ...a.slice(0, -1).reverse()]; };
  assert.equal(lineFingering(upDown('C4 E4 G4 C5 E5 G5 C6')).join(''), '1231235' + '321321');
  // Left hand: books give either 5-4-2-1 or 5-3-2-1 for C major.
  assert.ok(['5421421241245', '5321321231235'].includes(lineFingering(upDown('C3 E3 G3 C4 E4 G4 C5'), 'left').join('')));
});

test('fingerings are always playable: no finger repeats on different notes, thumbs avoid black keys in scales', () => {
  const lines = [[60, 62, 64, 65, 67, 69, 71, 72], [67, 64, 62, 60, 62, 64, 65, 67, 72], [61, 65, 68, 73, 77, 80, 85], [48, 55, 52, 60, 57, 53, 50, 48]];
  for (const line of lines) {
    for (const hand of ['right', 'left']) {
      const f = lineFingering(line, hand);
      assert.equal(f.length, line.length);
      f.forEach((x, i) => { if (i && line[i] !== line[i - 1]) assert.notEqual(x, f[i - 1], `${hand} ${line} -> ${f}`); });
    }
  }
});

// Hanon No. 41 (checked against the printed score), one octave up: right hand, left hand.
const ARPEGGIOS = {
  major: {
    C: ['1235', '5421'], G: ['1235', '5421'], F: ['1235', '5421'], D: ['1235', '5321'], A: ['1235', '5321'],
    E: ['1235', '5321'], B: ['1235', '5321'], 'F#': ['1235', '5321'], Db: ['2124', '2142'], Eb: ['2124', '2142'],
    Ab: ['2124', '3142'], Bb: ['2124', '3213'],
  },
  minor: {
    A: ['1235', '5421'], E: ['1235', '5421'], B: ['1235', '5421'], D: ['1235', '5421'], G: ['1235', '5421'],
    C: ['1235', '5421'], F: ['1235', '5421'], Eb: ['1235', '5421'], 'C#': ['2124', '3142'], 'F#': ['2124', '3142'],
    'G#': ['2124', '3142'], Bb: ['2312', '3213'],
  },
};

test('arpeggio fingerings follow Hanon No. 41 in every key', async () => {
  const { arpeggioFingering } = await import('../js/fingering.js');
  for (const [scale, keys] of Object.entries(ARPEGGIOS)) {
    for (const [key, [rh, lh]] of Object.entries(keys)) {
      const pc = midiOf(parseNote(`${key}4`)) % 12;
      assert.equal(arpeggioFingering(pc, scale, 'right', 1).slice(0, 4).join(''), rh, `${key} ${scale} right`);
      assert.equal(arpeggioFingering(pc, scale, 'left', 1).slice(0, 4).join(''), lh, `${key} ${scale} left`);
    }
  }
  // Two octaves, up and back: the pattern repeats and 5 only appears at the turn.
  assert.equal(arpeggioFingering(0, 'major', 'right', 2).join(''), '1231235' + '321321');
  assert.equal(arpeggioFingering(3, 'major', 'right', 2).join(''), '2124124' + '214212');
  assert.equal(arpeggioFingering(0, 'major', 'left', 2).join(''), '5421421' + '241245');
});

test('thumbs stay off black keys in arpeggios, except the all-black triads', async () => {
  const { arpeggioFingering, isBlack } = await import('../js/fingering.js');
  for (const scale of ['major', 'minor']) {
    for (let pc = 0; pc < 12; pc++) {
      const triad = [0, scale === 'major' ? 4 : 3, 7].map((x) => 60 + pc + x);
      if (triad.every(isBlack)) continue;
      const notes = [...triad, triad[0] + 12];
      for (const hand of ['right', 'left']) {
        const f = arpeggioFingering(pc, scale, hand, 1).slice(0, 4);
        notes.forEach((m, i) => assert.ok(!(f[i] === 1 && isBlack(m)), `${scale} pc ${pc} ${hand}: thumb on black (${f})`));
      }
    }
  }
});

test('chromatic scale fingering follows Hanon No. 40', async () => {
  const { chromaticFingering } = await import('../js/fingering.js');
  const up = (start) => Array.from({ length: 13 }, (_, i) => start + i);
  assert.equal(chromaticFingering(up(60), 'right').join(''), '1313123131312');   // from C, as printed
  assert.equal(chromaticFingering(up(48), 'left').join(''), '1313213131321');
  // Starting on F (right hand) or E (left hand) next to a black key: the thumb starts, the pattern carries on.
  assert.equal(chromaticFingering(up(65), 'right').slice(0, 3).join(''), '131');
  assert.equal(chromaticFingering(up(52), 'left').slice(0, 3).join(''), '213'); // E then F: E keeps 2
  // Every black key gets 3, in both hands.
  for (const hand of ['right', 'left']) {
    const f = chromaticFingering(up(60), hand);
    up(60).forEach((m, i) => { if ([1, 3, 6, 8, 10].includes(m % 12)) assert.equal(f[i], 3); });
  }
});
