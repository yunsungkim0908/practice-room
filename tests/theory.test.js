import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChord, bestRoot, midiOf, noteName, parseNote, transpose, spellMidi, spellingCost, CHORDS } from '../js/theory.js';
import { specsFor, makeExercise, judge, melodyDegrees, MODES } from '../js/exercises.js';
import { Tracker } from '../js/tracker.js';

const names = (ns) => ns.map((n) => noteName(n, true)).join(' ');

test('transpose spells intervals by letter', () => {
  assert.equal(noteName(transpose(parseNote('F4'), 'A4')), 'B');
  assert.equal(noteName(transpose(parseNote('F4'), 'd5')), 'C♭');
  assert.equal(noteName(transpose(parseNote('E4'), 'M3', -1), true), 'C4');
  assert.equal(midiOf(transpose(parseNote('B3'), 'm2')), 60);
});

test('chords and inversions', () => {
  assert.equal(names(buildChord(parseNote('C4'), 'maj', 0)), 'C4 E4 G4');
  assert.equal(names(buildChord(parseNote('C4'), 'maj', 1)), 'E4 G4 C5');
  assert.equal(names(buildChord(parseNote('G3'), 'dom7', 3)), 'F4 G4 B4 D5');
  assert.equal(names(buildChord(parseNote('C#4'), 'dim7', 0)), 'C♯4 E4 G4 B♭4');
});

test('root spelling picks the readable option', () => {
  const r = (pc, q) => { const x = bestRoot(pc, (c) => buildChord(c, q)); return x && noteName(x); };
  assert.equal(r(1, 'maj'), 'D♭');
  assert.equal(r(8, 'min'), 'G♯');
  assert.equal(r(10, 'min'), 'B♭');
  assert.equal(r(0, 'dim7'), null); // C dim7 needs B𝄫
});

test('spellMidi borrows context spelling', () => {
  assert.equal(noteName(spellMidi(75, [parseNote('Eb4')]), true), 'E♭5');
  assert.equal(noteName(spellMidi(61, [], true), true), 'D♭4');
  assert.equal(noteName(spellMidi(61, [], false), true), 'C♯4');
});

const allSettings = {
  chordQualities: Object.keys(CHORDS), inversions: [0, 1, 2, 3],
  intervals: ['m2','M2','m3','M3','P4','A4','P5','m6','M6','m7','M7','P8'],
  drillDirections: ['up', 'down'], earDirections: ['up', 'down', 'harmonic'],
  scales: ['major', 'minor'], melodyLength: 5, showHint: true,
  leftHand: ['root', 'fifth', 'octave', 'shell'],
  handsMaterial: ['chords', 'phrases'], phraseBars: 4,
  techKinds: ['scale', 'arpeggio', 'triads', 'chromatic'], techHands: 'both', techOctaves: 2,
};

test('every spec generates clean, in-range exercises', () => {
  for (const mode of Object.keys(MODES)) {
    const specs = specsFor(mode, allSettings);
    assert.ok(specs.length > 0, mode);
    for (const spec of specs) {
      for (let i = 0; i < 40; i++) {
        const ex = makeExercise(mode, spec, allSettings);
        // Chords avoid double accidentals; melodies follow their key (G♯ minor's leading tone is F𝄪).
        const keyed = ['sequence', 'steps'].includes(ex.check);
        assert.ok(keyed || spellingCost(ex.answer) < Infinity, `${spec.key}: ${names(ex.answer)}`);
        for (const n of ex.answer) {
          const m = midiOf(n);
          assert.ok(m >= (mode.endsWith('hands') || mode === 'technique' ? 36 : 40) && m <= (mode === 'technique' ? 96 : 84), `${spec.key} out of range: ${names(ex.answer)}`);
        }
        const verdict = ex.check === 'steps'
          ? playSteps(ex, ex.steps.map((st) => st.notes.map(midiOf)), { strict: true })
          : judge(ex, ex.answer.map(midiOf), true);
        assert.equal(verdict.status, 'right', spec.key);
      }
    }
  }
});

test('melodies end on the tonic, approached closely', () => {
  for (let i = 0; i < 200; i++) {
    const ds = melodyDegrees(5, Math.random);
    assert.equal(ds.length, 5);
    assert.ok(ds.at(-1) === 0 || ds.at(-1) === 7);
    assert.ok(Math.abs(ds.at(-1) - ds.at(-2)) <= 2);
  }
});

