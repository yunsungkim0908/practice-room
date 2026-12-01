// Finger suggestions (1 = thumb … 5 = little finger) for either hand.
//   scaleFingering: the standard scale rule — thumbs on white keys, in groups of 3 and 4 fingers,
//                   crossing right after a black key where possible. Reproduces the usual book fingerings.
//   chordFingering: the most comfortable hand shape for a block chord.
//   arpeggioFingering: root-position arpeggios as printed in Hanon No. 41, in every key.
//   lineFingering:  any other single line (melodies, bass lines), by dynamic programming over a cost
//                   model after Parncutt et al. (1997): penalties for stretches, cramped spans, thumbs on
//                   black keys and awkward crossings. These are sensible suggestions, not a teacher's edition.
// The left hand is handled as the right hand's mirror image: negate the pitches and the same rules apply.
import { mod } from './theory.js';

export const isBlack = (m) => [1, 3, 6, 8, 10].includes(mod(m, 12));

// Comfortable spans in semitones between two fingers of the right hand, lower finger first
// (Parncutt's table, with 2–3 on a third and 3–5 on a fourth counted as relaxed, as in arpeggios):
// [min practical, min comfortable, min relaxed, max relaxed, max comfortable, max practical].
// Negative spans mean the higher-numbered finger is below (a crossing over the thumb).
const SPANS = {
  12: [-8, -6, 1, 5, 8, 10], 13: [-7, -5, 3, 7, 10, 12], 14: [-5, -3, 5, 9, 12, 14], 15: [-2, -1, 7, 10, 13, 15],
  23: [1, 1, 1, 3, 4, 5], 24: [1, 1, 3, 4, 5, 7], 25: [2, 2, 5, 6, 8, 10],
  34: [1, 1, 1, 2, 2, 4], 35: [1, 1, 3, 5, 6, 7], 45: [1, 1, 1, 2, 3, 5],
};
const IMPOSSIBLE = 100;

// Cost of moving (right hand) from pitch a with finger f to pitch b with finger g. Pitches may be mirrored.
function stepCost(a, f, b, g, blackA, blackB) {
  if (a === b) return f === g ? 0 : 1;
  if (f === g) return IMPOSSIBLE;
  const [lo, hi, span] = f < g ? [f, g, b - a] : [g, f, a - b];
  const s = SPANS[`${lo}${hi}`];
  if (span < s[0] || span > s[5]) return IMPOSSIBLE;
  const thumb = lo === 1 ? 2 : 1;
  let c = 0;
  if (span < s[1]) c += 2 * (s[1] - span);
  if (span > s[4]) c += 2 * (span - s[4]);
  if (span > s[3]) c += thumb * (span - s[3]);
  if (span >= 0) {
    if (span < s[2]) c += thumb * (s[2] - span);
  } else {
    // Thumb passing under 3 or 4 (or those fingers over the thumb) is normal; under 2 it's cramped.
    // Either way it's awkward when the thumb has to land on a black key.
    const thumbBlack = f === 1 ? blackA : blackB;
    c += 2 + (hi === 2 ? 2 : 0) + (thumbBlack ? 3 : 0);
  }
  return c;
}

function noteCost(f, black) {
  let c = f >= 4 ? 0.5 : 0;            // weaker fingers
  if (black && f === 1) c += 2;        // thumb on a black key
  if (black && f === 5) c += 0.5;
  return c;
}

