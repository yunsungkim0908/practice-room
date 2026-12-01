// Exercise generation (random but musically sensible) and answer checking.
import {
  CHORDS, INTERVALS, INVERSION_NAMES, SPELLINGS, buildChord, bestRoot, chordOptional, degreeNote,
  keySignature, midiOf, mod, noteName, parseNote, pcOf, spellingCost, transpose,
} from './theory.js';
import { TECHNIQUE, makeTechnique } from './technique.js';
import { chordFingering, lineFingering } from './fingering.js';

export const MODES = {
  chords: { label: 'Play chords', ear: false },
  intervals: { label: 'Play intervals', ear: false },
  'ear-intervals': { label: 'Hear intervals', ear: true },
  'ear-chords': { label: 'Hear chords', ear: true },
  'ear-melody': { label: 'Hear melodies', ear: true },
  'ear-hands': { label: 'Hear both hands', ear: true },
  'read-hands': { label: 'Read both hands', ear: false },
  technique: { label: 'Technique', ear: false },
};

export const LEFT_HAND = { root: 'root', fifth: 'root and 5th', octave: 'root in octaves', shell: 'root and 7th' };
const SEVENTHS = ['m7', 'M7', 'd7'];

const DIRECTION_TEXT = { up: 'ascending', down: 'descending', harmonic: 'both notes together' };
// Every key, around the circle of fifths, spelled the way they're usually written.
export const KEYS = {
  major: ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'],
  minor: ['A', 'E', 'B', 'F#', 'C#', 'G#', 'Eb', 'Bb', 'F', 'C', 'G', 'D'],
};

// Starting notes for chromatic scales: the tonics of any keys chosen (major or minor), else all twelve.
const chromaticStarts = (s) => {
  const picked = [...(s.majorKeys ?? []), ...(s.minorKeys ?? [])];
  return picked.length ? [...new Set(picked)] : KEYS.major;
};

// The keys chosen in settings for a scale; none chosen means all of them.
const keysFor = (scale, s) => {
  const kind = scale === 'major' ? 'major' : 'minor'; // harmonic and melodic minor share the minor keys
  return s[`${kind}Keys`]?.length ? s[`${kind}Keys`] : KEYS[kind];
};

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const randInt = (rng, n) => Math.floor(rng() * n);
const pick = (rng, arr) => arr[randInt(rng, arr.length)];

function pickWeighted(rng, items, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r < 0) return items[i];
  }
  return items[items.length - 1];
}

// Everything the current settings allow, one entry per thing we keep stats on.
export function specsFor(mode, s) {
  const out = [];
  if (mode === 'chords' || mode === 'ear-chords') {
    for (const q of s.chordQualities) {
      // Root-only chords (sus, 6ths, extended) are always offered in root position.
      for (const inv of CHORDS[q].rootOnly ? [0] : s.inversions) {
        if (inv >= CHORDS[q].ivs.length) continue;
        out.push({ key: `${mode}:${q}:${inv}`, label: `${CHORDS[q].name}, ${INVERSION_NAMES[inv]}`, q, inv });
      }
    }
  } else if (mode === 'intervals' || mode === 'ear-intervals') {
    const dirs = mode === 'intervals' ? s.drillDirections : s.earDirections;
    for (const iv of s.intervals) {
      for (const dir of dirs) {
        const how = mode === 'intervals' ? (dir === 'up' ? 'above' : 'below') : DIRECTION_TEXT[dir];
        out.push({ key: `${mode}:${iv}:${dir}`, label: `${INTERVALS[iv].name}, ${how}`, iv, dir });
      }
    }
  } else if (mode === 'ear-hands' || mode === 'read-hands') {
    if (s.handsMaterial.includes('phrases')) {
      for (const scale of s.scales) {
        for (const lh of s.leftHand.filter((x) => x !== 'shell')) {
          out.push({ key: `${mode}:phrase:${scale}:${lh}`, label: `${scale} melody, left hand ${LEFT_HAND[lh]}`, kind: 'phrase', scale, lh });
        }
      }
    }
    if (!s.handsMaterial.includes('chords')) return out;
    for (const q of s.chordQualities) {
      for (const lh of s.leftHand) {
        if (lh === 'shell' && !CHORDS[q].ivs.some((iv) => SEVENTHS.includes(iv))) continue;
        out.push({ key: `${mode}:${q}:${lh}`, label: `${CHORDS[q].name}, left hand ${LEFT_HAND[lh]}`, q, lh });
      }
    }
  } else if (mode === 'technique') {
    for (const kind of s.techKinds) {
      // Chromatic scales are the same in any key, so one item; they start on any note from the chosen keys.
      if (kind === 'chromatic') { out.push({ key: `${mode}:chromatic`, label: TECHNIQUE.chromatic, kind, scale: 'major' }); continue; }
      // Melodic minor only changes scales; arpeggios and broken triads use the minor as it is.
      for (const scale of s.techScales ?? s.scales) {
        if (scale === 'melodic' && kind !== 'scale') continue;
        const name = { major: 'major', minor: kind === 'scale' ? 'harmonic minor' : 'minor', melodic: 'melodic minor' }[scale];
        out.push({ key: `${mode}:${kind}:${scale}`, label: `${name} ${TECHNIQUE[kind]}`, kind, scale });
      }
    }
  } else if (mode === 'ear-melody') {
    for (const scale of s.scales) out.push({ key: `${mode}:${scale}`, label: `${scale} keys`, scale });
  }
  return out;
}