test('judge: chords', () => {
  const ex = { check: 'set', answer: buildChord(parseNote('C4'), 'maj', 1) }; // E4 G4 C5
  assert.equal(judge(ex, [52, 55, 60], false).status, 'right');  // E3 G3 C4: other octave, same bass
  assert.equal(judge(ex, [52, 60, 67], false).status, 'right');  // open voicing
  assert.equal(judge(ex, [52, 55, 60], true).status, 'wrong');   // strict wants exact pitches
  const rootPos = judge(ex, [48, 52, 55], false);                 // root position instead
  assert.equal(rootPos.status, 'wrong');
  assert.deepEqual(rootPos.marks.find((m) => !m.ok).midi, 48);
  assert.equal(judge(ex, [64, 67], false).status, 'pending');
});

test('judge: intervals and melodies', () => {
  const iv = { check: 'interval', answer: [parseNote('D4'), parseNote('B4')] }; // M6
  assert.equal(judge(iv, [71, 62], false).status, 'right');
  assert.equal(judge(iv, [50, 59], false).status, 'right');
  assert.equal(judge(iv, [62, 59], false).status, 'wrong'); // B below D is a m3
  const mel = { check: 'sequence', answer: ['C4', 'D4', 'E4'].map((s) => parseNote(s)) };
  assert.equal(judge(mel, [60, 62], false).status, 'pending');
  assert.equal(judge(mel, [72, 74, 76], false).status, 'right');
  assert.equal(judge(mel, [60, 63], false).status, 'wrong');
});

test('judge: extended chords allow optional tones', () => {
  const ex = { check: 'set', answer: buildChord(parseNote('C3'), 'dom13'), optional: [parseNote('G3'), parseNote('D4')] };
  assert.equal(judge(ex, [48, 52, 58], false).status, 'pending');      // C E Bb: still need the 13th
  assert.equal(judge(ex, [48, 52, 58, 69], false).status, 'right');    // C E Bb A
  assert.equal(judge(ex, [48, 55, 52, 58, 62, 69], false).status, 'right'); // with 5th and 9th
  assert.equal(judge(ex, [48, 52, 61], false).status, 'wrong');        // C# is not in a C13
});

test('judge: any key accepts the same shape from another note', () => {
  const chordEx = { check: 'set', answer: buildChord(parseNote('E4'), 'min7', 1) }; // G B D E: 0 4 7 9 from the bass
  assert.equal(judge(chordEx, [48, 52, 55, 57], false, true).status, 'right');   // C E G A, same shape
  assert.equal(judge(chordEx, [52, 48, 57, 55], false, true).status, 'right');   // any press order
  assert.equal(judge(chordEx, [48, 52, 55, 58], false, true).status, 'wrong');   // C E G Bb is a dominant shape
  assert.equal(judge(chordEx, [57, 60], false, true).status, 'pending');         // no colours while the bass can move
  assert.ok(judge(chordEx, [57, 60], false, true).marks.every((m) => m.ok));
  assert.equal(judge(chordEx, [48, 52, 55, 57], false, false).status, 'wrong');  // same notes, fixed key

  const ext = { check: 'set', answer: buildChord(parseNote('C3'), 'dom13'), optional: [parseNote('G3'), parseNote('D4')] };
  assert.equal(judge(ext, [50, 54, 57, 60, 71], false, true).status, 'right');   // D13 with its 5th

  const iv = { check: 'interval', answer: [parseNote('D4'), parseNote('B4')] };  // major 6th
  assert.equal(judge(iv, [60, 69], false, true).status, 'right');
  assert.equal(judge(iv, [60, 68], false, true).status, 'wrong');

  const mel = { check: 'sequence', answer: ['E4', 'D4', 'C4'].map((s) => parseNote(s)) }; // 3 2 1
  assert.equal(judge(mel, [67, 65, 63], false, true).status, 'right');           // G F Eb
  assert.equal(judge(mel, [67, 65, 64], false, true).status, 'wrong');
});

test('any-key exercises hide the starting note and describe the answer by shape', () => {
  const s = { ...allSettings, anyKey: true };
  for (const mode of ['ear-chords', 'ear-intervals', 'ear-melody']) {
    const ex = makeExercise(mode, specsFor(mode, s)[0], s);
    assert.equal(ex.hint, null, mode);
    assert.ok(!/[A-G][♯♭]?\d/.test(ex.subtitle), `${mode} subtitle names a pitch: ${ex.subtitle}`);
  }
  const mel = makeExercise('ear-melody', { key: 'k', label: 'l', scale: 'minor' }, { ...s, melodyLength: 6 });
  assert.match(mel.answerTitle, /^(♯?[1-7] ){5}1$/);
});