// midis: one line in playing order. Returns a finger per note.
export function lineFingering(midis, hand = 'right') {
  if (!midis.length) return [];
  const p = midis.map((m) => (hand === 'left' ? -m : m));
  const black = midis.map(isBlack);
  const n = p.length;
  const FINGERS = [1, 2, 3, 4, 5];
  // Turning points: the top of a right-hand line wants a high finger, the bottom wants a low one
  // (in mirrored pitches this covers the left hand too).
  const turnCost = (i, f) => {
    if (n < 2) return 0;
    const top = (i === 0 || p[i] > p[i - 1]) && (i === n - 1 || p[i + 1] < p[i]);
    const bottom = (i === 0 || p[i] < p[i - 1]) && (i === n - 1 || p[i + 1] > p[i]);
    if (top && f <= 2) return 3;
    if (bottom && f >= 3) return 1;
    return 0;
  };
  let cost = FINGERS.map((f) => noteCost(f, black[0]) + turnCost(0, f));
  const back = [];
  for (let i = 1; i < n; i++) {
    const next = [];
    const from = [];
    for (const g of FINGERS) {
      let best = Infinity;
      let arg = 1;
      for (const f of FINGERS) {
        const c = cost[f - 1] + stepCost(p[i - 1], f, p[i], g, black[i - 1], black[i]);
        if (c < best) { best = c; arg = f; }
      }
      next.push(best + noteCost(g, black[i]) + turnCost(i, g));
      from.push(arg);
    }
    cost = next;
    back.push(from);
  }
  let f = cost.indexOf(Math.min(...cost)) + 1;
  const out = [f];
  for (let i = n - 2; i >= 0; i--) {
    f = back[i][f - 1];
    out.unshift(f);
  }
  return out;
}

// midis: the notes of one hand's chord, any order. Returns fingers in the same order.
export function chordFingering(midis, hand = 'right') {
  const order = midis.map((m, i) => [m, i]).sort((a, b) => a[0] - b[0]);
  // Left hand: mirror so the thumb takes the top note.
  const notes = hand === 'left' ? order.map(([m, i]) => [-m, i]).reverse() : order;
  const k = notes.length;
  let best = null;
  const choose = (start, picked) => {
    if (picked.length === k) {
      let c = 0;
      for (let j = 1; j < k; j++) c += stepCost(notes[j - 1][0], picked[j - 1], notes[j][0], picked[j], false, false);
      if (k > 1 && picked[0] !== 1) c += 0.6;      // outer notes like the thumb …
      const wide = notes[k - 1][0] - notes[0][0] >= 7;
      if ((k > 2 || wide) && picked[k - 1] !== 5) c += 0.6;  // … and the little finger, if the hand is open
      if (!best || c < best.c) best = { c, picked: [...picked] };
      return;
    }
    for (let f = start; f <= 5; f++) choose(f + 1, [...picked, f]);
  };
  choose(1, []);
  const out = [];
  notes.forEach(([, i], j) => { out[i] = best ? best.picked[j] : null; });
  return out;
}

// scale: the 7 MIDI pitches of one octave from the tonic, ascending. Returns fingers for the scale played
// up `octaves` octaves and back down (7 * octaves * 2 + 1 notes).
export function scaleFingering(scale, hand = 'right', octaves = 1) {
  const black = scale.map(isBlack);
  const tonicWhite = !black[0];
  const prev = (d) => black[mod(d - 1, 7)];
  const next = (d) => black[mod(d + 1, 7)];
  let best = null;
  for (let a = 0; a < 7; a++) {
    for (const gap of [3, 4]) {
      const b = (a + gap) % 7;
      if (black[a] || black[b]) continue;
      const thumbs = [a, b];
      let score = 0;
      if (hand === 'right') {
        // Thumb on a white tonic, with the 3-finger group first; otherwise cross right after black keys.
        if (tonicWhite && a === 0) score += gap === 3 ? 3.5 : 3;
        score += thumbs.filter((t) => prev(t)).length;
      } else {
        // Left hand: thumb on a white tonic and 5th (5 4 3 2 1 3 2 1); otherwise land the crossing finger on black.
        if (tonicWhite && a === 0 && gap === 4) score += 3;
        score += thumbs.filter((t) => next(t)).length;
      }
      if (!best || score > best.score) best = { score, thumbs };
    }
  }
  const thumbs = new Set(best.thumbs);
  const n = 7 * octaves + 1;
  const up = [];
  for (let i = 0; i < n; i++) {
    const d = i % 7;
    if (hand === 'right') {
      let back = 0;
      while (!thumbs.has(mod(d - back, 7))) back++;
      up.push(back + 1);
    } else {
      let ahead = 0;
      while (!thumbs.has(mod(d + ahead, 7))) ahead++;
      up.push(ahead + 1);
    }
  }
  if (hand === 'right' && thumbs.has(0)) up[n - 1] = up[n - 2] + 1;   // top note: no thumb, finish with the next finger
  if (hand === 'left' && thumbs.has(0)) {
    let ahead = 1;
    while (!thumbs.has(ahead % 7)) ahead++;
    up[0] = ahead + 1;                                             // bottom note: start with 5 (or 4)
  }
  return [...up, ...up.slice(0, -1).reverse()];
}