// Items you get wrong come up more often; untried items get a nudge; the last item is damped.
export function pickSpec(specs, stats, lastKey, rng = Math.random) {
  const weights = specs.map((sp) => {
    const recent = stats[sp.key]?.recent ?? [];
    let w = recent.length ? 1 + 4 * (recent.filter((ok) => !ok).length / recent.length) : 2;
    if (sp.key === lastKey && specs.length > 1) w *= 0.3;
    return w;
  });
  return pickWeighted(rng, specs, weights);
}

function chordNotes(spec, rng) {
  for (let t = 0; t < 100; t++) {
    const root = bestRoot(randInt(rng, 12), (r) => buildChord(r, spec.q, 0));
    if (!root) continue;
    const voicings = [2, 3, 4]
      .map((o) => buildChord({ ...root, octave: o }, spec.q, spec.inv))
      .filter((ns) => midiOf(ns[0]) >= 48 && midiOf(ns[0]) <= 64 && midiOf(ns.at(-1)) <= 79);
    if (voicings.length) return { root, notes: pick(rng, voicings) };
  }
  throw new Error(`Could not build ${spec.key}`);
}

function intervalNotes(spec, rng) {
  const down = spec.dir === 'down';
  for (let t = 0; t < 100; t++) {
    const start = { ...pick(rng, SPELLINGS[randInt(rng, 12)]), octave: 4 };
    if (midiOf(start) < 60 && down) start.octave = 5;
    if (midiOf(start) > 67 && !down) start.octave = 3;
    const other = transpose(start, spec.iv, down ? -1 : 1);
    if (spellingCost([start, other]) <= 2.5) return [start, other];
  }
  throw new Error(`Could not build ${spec.key}`);
}

// Put each note in the lowest octave above the one before it.
function stack(notes) {
  const out = [notes[0]];
  for (const n of notes.slice(1)) {
    let next = { ...n, octave: out.at(-1).octave - 1 };
    while (midiOf(next) <= midiOf(out.at(-1))) next = { ...next, octave: next.octave + 1 };
    out.push(next);
  }
  return out;
}

// Left hand: a bass pattern from C2 up to below middle C. Right hand: the chord's upper tones,
// close voiced from a random chord tone, starting between C4 and A4.
function handsNotes(spec, rng) {
  const { ivs } = CHORDS[spec.q];
  for (let t = 0; t < 200; t++) {
    const root = bestRoot(randInt(rng, 12), (r) => buildChord(r, spec.q, 0));
    if (!root) continue;
    const bass = { ...root, octave: 2 };
    if (midiOf(bass) < 36 || (midiOf(bass) < 41 && rng() < 0.5)) bass.octave = 3;
    const fifthIv = ivs.find((iv) => ['P5', 'd5', 'A5'].includes(iv)) ?? 'P5';
    const lh = {
      root: [bass],
      fifth: [bass, transpose(bass, fifthIv)],
      octave: [bass, transpose(bass, 'P8')],
      shell: [bass, transpose(bass, ivs.find((iv) => SEVENTHS.includes(iv)) ?? 'm7')],
    }[spec.lh];
    if (midiOf(lh.at(-1)) >= 60) continue;

    const upper = (ivs.length >= 4 ? ivs.filter((iv) => iv !== 'P1') : ivs).map((iv) => transpose(root, iv));
    const k = randInt(rng, upper.length);
    const rh = stack([...upper.slice(k), ...upper.slice(0, k)]);
    const shift = [3, 4, 5, 6].map((o) => o - rh[0].octave).find((d) => {
      const low = midiOf(rh[0]) + 12 * d;
      return low >= 60 && low <= 69;
    });
    if (shift === undefined) continue;
    const rhPlaced = rh.map((n) => ({ ...n, octave: n.octave + shift }));
    if (midiOf(rhPlaced.at(-1)) > 84 || spellingCost([...lh, ...rhPlaced]) === Infinity) continue;
    return { root, lh, rh: rhPlaced };
  }
  throw new Error(`Could not build ${spec.key}`);
}