test('two hands: left hand below middle C, right hand from C4, judged per hand', () => {
  for (const mode of ['ear-hands', 'read-hands']) {
    for (const spec of specsFor(mode, allSettings).filter((sp) => sp.kind !== 'phrase')) {
      for (let i = 0; i < 20; i++) {
        const ex = makeExercise(mode, spec, allSettings);
        assert.ok(ex.lh.every((n) => midiOf(n) < 60), `${spec.key} LH ${names(ex.lh)}`);
        assert.ok(midiOf(ex.rh[0]) >= 60 && midiOf(ex.rh.at(-1)) <= 84, `${spec.key} RH ${names(ex.rh)}`);
        assert.ok(midiOf(ex.lh.at(-1)) < ex.split && ex.split <= midiOf(ex.rh[0]));
      }
    }
  }
  const ex = { check: 'hands', lh: [parseNote('C2'), parseNote('G2')], rh: ['E4', 'G4', 'B4'].map((s) => parseNote(s)), split: 52 };
  ex.answer = [...ex.lh, ...ex.rh];
  assert.equal(judge(ex, [36, 43, 64, 67, 71], false).status, 'right');
  assert.equal(judge(ex, [36, 43, 71, 76, 79], false).status, 'right');                 // RH in another voicing
  assert.deepEqual(judge(ex, [36, 43, 64, 67, 70], false).hands, { left: true, right: false });
  assert.deepEqual(judge(ex, [43, 48, 64, 67, 71], false).hands, { left: false, right: true }); // G under C: wrong bass
  assert.equal(judge(ex, [36, 43, 71, 76, 79], true).status, 'wrong');                  // reading wants exact notes
  assert.equal(judge(ex, [38, 45, 66, 69, 73], false, true).status, 'right');           // any key: D bass, F# A C#
  assert.equal(judge({ ...ex, exact: true }, [36, 43, 71, 76, 79], false).status, 'wrong');
});

// Plays each step as a chord (press all, release all) and returns the last verdict.
function playSteps(ex, steps, opts) {
  const t = new Tracker(ex, opts);
  let last;
  for (const ms of steps) {
    for (const m of ms) { last = t.press(m); if (last.status === 'wrong') return last; }
    for (const m of ms) t.release(m);
  }
  return last;
}

test('two-hand phrases: varied progressions, hands apart, sensible endings, judged step by step', () => {
  const seen = { 2: new Set(), 4: new Set() };
  for (let i = 0; i < 300; i++) {
    for (const lh of ['root', 'fifth', 'octave']) {
      const bars = i % 2 ? 4 : 2;
      const scale = i % 3 ? 'major' : 'minor';
      const ex = makeExercise('read-hands', { key: 'k', label: 'l', kind: 'phrase', scale, lh }, { ...allSettings, phraseBars: bars });
      seen[bars].add(ex.answerTitle.split(' in ')[0]);
      assert.equal(new Set(ex.steps.map((st) => st.bar)).size, bars);
      for (const st of ex.steps) {
        // The left hand plays exactly when a chord starts, below middle C; the melody is above it.
        const lower = st.notes.filter((n) => midiOf(n) < 60).length;
        assert.equal(lower, st.lh >= 0 ? { root: 1, fifth: 2, octave: 2 }[lh] : 0, names(st.notes));
      }
      // The melody ends on a note of the last chord: the tonic itself when that chord is I.
      const last = ex.steps.at(-1);
      const tonicPc = midiOf(ex.steps.find((st) => st.lh >= 0 && st.chord === 0)?.notes[0] ?? last.notes[0]) % 12;
      const melodyPc = midiOf(last.notes.at(-1)) % 12;
      if (last.chord === 0) assert.equal(melodyPc, tonicPc, `${ex.answerTitle}: ${names(last.notes)}`);
      assert.equal(playSteps(ex, ex.steps.map((st) => st.notes.map(midiOf))).status, 'right');
    }
  }
  assert.ok(seen[2].size >= 7, [...seen[2]].join(', '));
  assert.ok(seen[4].size >= 7, [...seen[4]].join(', '));
  const ex = makeExercise('ear-hands', { key: 'k', label: 'l', kind: 'phrase', scale: 'major', lh: 'fifth' }, allSettings);
  const steps = ex.steps.map((st) => st.notes.map(midiOf));
  // Hands within a step can come in any order.
  assert.equal(playSteps(ex, steps.map((ms) => [...ms].reverse())).status, 'right');
  // Any key: the whole phrase a whole step up.
  const up = steps.map((ms) => ms.map((m) => m + 2));
  assert.equal(playSteps(ex, up, { anyKey: true }).status, 'right');
  assert.equal(playSteps(ex, up).status, 'wrong');
});

