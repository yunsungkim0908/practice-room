// Hanon-style technique: scales, arpeggios and broken triads up the scale, in any key,
// hands an octave apart (or one hand), with suggested fingering on every note.
import { degreeNote, keySignature, midiOf, mod, noteName, parseNote, spellMidi } from './theory.js';
import { arpeggioFingering, chromaticFingering, isBlack, scaleFingering } from './fingering.js';

export const TECHNIQUE = {
  scale: 'scales',
  arpeggio: 'arpeggios',
  triads: 'triads up the scale (not in Hanon)',
  chromatic: 'chromatic scales',
};
const HANDS_TEXT = { both: 'hands together', right: 'right hand', left: 'left hand' };
const NOTE_LEN = 0.5;      // beats per note (eighth notes, eight to a bar; chromatic scales run twelve)
const SECONDS_PER_BEAT = 0.6;

// Chromatic: sharps on the way up and flats on the way down, as it's usually written; the starting note keeps its name.
function chromaticLine(tonic, semitones) {
  const start = midiOf(tonic);
  const top = Math.max(...semitones);
  return semitones.map((x, i) => {
    const down = i > semitones.indexOf(top);
    return spellMidi(start + x, [tonic], down);
  });
}

// Harmonic minor for scales and arpeggios; for broken triads, natural minor with a raised 7th in V and vii°.
// Scale degree d. Harmonic minor raises the 7th; melodic minor raises the 6th and 7th going up (`raise`) and
// falls back to the natural minor coming down, as in Hanon's "2." minor scales.
function noteAt(tonic, scale, d, raise) {
  const n = degreeNote(tonic, scale === 'major' ? 'major' : 'minor', d);
  const deg = mod(d, 7);
  const up = raise && (deg === 6 || (scale === 'melodic' && deg === 5));
  return scale !== 'major' && up ? { ...n, acc: n.acc + 1 } : n;
}

// The right-hand line as scale degrees, plus fixed fingers where the exercise has a traditional pattern.
function plan(kind, octaves) {
  if (kind === 'chromatic') {
    // Every semitone up and back down (Hanon No. 40, at an octave).
    const up = Array.from({ length: 12 * octaves + 1 }, (_, i) => i);
    return { semitones: [...up, ...up.slice(0, -1).reverse()] };
  }
  const top = 7 * octaves;
  if (kind === 'scale') {
    const up = Array.from({ length: top + 1 }, (_, i) => i);
    // raise(i): true on the way up (melodic minor uses it; harmonic minor raises its 7th both ways anyway).
    return { degrees: [...up, ...up.slice(0, -1).reverse()], raise: (i, scale) => scale !== 'melodic' || i <= top };
  }
  if (kind === 'arpeggio') {
    const up = [];
    for (let d = 0; d <= top; d++) if ([0, 2, 4].includes(mod(d, 7))) up.push(d);
    return { degrees: [...up, ...up.slice(0, -1).reverse()], raise: () => true };
  }
  // Triads up the scale: root–3rd–5th–3rd on each degree, then the top tonic.
  const degrees = [];
  const raised = [];
  for (let d = 0; d < top; d++) {
    for (const x of [0, 2, 4, 2]) {
      degrees.push(d + x);
      raised.push([4, 6].includes(mod(d, 7))); // V and vii° take the leading tone
    }
  }
  degrees.push(top);
  raised.push(false);
  // Each group is root–3rd–5th–3rd: right hand 1-3-5-3, left hand 5-3-1-3, except that the thumb stays off
  // black keys: a black root takes 2 in the right hand (2-3-5-3), a black 5th takes 2 in the left (5-3-2-3).
  // This one isn't Hanon's, so the fingering is the app's suggestion, not a book's.
  const group = (hand, root, fifth) => (hand === 'right'
    ? [isBlack(root) ? 2 : 1, 3, 5, 3]
    : [5, 3, isBlack(fifth) ? 2 : 1, 3]);
  return {
    degrees,
    raise: (i) => raised[i],
    fingers: (hand, midis) => [
      ...degrees.slice(0, -1).map((_, i) => group(hand, midis[i - (i % 4)], midis[i - (i % 4) + 2])[i % 4]),
      hand === 'right' ? 2 : 4,
    ],
  };
}

// The keyboards we fit exercises to: 61 keys (C2 to C7) or a full 88 (A0 to C8).
export const KEY_RANGES = { 61: [36, 96], 88: [21, 108] };

// Hands together an octave apart over 4 octaves spans five octaves of keys: more than a 61-key keyboard
// has in every key but C. There, 4 octaves is for one hand at a time.
export const maxOctaves = (settings) => (settings.keyRange === 88 || settings.techHands !== 'both' ? 4 : 3);