// ---------- two-hand phrases ----------
// Progressions as scale degrees (0 = I), bar by bar. A bar holds one chord, or two that change on beat 3.
// Most end on I; a few stop on V (a half cadence).
const PROGRESSIONS = {
  2: [
    [[0, 4], [0]], [[0, 3], [4, 0]], [[3, 4], [0]], [[1, 4], [0]], [[5, 3], [4, 0]],
    [[0, 5], [3, 4]], [[0], [4]], [[3], [0]], [[4], [0]],
  ],
  4: [
    [[0], [3], [4], [0]], [[0], [5], [3], [4]], [[0], [5], [1], [4]], [[0], [4], [5], [3]], [[5], [3], [0], [4]],
    [[0], [2], [3], [4]], [[1], [4], [0], [0]], [[0], [3], [1, 4], [0]], [[0, 3], [0, 4], [0, 3], [4, 0]],
  ],
};
const NUMERALS = {
  major: ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'],
  minor: ['i', 'ii°', 'III', 'iv', 'V', 'VI', 'VII'],
};
// Beat lengths per bar (4/4). Every rhythm here has a note on beat 3, where a second chord may come in;
// the last bar settles on a long note.
const RHYTHMS = [[1, 1, 1, 1], [2, 1, 1], [1, 1, 2], [2, 2], [1, 1, 1, 1], [1, 1, 2]];
const FINAL_RHYTHMS = [[2, 2], [4], [1, 1, 2]];

// Scale degree d as a note; in minor the 7th is raised over V and when it leads to the tonic.
function phraseNote(tonic, scale, d, raise) {
  const n = degreeNote(tonic, scale, d);
  return scale === 'minor' && mod(d, 7) === 6 && raise ? { ...n, acc: n.acc + 1 } : n;
}

const progressionName = (prog, scale) => prog.map((bar) => bar.map((c) => NUMERALS[scale][c]).join(' ')).join(' | ');