test('chord drill titles show inversions as slash chords', () => {
  const ex = makeExercise('chords', { key: 'k', label: 'l', q: 'min7', inv: 1 }, allSettings);
  assert.match(ex.title, /^[A-G][♯♭]?m7\/[A-G][♯♭]?$/);
  assert.equal(ex.title.split('/')[1], noteName(ex.answer[0]));
  assert.ok(!makeExercise('chords', { key: 'k', label: 'l', q: 'min7', inv: 0 }, allSettings).title.includes('/'));
});

test('every key works for melodies and phrases, and a chosen key is respected', async () => {
  const { KEYS } = await import('../js/exercises.js');
  for (const scale of ['major', 'minor']) {
    for (const key of KEYS[scale]) {
      const s = { ...allSettings, [`${scale}Keys`]: [key] };
      const want = noteName(parseNote(key));
      for (let i = 0; i < 25; i++) {
        const mel = makeExercise('ear-melody', { key: 'k', label: 'l', scale }, s);
        assert.ok(mel.answerDetail.startsWith(`${want} ${scale}`), `${mel.answerDetail} for ${key}`);
        assert.ok(mel.answer.every((n) => midiOf(n) >= 40 && midiOf(n) <= 84), names(mel.answer));
        for (const bars of [2, 4]) {
          const ph = makeExercise('read-hands', { key: 'k', label: 'l', kind: 'phrase', scale, lh: pick3(i) }, { ...s, phraseBars: bars });
          assert.ok(ph.title.endsWith(`${want} ${scale}`), ph.title);
          assert.ok(ph.answer.every((n) => Math.abs(n.acc) <= 2), names(ph.answer));
        }
      }
    }
  }
});
const pick3 = (i) => ['root', 'fifth', 'octave'][i % 3];

test('technique: every key, kind and hand setting generates a playable exercise', async () => {
  const { KEYS } = await import('../js/exercises.js');
  for (const scale of ['major', 'minor']) {
    for (const key of KEYS[scale]) {
      for (const kind of ['scale', 'arpeggio', 'triads', 'chromatic']) {
        for (const [techHands, techOctaves] of [['both', 2], ['right', 1], ['left', 1]]) {
          const s = { ...allSettings, techHands, techOctaves, [`${scale}Keys`]: [key] };
          const ex = makeExercise('technique', { key: 'k', label: 'l', kind, scale }, s);
          const label = `${key} ${scale} ${kind} ${techHands}`;
          for (const st of ex.steps) {
            assert.equal(st.notes.length, techHands === 'both' ? 2 : 1, label);
            assert.ok(st.notes.every((n) => n.finger >= 1 && n.finger <= 5), label);
            assert.ok(st.notes.every((n) => midiOf(n) >= 36 && midiOf(n) <= 96), `${label}: ${names(st.notes)}`);
          }
          assert.equal(playSteps(ex, ex.steps.map((st) => st.notes.map(midiOf))).status, 'right', label);
        }
      }
    }
  }
  // C major scale, two octaves, hands together: standard fingers, hands an octave apart.
  const c = makeExercise('technique', { key: 'k', label: 'l', kind: 'scale', scale: 'major' }, { ...allSettings, majorKeys: ['C'] });
  assert.equal(c.steps.length, 29);
  assert.equal(c.steps.slice(0, 15).map((st) => st.notes[1].finger).join(''), '123123412312345');
  assert.equal(c.steps.slice(0, 15).map((st) => st.notes[0].finger).join(''), '543213214321321');
  assert.equal(midiOf(c.steps[0].notes[1]) - midiOf(c.steps[0].notes[0]), 12); // hands an octave apart
  // Triads up the scale: 1-3-5-3 on white keys.
  const t = makeExercise('technique', { key: 'k', label: 'l', kind: 'triads', scale: 'minor' }, { ...allSettings, minorKeys: ['A'], techHands: 'right', techOctaves: 1 });
  assert.equal(t.steps.slice(0, 8).map((st) => st.notes[0].finger).join(''), '13531353');
  assert.ok(names(t.steps.slice(16, 20).flatMap((st) => st.notes)).includes('G♯'), 'V in A minor has G♯');
});