export function makeTechnique(spec, settings, keys, rng) {
  const key = keys[Math.floor(rng() * keys.length)];
  const wanted = Math.min(settings.techOctaves, maxOctaves(settings));
  const hands = settings.techHands;
  const tonic = parseNote(`${key}4`);
  const apart = 1; // hands an octave apart, as scales are played
  const shifted = (ns, k) => ns.map((n) => ({ ...n, octave: n.octave + k }));

  // Place the exercise as close to middle C as the keyboard allows (on an 88-key piano, still inside C2 to C7
  // when it fits there). If the range asked for doesn't fit this key on the keyboard at all, use the longest
  // range that does, and say so.
  const ranges = [KEY_RANGES[61], ...(settings.keyRange === 88 ? [KEY_RANGES[88]] : [])];
  let placed = null;
  for (let octaves = wanted; octaves >= 1 && !placed; octaves--) {
    const { degrees, raise, fingers, semitones } = plan(spec.kind, octaves);
    const line = semitones ? chromaticLine(tonic, semitones) : degrees.map((d, i) => noteAt(tonic, spec.scale, d, raise(i, spec.scale)));
    const playing = (k) => [...(hands !== 'left' ? shifted(line, k) : []), ...(hands !== 'right' ? shifted(line, k - apart) : [])];
    for (const [lo, hi] of ranges) {
      const down = [0, -1, 1, -2, 2].find((k) => playing(k).every((n) => midiOf(n) >= lo && midiOf(n) <= hi));
      if (down !== undefined) { placed = { octaves, fingers, line, down }; break; }
    }
  }
  const { octaves, fingers, line, down } = placed;
  const rh = shifted(line, down);
  const lh = shifted(line, down - apart);
  const fingerFor = (hand, line) => {
    if (fingers) return fingers(hand, line.map(midiOf));
    if (spec.kind === 'chromatic') return chromaticFingering(line.map(midiOf), hand);
    if (spec.kind === 'scale') {
      const oneOctave = [0, 1, 2, 3, 4, 5, 6].map((d) => midiOf(line[d]));
      return scaleFingering(oneOctave, hand, octaves);
    }
    return arpeggioFingering(midiOf(line[0]), spec.scale, hand, octaves);
  };
  const rf = fingerFor('right', rh);
  const lf = fingerFor('left', lh);

  // Twelve notes to a bar for chromatic scales (as Hanon writes them), eight for the rest.
  const len = spec.kind === 'chromatic' ? 1 / 3 : NOTE_LEN;
  const steps = rh.map((n, i) => {
    const notes = [];
    if (hands !== 'right') notes.push({ ...lh[i], finger: lf[i], staff: 'bass' });
    if (hands !== 'left') notes.push({ ...n, finger: rf[i], staff: 'treble' });
    return {
      notes,
      bar: Math.floor((i * len) / 4),
      beat: (i * len) % 4,
      len,
      split: midiOf(n) - 6, // halfway between the hands
    };
  });

  const SCALE_NAME = { major: 'major', minor: 'harmonic minor', melodic: 'melodic minor' };
  const keyName = `${noteName(tonic)} ${spec.kind === 'scale' ? SCALE_NAME[spec.scale] : spec.scale === 'major' ? 'major' : 'minor'}`;
  const what = {
    scale: `${keyName} scale`,
    arpeggio: `${keyName} arpeggio`,
    triads: `${keyName} triads up the scale`,
    chromatic: `Chromatic scale from ${noteName(tonic)}`,
  }[spec.kind];
  const range = `${octaves} octave${octaves > 1 ? 's' : ''}`;
  const shortened = octaves < wanted
    ? ` ${wanted} octaves won’t fit ${settings.keyRange === 88 ? 'the keyboard' : 'C2 to C7'} in ${noteName(tonic)} ${spec.scale}, so this goes ${octaves}.`
    : '';
  const handsText = hands === 'both' ? 'hands together' : HANDS_TEXT[hands];
  const shape = spec.kind === 'triads' ? `Up ${range}` : `Up ${range} and back down`;
  return {
    check: 'steps', exact: true, technique: true, steps, given: [], hint: null, split: 0,
    keySig: spec.kind === 'chromatic' ? 0 : keySignature(tonic, spec.scale), // Hanon writes chromatic scales without one
    answer: steps.flatMap((st) => st.notes),
    title: `${what}, ${range}`, // how far it goes is part of the exercise's name
    subtitle: `${shape}, ${handsText}.${shortened}${spec.kind === 'triads' ? ' (Not one of Hanon’s exercises.)' : ''} Suggested fingers are above the right hand and below the left.`,
    answerTitle: `${what}, ${range}`, answerDetail: `${shape.toLowerCase()}, ${handsText}`,
    playback: steps.map((st, i) => ({ midis: st.notes.map(midiOf), at: i * len * SECONDS_PER_BEAT, dur: len * SECONDS_PER_BEAT * 0.95 })),
  };
}