export function makePhrase(spec, bars, rng, keys = KEYS[spec.scale]) {
  for (let t = 0; t < 500; t++) {
    const name = pick(rng, keys);
    const tonic = parseNote(`${name}4`); // right-hand register; the left hand works two octaves down
    if (midiOf(tonic) > 67) tonic.octave = 3;
    const prog = pick(rng, PROGRESSIONS[bars]);
    // Each chord with where it starts and how long it lasts.
    const chords = prog.flatMap((bar, b) => bar.map((c, k) => ({ chord: c, bar: b, beat: bar.length > 1 ? k * 2 : 0, len: 4 / bar.length })));
    const chordAt = (bar, beat) => [...chords].reverse().find((ch) => ch.bar === bar && ch.beat <= beat);

    // Right-hand melody as scale degrees from the tonic: a chord tone whenever the chord changes, steps between,
    // and an ending that settles on the last chord (the tonic itself when that chord is I).
    const notes = [];
    let cur = pick(rng, [2, 4, 7]);
    let ok = true;
    prog.forEach((bar, b) => {
      const last = b === prog.length - 1;
      const rhythm = pick(rng, (last ? FINAL_RHYTHMS : RHYTHMS).filter((r) => bar.length === 1 || r.length > 1));
      let beat = 0;
      rhythm.forEach((len, j) => {
        const ch = chordAt(b, beat);
        const tones = [0, 2, 4].map((x) => mod(ch.chord + x, 7));
        let d;
        if (last && j === rhythm.length - 1) {
          const goal = ch.chord === 0 ? [0] : tones;
          const near = [];
          for (let x = cur - 2; x <= cur + 2; x++) if (goal.includes(mod(x, 7)) && x !== cur) near.push(x);
          if (!near.length) { ok = false; return; }
          d = near.sort((a, c) => Math.abs(a - cur) - Math.abs(c - cur))[0];
        } else if (!notes.length) {
          // The first note: any note of the first chord, anywhere in the melody's range.
          const first = [];
          for (let x = 0; x <= 9; x++) if (tones.includes(mod(x, 7))) first.push(x);
          d = pick(rng, first);
        } else if (beat === ch.beat) {
          const near = [];
          for (let x = cur - 4; x <= cur + 4; x++) if (tones.includes(mod(x, 7)) && x !== cur) near.push(x);
          near.sort((a, c) => Math.abs(a - cur) - Math.abs(c - cur));
          d = pick(rng, near.slice(0, 2));
        } else {
          d = cur + pickWeighted(rng, [-2, -1, 1, 2], [1, 4, 4, 1]);
        }
        cur = d;
        notes.push({ d, bar: b, beat, len, chord: ch.chord });
        beat += len;
      });
    });
    if (!ok) continue;
    const rh = notes.map((x, i) => phraseNote(tonic, spec.scale, x.d, x.chord === 4 || notes[i + 1]?.d === x.d + 1));
    if (rh.some((n) => midiOf(n) < 60 || midiOf(n) > 81)) continue;

    // Left hand: each chord's root when it arrives, in whichever octave below middle C is nearest the last one.
    const span = { root: 0, fifth: 7, octave: 12 }[spec.lh];
    let prevBass = 45;
    const lh = chords.map((ch) => {
      const root = degreeNote(tonic, spec.scale, ch.chord);
      const options = [1, 2, 3].map((o) => ({ ...root, octave: o })).filter((n) => midiOf(n) >= 36 && midiOf(n) + span < 60);
      if (!options.length) return null;
      const bass = options.sort((x, y) => Math.abs(midiOf(x) - prevBass) - Math.abs(midiOf(y) - prevBass))[0];
      prevBass = midiOf(bass);
      const notesL = spec.lh === 'octave' ? [bass, transpose(bass, 'P8')]
        : spec.lh === 'fifth' ? stack([bass, phraseNote(tonic, spec.scale, ch.chord + 4, ch.chord === 4)]) : [bass];
      return { ...ch, notes: notesL };
    });
    if (lh.some((x) => !x)) continue;

    // Group into steps: the left hand sounds with the melody note that starts with its chord.
    const steps = notes.map((x, i) => {
      const li = lh.findIndex((ch) => ch.bar === x.bar && ch.beat === x.beat);
      return { bar: x.bar, beat: x.beat, len: x.len, chord: x.chord, lh: li, notes: li >= 0 ? [...lh[li].notes, rh[i]] : [rh[i]] };
    });
    return { tonic, prog, steps, lh };
  }
  throw new Error(`Could not build ${spec.key}`);
}

const BEAT = 0.6; // seconds per beat when the app plays a phrase

function phraseExercise(mode, spec, settings, rng, base) {
  const made = makePhrase(spec, settings.phraseBars, rng, keysFor(spec.scale, settings));
  const { tonic, prog, lh } = made;
  const steps = fingerPhrase(made.steps, lh);
  const keyName = `${noteName(tonic)} ${spec.scale}`;
  const numerals = progressionName(prog, spec.scale);
  const triad = [0, 2, 4].map((d) => degreeNote({ ...tonic, octave: 3 }, spec.scale, d));
  const lead = mode === 'ear-hands' ? 1.6 : 0; // key chord first when listening
  const playback = [
    ...(lead ? [{ midis: triad.map(midiOf), at: 0, dur: 1.1 }] : []),
    ...lh.map((ch) => ({ midis: ch.notes.map(midiOf), at: lead + (ch.bar * 4 + ch.beat) * BEAT, dur: ch.len * BEAT * 0.97 })),
    ...steps.map((st) => ({ midis: [midiOf(st.notes.at(-1))], at: lead + (st.bar * 4 + st.beat) * BEAT, dur: st.len * BEAT * 0.95 })),
  ];
  const ex = {
    ...base, check: 'steps', steps, split: 60, given: [], playback, keySig: keySignature(tonic, spec.scale),
    answer: steps.flatMap((st) => st.notes),
    answerTitle: `${numerals} in ${keyName}`,
    answerDetail: `${steps.length} melody notes over ${prog.length} bars, left hand ${LEFT_HAND[spec.lh]}`,
  };
  if (mode === 'read-hands') {
    return {
      ...ex, exact: true, title: `Play both hands, ${keyName}`,
      subtitle: 'Left hand on the bass staff, right hand on the treble staff. Play the notes in order; rhythm isn’t checked.',
    };
  }
  const first = steps[0].notes;
  if (settings.anyKey) {
    return {
      ...ex, title: 'Play back both hands',
      keySig: 0, // played back in any key, so no one key signature
      subtitle: `${prog.length} bars in a ${spec.scale} key, after the key chord. Start from any note.`,
      answerDetail: `${ex.answerDetail}, played in ${keyName}`,
    };
  }
  return {
    ...ex, hint: midiOf(first[0]), title: 'Play back both hands',
    subtitle: `${prog.length} bars in ${keyName}. Left hand on each chord, melody on top.` +
      (settings.showHint ? ` The bass starts on ${noteName(first[0], true)}.` : ''),
  };
}