test('technique: scales and arpeggios up to four octaves, in every key', async () => {
  const { KEYS } = await import('../js/exercises.js');
  const { scaleFingering } = await import('../js/fingering.js');
  let full = 0;
  for (const scale of ['major', 'minor']) {
    for (const key of KEYS[scale]) {
      for (const kind of ['scale', 'arpeggio']) {
        for (const techOctaves of [3, 4]) {
          const s = { ...allSettings, keyRange: 88, techHands: 'both', techOctaves, [`${scale}Keys`]: [key] };
          const ex = makeExercise('technique', { key: 'k', label: 'l', kind, scale }, s);
          const all = ex.steps.flatMap((st) => st.notes.map(midiOf));
          const label = `${key} ${scale} ${kind} ${techOctaves}`;
          assert.ok(all.every((m) => m >= 21 && m <= 108), label);
          if (all.some((m) => m < 36 || m > 96)) full += 1;
          const rh = ex.steps.map((st) => midiOf(st.notes[1]));
          assert.equal(Math.max(...rh) - rh[0], 12 * techOctaves, label);
          assert.equal(playSteps(ex, ex.steps.map((st) => st.notes.map(midiOf))).status, 'right', label);
        }
      }
    }
  }
  // Three octaves fit a 61-key keyboard in every key; four need the full piano only sometimes.
  const c4 = makeExercise('technique', { key: 'k', label: 'l', kind: 'scale', scale: 'major' }, { ...allSettings, keyRange: 88, techOctaves: 4, majorKeys: ['C'] });
  assert.equal(midiOf(c4.steps[0].notes[0]), 36);  // C2 to C6 and C3 to C7: fits 61 keys exactly
  assert.equal(c4.steps.slice(0, 29).map((st) => st.notes[1].finger).join(''), '1231234123123412312341231234' + '5');
  assert.ok(full > 0);
});

test('a 61-key keyboard (C2 to C7): every mode stays on it', async () => {
  const { KEYS, MODES } = await import('../js/exercises.js');
  const { maxOctaves } = await import('../js/technique.js');
  const s61 = { ...allSettings, keyRange: 61 };
  for (const mode of Object.keys(MODES)) {
    for (const spec of specsFor(mode, s61)) {
      for (let i = 0; i < 15; i++) {
        const ex = makeExercise(mode, spec, s61);
        for (const n of ex.answer) assert.ok(midiOf(n) >= 36 && midiOf(n) <= 96, `${spec.key}: ${names(ex.answer)}`);
      }
    }
  }
  // Technique at its longest on 61 keys: 3 octaves hands together, 4 octaves one hand, in every key.
  assert.equal(maxOctaves({ keyRange: 61, techHands: 'both' }), 3);
  assert.equal(maxOctaves({ keyRange: 61, techHands: 'right' }), 4);
  for (const scale of ['major', 'minor']) {
    for (const key of KEYS[scale]) {
      for (const [techHands, techOctaves] of [['both', 4], ['right', 4], ['left', 4]]) {
        for (const kind of ['scale', 'arpeggio', 'triads', 'chromatic']) {
          const ex = makeExercise('technique', { key: 'k', label: 'l', kind, scale }, { ...s61, techHands, techOctaves, [`${scale}Keys`]: [key] });
          const all = ex.steps.flatMap((st) => st.notes.map(midiOf));
          assert.ok(all.every((m) => m >= 36 && m <= 96), `${key} ${scale} ${kind} ${techHands}`);
          const line = ex.steps.map((st) => midiOf(st.notes.at(-1)));
          const want = techHands === 'both' ? 3 : 4;
          const span = kind === 'triads' ? line.at(-1) - line[0] : Math.max(...line) - line[0];
          if (kind !== 'triads') assert.equal(span, 12 * want, `${key} ${scale} ${kind} ${techHands}`);
          // Triads climb past the top tonic, so some keys get a shorter run, and the subtitle says why.
          else if (span < 12 * want) assert.match(ex.subtitle, /won’t fit C2 to C7/, `${key} ${scale} ${techHands}`);
        }
      }
    }
  }
});

