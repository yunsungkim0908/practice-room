// Pitch spelling, intervals, chords and scales.
// A spelled note is { letter: 0-6 (C..B), acc: -2..2, octave } — scientific pitch, C4 = MIDI 60.

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const ACC_TEXT = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };

export const mod = (n, m) => ((n % m) + m) % m;
export const pcOf = (midi) => mod(midi, 12);

export function midiOf(n) {
  return 12 * (n.octave + 1) + LETTER_PC[n.letter] + n.acc;
}

// Diatonic position: one step per letter. C4 = 28, E4 = 30.
export function staffPos(n) {
  return n.octave * 7 + n.letter;
}

export function noteName(n, withOctave = false) {
  return LETTERS[n.letter] + ACC_TEXT[n.acc] + (withOctave ? n.octave : '');
}

export function parseNote(str) {
  const m = /^([A-G])(bb|b|##|#|x)?(-?\d+)?$/.exec(str);
  if (!m) throw new Error(`Bad note: ${str}`);
  const acc = { bb: -2, b: -1, '#': 1, '##': 2, x: 2 }[m[2]] ?? 0;
  return { letter: LETTERS.indexOf(m[1]), acc, octave: m[3] === undefined ? 4 : Number(m[3]) };
}

export const INTERVALS = {
  m2: { steps: 1, semis: 1, name: 'minor 2nd' },
  M2: { steps: 1, semis: 2, name: 'major 2nd' },
  m3: { steps: 2, semis: 3, name: 'minor 3rd' },
  M3: { steps: 2, semis: 4, name: 'major 3rd' },
  P4: { steps: 3, semis: 5, name: 'perfect 4th' },
  A4: { steps: 3, semis: 6, name: 'augmented 4th' },
  d5: { steps: 4, semis: 6, name: 'diminished 5th' },
  P5: { steps: 4, semis: 7, name: 'perfect 5th' },
  A5: { steps: 4, semis: 8, name: 'augmented 5th' },
  m6: { steps: 5, semis: 8, name: 'minor 6th' },
  M6: { steps: 5, semis: 9, name: 'major 6th' },
  d7: { steps: 6, semis: 9, name: 'diminished 7th' },
  m7: { steps: 6, semis: 10, name: 'minor 7th' },
  M7: { steps: 6, semis: 11, name: 'major 7th' },
  P8: { steps: 7, semis: 12, name: 'octave' },
  m9: { steps: 8, semis: 13, name: 'minor 9th' },
  M9: { steps: 8, semis: 14, name: 'major 9th' },
  A9: { steps: 8, semis: 15, name: 'augmented 9th' },
  P11: { steps: 10, semis: 17, name: 'perfect 11th' },
  A11: { steps: 10, semis: 18, name: 'augmented 11th' },
  m13: { steps: 12, semis: 20, name: 'minor 13th' },
  M13: { steps: 12, semis: 21, name: 'major 13th' },
  P1: { steps: 0, semis: 0, name: 'unison' },
};

// Move a note by a number of letter steps and semitones (both may be negative).
export function transposeBy(n, steps, semis) {
  const total = n.letter + steps;
  const letter = mod(total, 7);
  const octave = n.octave + Math.floor(total / 7);
  return { letter, acc: midiOf(n) + semis - (12 * (octave + 1) + LETTER_PC[letter]), octave };
}

export function transpose(n, ivName, dir = 1) {
  const iv = INTERVALS[ivName];
  return transposeBy(n, dir * iv.steps, dir * iv.semis);
}

export const shiftOctave = (n, k) => ({ ...n, octave: n.octave + k });

// ivs: the tones you must play (also the voicing we play back). opt: tones that are fine to add or leave out.
// group: how the practice-set picker sorts them. rootOnly: no inversions offered.
export const CHORDS = {
  maj: { group: 'Triads', name: 'major', symbol: '', ivs: ['P1', 'M3', 'P5'] },
  min: { group: 'Triads', name: 'minor', symbol: 'm', ivs: ['P1', 'm3', 'P5'] },
  dim: { group: 'Triads', name: 'diminished', symbol: '°', ivs: ['P1', 'm3', 'd5'] },
  aug: { group: 'Triads', name: 'augmented', symbol: '+', ivs: ['P1', 'M3', 'A5'] },
  sus2: { group: 'Triads', name: 'sus2', symbol: 'sus2', ivs: ['P1', 'M2', 'P5'], rootOnly: true },
  sus4: { group: 'Triads', name: 'sus4', symbol: 'sus4', ivs: ['P1', 'P4', 'P5'], rootOnly: true },
  maj7: { group: 'Sevenths', name: 'major 7th', symbol: 'maj7', ivs: ['P1', 'M3', 'P5', 'M7'] },
  dom7: { group: 'Sevenths', name: 'dominant 7th', symbol: '7', ivs: ['P1', 'M3', 'P5', 'm7'] },
  min7: { group: 'Sevenths', name: 'minor 7th', symbol: 'm7', ivs: ['P1', 'm3', 'P5', 'm7'] },
  hdim7: { group: 'Sevenths', name: 'half-diminished 7th', symbol: 'm7♭5', ivs: ['P1', 'm3', 'd5', 'm7'] },
  dim7: { group: 'Sevenths', name: 'diminished 7th', symbol: '°7', ivs: ['P1', 'm3', 'd5', 'd7'] },
  mMaj7: { group: 'Sevenths', name: 'minor-major 7th', symbol: 'm(maj7)', ivs: ['P1', 'm3', 'P5', 'M7'] },
  dom7sus4: { group: 'Sevenths', name: 'dominant 7th sus4', symbol: '7sus4', ivs: ['P1', 'P4', 'P5', 'm7'], rootOnly: true },
  aug7: { group: 'Sevenths', name: 'augmented 7th', symbol: '7♯5', ivs: ['P1', 'M3', 'A5', 'm7'] },
  maj6: { group: '6ths and added notes', name: 'major 6th', symbol: '6', ivs: ['P1', 'M3', 'P5', 'M6'], rootOnly: true },
  min6: { group: '6ths and added notes', name: 'minor 6th', symbol: 'm6', ivs: ['P1', 'm3', 'P5', 'M6'], rootOnly: true },
  add9: { group: '6ths and added notes', name: 'added 9th', symbol: 'add9', ivs: ['P1', 'M3', 'P5', 'M9'], rootOnly: true },
  six9: { group: '6ths and added notes', name: '6/9', symbol: '6/9', ivs: ['P1', 'M3', 'M6', 'M9'], opt: ['P5'], rootOnly: true },
  dom9: { group: 'Extended', name: 'dominant 9th', symbol: '9', ivs: ['P1', 'M3', 'm7', 'M9'], opt: ['P5'], rootOnly: true },
  min9: { group: 'Extended', name: 'minor 9th', symbol: 'm9', ivs: ['P1', 'm3', 'm7', 'M9'], opt: ['P5'], rootOnly: true },
  maj9: { group: 'Extended', name: 'major 9th', symbol: 'maj9', ivs: ['P1', 'M3', 'M7', 'M9'], opt: ['P5'], rootOnly: true },
  dom9sus4: { group: 'Extended', name: '9th sus4', symbol: '9sus4', ivs: ['P1', 'P4', 'm7', 'M9'], opt: ['P5'], rootOnly: true },
  min11: { group: 'Extended', name: 'minor 11th', symbol: 'm11', ivs: ['P1', 'm3', 'm7', 'M9', 'P11'], opt: ['P5'], rootOnly: true },
  dom13: { group: 'Extended', name: 'dominant 13th', symbol: '13', ivs: ['P1', 'M3', 'm7', 'M13'], opt: ['P5', 'M9'], rootOnly: true },
  min13: { group: 'Extended', name: 'minor 13th', symbol: 'm13', ivs: ['P1', 'm3', 'm7', 'M9', 'M13'], opt: ['P5', 'P11'], rootOnly: true },
  maj13: { group: 'Extended', name: 'major 13th', symbol: 'maj13', ivs: ['P1', 'M3', 'M7', 'M13'], opt: ['P5', 'M9'], rootOnly: true },
  dom7b9: { group: 'Altered', name: 'dominant 7th ♭9', symbol: '7♭9', ivs: ['P1', 'M3', 'm7', 'm9'], opt: ['P5'], rootOnly: true },
  dom7s9: { group: 'Altered', name: 'dominant 7th ♯9', symbol: '7♯9', ivs: ['P1', 'M3', 'm7', 'A9'], opt: ['P5'], rootOnly: true },
  dom7s11: { group: 'Altered', name: 'dominant 7th ♯11', symbol: '7♯11', ivs: ['P1', 'M3', 'P5', 'm7', 'A11'], opt: ['M9'], rootOnly: true },
  dom7b13: { group: 'Altered', name: 'dominant 7th ♭13', symbol: '7♭13', ivs: ['P1', 'M3', 'P5', 'm7', 'm13'], opt: ['M9'], rootOnly: true },
  maj7s11: { group: 'Altered', name: 'major 7th ♯11', symbol: 'maj7♯11', ivs: ['P1', 'M3', 'M7', 'A11'], opt: ['P5', 'M9'], rootOnly: true },
};

export const INVERSION_NAMES = ['root position', '1st inversion', '2nd inversion', '3rd inversion'];

// Root-position chord tones, then rotate the lowest `inversion` notes up an octave.
export function buildChord(root, quality, inversion = 0) {
  const tones = CHORDS[quality].ivs.map((iv) => transpose(root, iv));
  for (let i = 0; i < inversion; i++) tones.push(shiftOctave(tones.shift(), 1));
  return tones;
}

export const chordOptional = (root, quality) => (CHORDS[quality].opt ?? []).map((iv) => transpose(root, iv));

// Candidate spellings for each pitch class (no E#, B#, Cb, Fb roots).
export const SPELLINGS = [
  ['C'], ['C#', 'Db'], ['D'], ['Eb', 'D#'], ['E'], ['F'],
  ['F#', 'Gb'], ['G'], ['Ab', 'G#'], ['A'], ['Bb', 'A#'], ['B'],
].map((list) => list.map((s) => parseNote(s)));

// How awkward a spelling reads: accidentals count, oddities like E# or Cb count extra,
// double accidentals are ruled out.
export function spellingCost(notes) {
  let cost = 0;
  for (const n of notes) {
    if (Math.abs(n.acc) > 1) return Infinity;
    cost += Math.abs(n.acc);
    const name = noteName(n);
    if (['E♯', 'B♯', 'C♭', 'F♭'].includes(name)) cost += 1.5;
  }
  return cost;
}

// Pick the most readable spelling of a root for the given notes-builder; null if none is clean.
export function bestRoot(pc, build) {
  let best = null;
  for (const cand of SPELLINGS[pc]) {
    const cost = spellingCost(build(cand));
    if (cost < Infinity && (!best || cost < best.cost)) best = { root: cand, cost };
  }
  return best && best.root;
}

export const SCALES = {
  major: ['P1', 'M2', 'M3', 'P4', 'P5', 'M6', 'M7'],
  minor: ['P1', 'M2', 'm3', 'P4', 'P5', 'm6', 'm7'],
};

// Scale degree d (0 = tonic, may be negative or >= 7) in a key.
export function degreeNote(tonic, scale, d) {
  return shiftOctave(transpose(tonic, SCALES[scale][mod(d, 7)]), Math.floor(d / 7));
}

// Spell an arbitrary MIDI note, borrowing spellings from `context` notes when the pitch class matches.
export function spellMidi(midi, context = [], preferFlats = false) {
  const hit = context.find((n) => pcOf(midiOf(n)) === pcOf(midi));
  if (hit) {
    const base = { ...hit, octave: 0 };
    return { ...hit, octave: Math.round((midi - midiOf(base)) / 12) };
  }
  const opts = SPELLINGS[pcOf(midi)];
  const pick = opts.length > 1 && preferFlats !== (opts[0].acc < 0) ? opts[1] : opts[0];
  const base = { ...pick, octave: 0 };
  return { ...pick, octave: Math.round((midi - midiOf(base)) / 12) };
}

// Key signature for a key: the number of sharps (positive) or flats (negative) in its scale.
// Minor keys use the natural minor, so a raised 6th or 7th is written as an accidental, as in printed music.
export function keySignature(tonic, scale) {
  const kind = scale === 'major' ? 'major' : 'minor';
  return [0, 1, 2, 3, 4, 5, 6].reduce((sum, d) => sum + degreeNote(tonic, kind, d).acc, 0);
}