const samePcs = (ms, want) => ms.length > 0 && ms.every((m) => want.some((w) => pcOf(w) === pcOf(m))) && want.every((w) => ms.some((m) => pcOf(m) === pcOf(w)));
const sameNotes = (ms, want) => ms.length === want.length && ms.every((m, i) => m === want[i]);

// Two hands. Exact (reading): the written notes on each side of the split. Otherwise the hands aren't pinned
// to a register: any cut of the played notes into a lower group (left hand, with the right bass) and an upper
// group (right hand) will do, so either hand can be played in any octave.
function handsMatch(played, wantL, wantR, split, strict) {
  const sorted = [...played].sort((a, b) => a - b);
  const low = sorted.filter((m) => m < split);
  const high = sorted.filter((m) => m >= split);
  if (strict) {
    const left = sameNotes(low, wantL);
    const right = sameNotes(high, wantR);
    return { ok: left && right, left, right };
  }
  const leftOk = (ms) => samePcs(ms, wantL) && pcOf(ms[0]) === pcOf(wantL[0]);
  for (let k = 1; k < sorted.length; k++) {
    if (leftOk(sorted.slice(0, k)) && samePcs(sorted.slice(k), wantR)) return { ok: true, left: true, right: true };
  }
  // No cut works: report each hand as heard around the written split.
  return { ok: false, left: leftOk(low), right: samePcs(high, wantR) };
}

// Suggested fingers for a phrase: the melody as one right-hand line; the left hand's bass line,
// or its dyads as hand shapes. Each note also says which staff it belongs on.
function fingerPhrase(steps, lh) {
  const melody = lineFingering(steps.map((st) => midiOf(st.notes.at(-1))), 'right');
  const bass = lh.every((ch) => ch.notes.length === 1) ? lineFingering(lh.map((ch) => midiOf(ch.notes[0])), 'left') : null;
  const shapes = lh.map((ch) => (bass ? null : chordFingering(ch.notes.map(midiOf), 'left')));
  return steps.map((st, i) => ({
    ...st,
    notes: st.notes.map((n, j) => {
      if (j === st.notes.length - 1) return { ...n, finger: melody[i], staff: 'treble' };
      return { ...n, finger: bass ? bass[st.lh] : shapes[st.lh][j], staff: 'bass' };
    }),
  }));
}

// One phrase step: are the notes played (any order) the notes wanted, hand by hand?
export function matchStep(got, want, split, strict) {
  const wantL = want.filter((m) => m < split);
  const wantR = want.filter((m) => m >= split);
  if (wantL.length && wantR.length) {
    const res = handsMatch(got, wantL, wantR, split, strict);
    // Octaves are free, so F♯2 + F♯3 could pass for "left hand F♯, right hand F♯": a step needs at least as many
    // notes as are written before it counts (doublings beyond that are fine).
    if (new Set(got).size < want.length) return { ok: false, left: res.left, right: res.right, hands: { left: res.left, right: res.right } };
    return { ...res, hands: { left: res.left, right: res.right } };
  }
  const sorted = [...got].sort((a, b) => a - b);
  const ok = strict ? sameNotes(sorted, want) : samePcs(sorted, want) && pcOf(sorted[0]) === pcOf(want[0]);
  return { ok, hands: null };
}

export function melodyDegrees(len, rng) {
  for (let t = 0; t < 500; t++) {
    // Open on any of the usual first notes: 1, 3 or 5 most often, also 2, 6, or the 7th or 5th below.
    const ds = [pickWeighted(rng, [0, 2, 4, 1, 5, -1, -3], [2, 2, 2, 1, 1, 1, 1])];
    while (ds.length < len - 1) {
      const prev = ds.at(-1);
      const lastMove = ds.length > 1 ? prev - ds.at(-2) : 0;
      let move;
      if (Math.abs(lastMove) >= 3 && rng() < 0.75) move = -Math.sign(lastMove); // recover from a leap by step
      else move = pickWeighted(rng, [-4, -3, -2, -1, 0, 1, 2, 3, 4], [1, 2, 5, 12, 1, 12, 5, 2, 1]);
      const next = prev + move;
      if (next >= -3 && next <= 9) ds.push(next);
    }
    const last = ds.at(-1);
    const home = Math.abs(last) <= Math.abs(last - 7) ? 0 : 7;
    if (last === home || Math.abs(last - home) > 2) continue; // end on the tonic, approached closely
    ds.push(home);
    return ds;
  }
  throw new Error('Could not build a melody');
}