test('chromatic scales: every semitone up and back, one practice item, any starting note', () => {
  const items = specsFor('technique', { ...allSettings, techKinds: ['chromatic'], scales: ['major', 'minor'] });
  assert.equal(items.length, 1);
  for (const key of ['C', 'F#', 'Bb', 'E']) {
    const ex = makeExercise('technique', items[0], { ...allSettings, techKinds: ['chromatic'], techOctaves: 2, majorKeys: [key], minorKeys: [] });
    const rh = ex.steps.map((st) => midiOf(st.notes[1]));
    assert.equal(rh.length, 49);
    rh.slice(1, 25).forEach((m, i) => assert.equal(m - rh[i], 1));      // up by semitones
    rh.slice(25).forEach((m, i) => assert.equal(rh[24 + i] - m, 1));     // and back down
    assert.equal(noteName(ex.steps[0].notes[1]), noteName(parseNote(key)));
    assert.ok(ex.title.startsWith(`Chromatic scale from ${noteName(parseNote(key))}`));
    assert.equal(new Set(ex.steps.slice(0, 12).map((st) => st.bar)).size, 1); // twelve to a bar
  }
});

test('melodic minor goes up with a raised 6th and 7th and comes down natural', () => {
  const ex = makeExercise('technique', { key: 'k', label: 'l', kind: 'scale', scale: 'melodic' }, { ...allSettings, techOctaves: 1, techHands: 'right', minorKeys: ['A'] });
  const line = ex.steps.map((st) => noteName(st.notes[0]));
  assert.equal(line.slice(0, 8).join(' '), 'A B C D E F♯ G♯ A');
  assert.equal(line.slice(7).join(' '), 'A G F E D C B A');
  assert.ok(ex.title.startsWith('A melodic minor scale'));
  assert.equal(ex.keySig, 0);
  // Melodic minor is only offered for scales.
  const items = specsFor('technique', { ...allSettings, techScales: ['melodic'], techKinds: ['scale', 'arpeggio', 'triads'] });
  assert.deepEqual(items.map((sp) => sp.kind), ['scale']);
});

test('key signatures: majors by their sharps and flats, minors by their relative major', async () => {
  const { keySignature } = await import('../js/theory.js');
  const sig = (k, scale) => keySignature(parseNote(k), scale);
  assert.deepEqual(['C', 'G', 'D', 'F#', 'F', 'Bb', 'Db'].map((k) => sig(k, 'major')), [0, 1, 2, 6, -1, -2, -5]);
  assert.deepEqual(['A', 'E', 'G#', 'D', 'C', 'Eb'].map((k) => sig(k, 'minor')), [0, 1, 5, -1, -3, -6]);
  assert.equal(sig('E', 'melodic'), 1);
});

test('melodies and phrases do not all start on the tonic', () => {
  const firsts = new Set();
  for (let i = 0; i < 200; i++) firsts.add(melodyDegrees(5, Math.random)[0]);
  assert.ok(firsts.size >= 5, [...firsts].join(','));
  let notTonic = 0;
  for (let i = 0; i < 100; i++) {
    const ex = makeExercise('read-hands', { key: 'k', label: 'l', kind: 'phrase', scale: 'major', lh: 'root' }, { ...allSettings, phraseBars: 2, majorKeys: ['C'] });
    if (midiOf(ex.steps[0].notes.at(-1)) % 12 !== 0) notTonic += 1;
  }
  assert.ok(notTonic > 30, `only ${notTonic} of 100 phrases started off the tonic`);
});

test('triads up the scale keep the thumb off black keys, in every key and both hands', async () => {
  const { KEYS } = await import('../js/exercises.js');
  const { isBlack } = await import('../js/fingering.js');
  for (const scale of ['major', 'minor']) {
    for (const key of KEYS[scale]) {
      const ex = makeExercise('technique', { key: 'k', label: 'l', kind: 'triads', scale }, { ...allSettings, techHands: 'both', techOctaves: 1, [`${scale}Keys`]: [key] });
      for (const st of ex.steps) {
        for (const n of st.notes) assert.ok(!(n.finger === 1 && isBlack(midiOf(n))), `${key} ${scale}: thumb on ${noteName(n)}`);
      }
      // The shape stays the same: 3 on the third and 5 on the right hand's fifth, 5 on the left hand's root.
      ex.steps.slice(0, -1).forEach((st, i) => {
        const [lh, rh] = st.notes;
        if (i % 4 === 2) assert.equal(rh.finger, 5);
        if (i % 4 === 0) assert.equal(lh.finger, 5);
        if (i % 2 === 1) { assert.equal(rh.finger, 3); assert.equal(lh.finger, 3); }
      });
    }
  }
});