// Root-position arpeggio fingering, as printed in Hanon's The Virtuoso Pianist No. 41 ("Arpeggios on the
// Triads, in the 24 Keys"), which agrees with Robert Kelley's chart (robertkelleyphd.com/home/arpfing.htm)
// except that Hanon starts the left hand on 3 rather than 2 in A♭ major and C♯, F♯ and G♯ minor. Each pattern gives the fingers for [root, 3rd, 5th], repeating
// every three notes; `first` overrides the very first root (2-1-2-4: start on 2, later roots take 4).
// Thumbs stay on white keys except in the all-black triads (F♯ major, E♭ minor); 5 is used only where the
// hand turns: the top of a right-hand run, the bottom of a left-hand one.
const ARPEGGIO = {
  right: {
    '1231': { cycle: [1, 2, 3] },
    '2124': { cycle: [4, 1, 2], first: 2 },
    '2312': { cycle: [2, 3, 1] },
  },
  left: {
    '1421': { cycle: [1, 4, 2] },
    '1321': { cycle: [1, 3, 2] },
    '2142': { cycle: [2, 1, 4] },
    '3213': { cycle: [3, 2, 1] },
    '3142': { cycle: [2, 1, 4], first: 3 },
  },
};
// Pitch class of the root -> pattern, per scale and hand (enharmonic keys share a row: D♭/C♯, F♯/G♭, E♭/D♯ …).
const ARPEGGIO_KEYS = {
  major: {
    right: { 0: '1231', 2: '1231', 4: '1231', 5: '1231', 7: '1231', 9: '1231', 11: '1231', 6: '1231', 1: '2124', 3: '2124', 8: '2124', 10: '2124' },
    left: { 0: '1421', 5: '1421', 7: '1421', 2: '1321', 4: '1321', 9: '1321', 11: '1321', 6: '1321', 1: '2142', 3: '2142', 8: '3142', 10: '3213' },
  },
  minor: {
    right: { 9: '1231', 11: '1231', 0: '1231', 2: '1231', 4: '1231', 5: '1231', 7: '1231', 3: '1231', 1: '2124', 6: '2124', 8: '2124', 10: '2312' },
    left: { 9: '1421', 11: '1421', 0: '1421', 2: '1421', 4: '1421', 5: '1421', 7: '1421', 3: '1421', 1: '3142', 6: '3142', 8: '3142', 10: '3213' },
  },
};

// rootPc: the triad's root (0 = C). Returns fingers for the arpeggio up `octaves` octaves and back down
// (3 * octaves * 2 + 1 notes), matching the layout of scaleFingering.
export function arpeggioFingering(rootPc, scale, hand = 'right', octaves = 1) {
  const { cycle, first } = ARPEGGIO[hand][ARPEGGIO_KEYS[scale][hand][mod(rootPc, 12)]];
  const n = 3 * octaves + 1;
  const up = Array.from({ length: n }, (_, i) => cycle[i % 3]);
  if (first) up[0] = first;
  if (hand === 'right' && up[n - 1] === 1) up[n - 1] = 5; // turning at the top
  if (hand === 'left' && up[0] === 1) up[0] = 5;          // starting (and finishing) at the bottom
  return [...up, ...up.slice(0, -1).reverse()];
}

// Chromatic scale fingering, as in Hanon No. 40: 3 on every black key, the thumb on white keys, and 2 on the white
// key that follows another white key: F and C in the right hand (E–F, B–C), E and B in the left. Same going down.
// A run that starts on one of those notes with a black key next to it starts on the thumb instead.
export function chromaticFingering(midis, hand = 'right') {
  const twos = hand === 'right' ? [5, 0] : [4, 11];
  const f = midis.map((m) => (isBlack(m) ? 3 : twos.includes(mod(m, 12)) ? 2 : 1));
  for (const i of [0, midis.length - 1]) {
    const next = midis[i === 0 ? 1 : midis.length - 2];
    if (f[i] === 2 && next !== undefined && isBlack(next)) f[i] = 1;
  }
  return f;
}