function melodyNotes(spec, len, rng, keys) {
  const name = pick(rng, keys);
  const tonic = parseNote(`${name}4`);
  if (midiOf(tonic) > 66) tonic.octave = 3;
  const ds = melodyDegrees(len, rng);
  const notes = ds.map((d, i) => {
    const n = degreeNote(tonic, spec.scale, d);
    // Minor: raise the 7th when it leads up to the tonic (harmonic minor).
    const next = ds[i + 1];
    if (spec.scale === 'minor' && mod(d, 7) === 6 && next === d + 1) return { ...n, acc: n.acc + 1 };
    return n;
  });
  // Degree labels, e.g. 3 2 1 ♯7 1. The raised 7th in minor is marked.
  const degrees = ds.map((d, i) => (notes[i].acc !== degreeNote(tonic, spec.scale, d).acc ? '♯' : '') + (mod(d, 7) + 1));
  return { tonic, notes, degrees };
}

export function makeExercise(mode, spec, settings, rng = Math.random) {
  const base = { mode, statKey: spec.key, statLabel: spec.label, hint: null };
  const playChord = (ns, at = 0, dur = 1.8) => [{ midis: ns.map(midiOf), at, dur }];
  const playSeq = (ns, gap = 0.75) => ns.map((n, i) => ({ midis: [midiOf(n)], at: i * gap, dur: gap * 1.1 }));

  if (mode === 'chords' || mode === 'ear-chords') {
    const { root, notes } = chordNotes(spec, rng);
    const symbol = noteName(root) + CHORDS[spec.q].symbol;
    const detail = `${noteName(root)} ${CHORDS[spec.q].name}, ${INVERSION_NAMES[spec.inv]}`;
    const optional = chordOptional(root, spec.q);
    const ex = { ...base, check: 'set', answer: notes, optional, playback: playChord(notes), answerTitle: symbol, answerDetail: detail };
    if (mode === 'chords') {
      // Inversions show as slash chords in the big title (Am7/C), so the bass note can't be missed.
      const title = spec.inv ? `${symbol}/${noteName(notes[0])}` : symbol;
      return { ...ex, title, answerTitle: title, subtitle: detail, given: [] };
    }
    if (settings.anyKey) {
      return {
        ...ex, given: [], title: 'Play back the chord',
        subtitle: 'Start from any bass note. Only the chord type and inversion have to match.',
        answerTitle: cap(CHORDS[spec.q].name), answerDetail: `${INVERSION_NAMES[spec.inv]}, played as ${symbol}`,
      };
    }
    return {
      ...ex, given: [], hint: midiOf(notes[0]),
      title: 'Play back the chord',
      subtitle: settings.showHint ? `The lowest note is ${noteName(notes[0], true)}.` : 'Find the lowest note first, then build up.',
    };
  }

  if (mode === 'intervals' || mode === 'ear-intervals') {
    const [first, second] = intervalNotes(spec, rng);
    const sorted = midiOf(first) < midiOf(second) ? [first, second] : [second, first];
    const name = INTERVALS[spec.iv].name;
    const ex = { ...base, check: 'interval', answer: sorted, answerTitle: `${noteName(first)} → ${noteName(second)}`, answerDetail: cap(name) };
    if (mode === 'intervals') {
      return {
        ...ex, given: [first], playback: playSeq([first, second]),
        title: `${cap(name)} ${spec.dir === 'up' ? 'above' : 'below'} ${noteName(first)}`,
        subtitle: `Play ${noteName(first, true)} and the note a ${name} ${spec.dir === 'up' ? 'above' : 'below'} it.`,
      };
    }
    const playback = spec.dir === 'harmonic' ? playChord([first, second], 0, 1.6) : playSeq([first, second], 0.9);
    if (settings.anyKey) {
      return {
        ...ex, given: [], playback, title: 'Play back the interval',
        subtitle: `${cap(DIRECTION_TEXT[spec.dir])}. Play it from any note.`,
        answerTitle: cap(name), answerDetail: `${DIRECTION_TEXT[spec.dir]}, played as ${ex.answerTitle}`,
      };
    }
    return {
      ...ex, given: [], hint: midiOf(first), playback,
      title: 'Play back the interval',
      subtitle: `${cap(DIRECTION_TEXT[spec.dir])}.` + (settings.showHint ? ` It starts on ${noteName(first, true)}.` : ''),
    };
  }

  if (mode === 'technique') {
    const keys = spec.kind === 'chromatic' ? chromaticStarts(settings) : keysFor(spec.scale, settings);
    return { ...base, ...makeTechnique(spec, settings, keys, rng) };
  }
  if ((mode === 'ear-hands' || mode === 'read-hands') && spec.kind === 'phrase') {
    return phraseExercise(mode, spec, settings, rng, base);
  }
  if (mode === 'ear-hands' || mode === 'read-hands') {
    const { root, lh, rh } = handsNotes(spec, rng);
    const symbol = noteName(root) + CHORDS[spec.q].symbol;
    const lhText = lh.map((n) => noteName(n, true)).join(' ');
    const rhText = rh.map((n) => noteName(n, true)).join(' ');
    const ex = {
      ...base, check: 'hands', lh, rh, answer: [...lh, ...rh],
      split: Math.ceil((midiOf(lh.at(-1)) + midiOf(rh[0])) / 2),
      playback: playChord([...lh, ...rh], 0, 2.2),
      answerTitle: symbol, answerDetail: `left hand ${lhText}, right hand ${rhText}`,
    };
    if (mode === 'read-hands') {
      const lf = chordFingering(lh.map(midiOf), 'left');
      const rf = chordFingering(rh.map(midiOf), 'right');
      return {
        ...ex, exact: true,
        given: [...lh.map((n, i) => ({ ...n, finger: lf[i], staff: 'bass' })), ...rh.map((n, i) => ({ ...n, finger: rf[i], staff: 'treble' }))],
        title: 'Play both hands', subtitle: 'Left hand on the bass staff, right hand on the treble staff.',
      };
    }
    if (settings.anyKey) {
      return {
        ...ex, given: [], title: 'Play back both hands',
        subtitle: 'Start from any bass note. The left hand plays the bass, the right hand the chord above it.',
        answerTitle: cap(CHORDS[spec.q].name), answerDetail: `left hand ${LEFT_HAND[spec.lh]}, played as ${symbol}`,
      };
    }
    return {
      ...ex, given: [], hint: midiOf(lh[0]), title: 'Play back both hands',
      subtitle: 'Left hand plays the bass, right hand the chord above it.' +
        (settings.showHint ? ` The bass is ${noteName(lh[0], true)}.` : ''),
    };
  }

  const { tonic, notes, degrees } = melodyNotes(spec, settings.melodyLength, rng, keysFor(spec.scale, settings));
  const triad = [0, 2, 4].map((d) => degreeNote({ ...tonic, octave: tonic.octave - 1 }, spec.scale, d));
  const keyName = `${noteName(tonic)} ${spec.scale}`;
  const names = notes.map((n) => noteName(n)).join(' ');
  if (settings.anyKey) {
    return {
      ...base, check: 'sequence', answer: notes, given: [],
      playback: [...playChord(triad, 0, 1.2), ...playSeq(notes, 0.7).map((e) => ({ ...e, at: e.at + 1.7 }))],
      title: 'Play back the melody',
      subtitle: `${notes.length} notes in a ${spec.scale} key, after the key chord. Play it from any note.`,
      answerTitle: degrees.join(' '), answerDetail: `${spec.scale} scale degrees, played as ${names} in ${keyName}`,
    };
  }
  return {
    ...base, check: 'sequence', answer: notes, given: [], hint: midiOf(notes[0]),
    playback: [...playChord(triad, 0, 1.2), ...playSeq(notes, 0.7).map((e) => ({ ...e, at: e.at + 1.7 }))],
    title: 'Play back the melody',
    subtitle: `${keyName}, ${notes.length} notes. You'll hear the key chord first.` +
      (settings.showHint ? ` It starts on ${noteName(notes[0], true)}.` : ''),
    answerTitle: names, answerDetail: keyName, keySig: keySignature(tonic, spec.scale),
  };
}

// played: MIDI notes in press order. anyKey: the answer may be played from any starting note.
// Returns { status: 'pending' | 'right' | 'wrong', marks: [{ midi, ok }] }.
export function judge(ex, played, strict, anyKey = false) {
  if (ex.check === 'hands') return judgeHands(ex, played, strict || ex.exact, anyKey);
  let ans = ex.answer.map(midiOf);
  let opt = (ex.optional ?? []).map(midiOf);
  if (anyKey && played.length) {
    // Move the answer to where the player is: their first melody note, or their lowest note.
    const shift = (ex.check === 'sequence' ? played[0] : Math.min(...played)) - ans[0];
    ans = ans.map((m) => m + shift);
    opt = opt.map((m) => m + shift);
  }
  const ansPcs = new Set(ans.map(pcOf));
  const optPcs = new Set(opt.map(pcOf));

  if (ex.check === 'sequence') {
    const marks = played.map((m, i) => ({ midi: m, ok: i < ans.length && (strict ? m === ans[i] : pcOf(m) === pcOf(ans[i])) }));
    if (!marks.every((x) => x.ok)) return { status: 'wrong', marks };
    return { status: played.length >= ans.length ? 'right' : 'pending', marks };
  }

  const marks = played.map((m) => ({ midi: m, ok: strict ? ans.includes(m) : ansPcs.has(pcOf(m)) || optPcs.has(pcOf(m)) }));
  // In any key the bass can still move, so don't colour notes until the answer is complete.
  const pending = { status: 'pending', marks: anyKey ? played.map((m) => ({ midi: m, ok: true })) : marks };
  if (ex.check === 'set' && !strict) {
    // Wait until every required tone is down, unless a stray note already makes it wrong.
    const playedPcs = new Set(played.map(pcOf));
    const complete = [...ansPcs].every((p) => playedPcs.has(p));
    const stray = marks.some((x) => !x.ok) && (!anyKey || played.length >= ans.length);
    if (!complete && !stray && played.length < ans.length + optPcs.size) return pending;
  } else if (played.length < ans.length) {
    return pending;
  }

  const sorted = [...played].sort((a, b) => a - b);
  let right;
  if (strict) {
    right = sorted.length === ans.length && sorted.every((m, i) => m === ans[i]);
  } else if (ex.check === 'interval') {
    right = sorted[1] - sorted[0] === ans[1] - ans[0] && pcOf(sorted[0]) === pcOf(ans[0]);
  } else {
    const playedPcs = new Set(sorted.map(pcOf));
    right = [...ansPcs].every((p) => playedPcs.has(p)) && marks.every((x) => x.ok) && pcOf(sorted[0]) === pcOf(ans[0]);
  }
  if (!right && marks.every((x) => x.ok)) {
    // Right note names but wrong shape: blame the bass for chords, the top note for intervals.
    const culprit = ex.check === 'interval' ? sorted.at(-1) : sorted[0];
    marks.find((x) => x.midi === culprit).ok = false;
  }
  return { status: right ? 'right' : 'wrong', marks };
}

// Two-hand chords. Each hand is judged on its own (see handsMatch).
function judgeHands(ex, played, strict, anyKey) {
  let lh = ex.lh.map(midiOf);
  let rh = ex.rh.map(midiOf);
  let split = ex.split;
  if (anyKey && played.length) {
    const shift = Math.min(...played) - lh[0];
    lh = lh.map((m) => m + shift);
    rh = rh.map((m) => m + shift);
    split += shift;
  }
  const lhPcs = new Set(lh.map(pcOf));
  const rhPcs = new Set(rh.map(pcOf));
  // Exact: the right note on the right side. Otherwise any note name from either hand is fine to colour.
  const fits = (m) => (strict
    ? (m < split ? lh : rh).includes(m)
    : lhPcs.has(pcOf(m)) || rhPcs.has(pcOf(m)));
  const marks = played.map((m) => ({ midi: m, ok: fits(m) }));
  const pending = { status: 'pending', marks: anyKey ? played.map((m) => ({ midi: m, ok: true })) : marks };
  const total = lh.length + rh.length;
  if (strict && played.length < total) return pending;
  const { ok, left, right } = handsMatch(played, lh, rh, split, strict);
  if (ok && new Set(played).size < total) return pending; // as many notes as written, at least (see matchStep)
  if (!ok && !strict) {
    // Right as soon as the notes split into a correct left and right hand. Wrong once enough notes are down and
    // one belongs to neither hand or the lowest isn't the bass; otherwise wait (a hand may still be coming,
    // or doubling notes in octaves).
    const stray = played.some((m) => !fits(m));
    const bassWrong = pcOf(Math.min(...played)) !== pcOf(lh[0]);
    if (played.length < total || (!stray && !bassWrong && played.length < total + 2)) return pending;
  }
  if (!ok && !left) marks.find((x) => x.midi === Math.min(...played)).ok = false; // point at the bass
  return { status: ok ? 'right' : 'wrong', marks, hands: { left, right } };
}
