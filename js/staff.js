// Grand staff renderer (SVG). Columns of notes, each note carrying a CSS class for its state.
import { staffPos } from './theory.js';

const NS = 'http://www.w3.org/2000/svg';
const S = 10;            // staff line spacing
const T = 72;            // treble top line (F5); room above for notes up to C7 and their fingering
const B = T + 70;        // bass top line (A3)
const HEIGHT = 244;
const X_CLEF = 74;       // where the key signature starts, just after the clefs
const ACC = { '-2': '𝄫', '-1': '♭', 0: '♮', 1: '♯', 2: '𝄪' };

// Which staff a note goes on: its own choice (e.g. the left hand stays in the bass clef), else by pitch.
const onTreble = (d) => d >= 28;
const yOf = (d, treble = onTreble(d)) => (treble ? T + 40 - (d - 30) * (S / 2) : B - (d - 26) * (S / 2));

function el(name, attrs, parent) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.appendChild(e);
  return e;
}

// Font metrics for music glyphs vary a lot, so measure the clef and scale it into its box.
function fitGlyph(text, glyph, x, top, bottom) {
  text.textContent = glyph;
  const box = text.getBBox();
  if (!box.height) return;
  const k = (bottom - top) / box.height;
  text.setAttribute('transform', `translate(${x - box.x * k} ${top - box.y * k}) scale(${k})`);
}

// Centre a sharp/natural on the note; a flat's bowl (its lower part) sits on the note instead.
// The visible ink of a glyph (not its text box, which includes empty space above and below), measured once the
// music font has loaded.
const ACC_FONT = '19px "Noto Music"';
const inkCache = new Map();
let measureCtx = null;
function ink(glyph, font = ACC_FONT) {
  const key = glyph + font;
  if (inkCache.has(key)) return inkCache.get(key);
  measureCtx ??= document.createElement('canvas').getContext('2d');
  measureCtx.font = font;
  const m = measureCtx.measureText(glyph);
  const out = { ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent };
  if (document.fonts?.check(font)) inkCache.set(key, out); // don't remember a stand-in font's shape
  return out;
}

// Sharps, naturals and double sharps are centred on their line or space; a flat's bowl sits on it,
// so its stem rises above.
function placeAccidental(text, glyph, y, acc) {
  text.textContent = glyph;
  const { ascent, descent } = ink(glyph);
  const baseline = acc < 0 ? y + S * 0.45 - descent : y + (ascent - descent) / 2;
  text.setAttribute('y', baseline);
}

// Key signatures: where each sharp or flat goes on the treble staff (staff positions, C4 = 28); the bass staff is
// the same two octaves (14 steps) lower.
const KEY_SHARPS = [38, 35, 39, 36, 33, 37, 34]; // F C G D A E B
const KEY_FLATS = [34, 37, 33, 36, 32, 35, 31];  // B E A D G C F
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];       // letters (C = 0): F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];        // B E A D G C F

// The accidental each letter carries in a key with `sig` sharps (positive) or flats (negative).
export function keyAccidentals(sig) {
  const acc = Array(7).fill(0);
  if (sig > 0) SHARP_ORDER.slice(0, sig).forEach((l) => { acc[l] = 1; });
  if (sig < 0) FLAT_ORDER.slice(0, -sig).forEach((l) => { acc[l] = -1; });
  return acc;
}

function ledgers(d, treble) {
  const out = [];
  if (treble) {
    for (let L = 28; L >= d; L -= 2) out.push(L);
    for (let L = 40; L <= d; L += 2) out.push(L);
  } else {
    for (let L = 28; L <= d; L += 2) out.push(L);
    for (let L = 16; L >= d; L -= 2) out.push(L);
  }
  return out;
}

// Notes far above or below a staff are written an octave or two nearer it and marked 8va/15ma (or 8vb/15mb),
// as printed music does. Returns the octaves to shift that staff's notes (0 = as played).
function ottavaFor(ds, treble) {
  if (!ds.length) return 0;
  const [lo, hi] = treble ? [26, 42] : [14, 30]; // the staff plus two ledger lines each way (A3–C6, C2–E4)
  const outside = (k) => ds.filter((d) => d - 7 * k < lo || d - 7 * k > hi).length;
  return [1, -1, 2, -2].reduce((best, k) => (outside(k) < outside(best) ? k : best), 0);
}

// columns: [{ notes: [{ n, cls, finger?, staff? }], label?, bar? }] — bar draws a bar line before the column. carry: accidentals persist left to right (melodies).
// Notes far above or below a staff get written nearer it with 8va/15ma (or 8vb/15mb) automatically.
// caption: a short note drawn in the top-left corner (e.g. which page of a long exercise this is).
// keySig: sharps (positive) or flats (negative) in the key signature, or 0 for none.
export function renderStaff(svg, columns, { carry = false, caption = '', keySig = 0 } = {}) {
  // The notes start after the clef and the key signature. Long phrases widen the staff instead of crowding.
  const X0 = X_CLEF + Math.abs(keySig) * 9 + 18;
  const WIDTH = Math.max(520, X0 + 24 + columns.length * 36);
  svg.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`);
  svg.replaceChildren();
  const g = el('g', {}, svg);

  for (let i = 0; i < 5; i++) {
    el('line', { x1: 8, x2: WIDTH - 8, y1: T + i * S, y2: T + i * S, class: 'staff-line' }, g);
    el('line', { x1: 8, x2: WIDTH - 8, y1: B + i * S, y2: B + i * S, class: 'staff-line' }, g);
  }
  el('line', { x1: 8, x2: 8, y1: T, y2: B + 40, class: 'staff-line system' }, g);
  fitGlyph(el('text', { x: 0, y: 0, class: 'clef' }, g), '𝄞', 16, T - 13, T + 52);
  fitGlyph(el('text', { x: 0, y: 0, class: 'clef' }, g), '𝄢', 18, B - 1, B + 31);

  if (caption) el('text', { x: 8, y: 14, class: 'col-label caption' }, g).textContent = caption;
  const OTTAVA = { 1: '8va', 2: '15ma', '-1': '8vb', '-2': '15mb' };
  // 8va/15ma go above the staff they apply to, 8vb/15mb below it (for the bass staff, below its fingering).
  const inKey = keyAccidentals(keySig);
  const sigPos = keySig > 0 ? KEY_SHARPS : KEY_FLATS;
  for (let i = 0; i < Math.abs(keySig); i++) {
    const glyph = keySig > 0 ? '♯' : '♭';
    const acc = Math.sign(keySig);
    placeAccidental(el('text', { x: X_CLEF + i * 9, class: 'acc key-sig' }, g), glyph, yOf(sigPos[i], true), acc);
    placeAccidental(el('text', { x: X_CLEF + i * 9, class: 'acc key-sig' }, g), glyph, yOf(sigPos[i] - 14, false), acc);
  }

  // Which staff each note sits on (its own choice, e.g. the left hand in the bass clef, else by pitch),
  // then how far each staff's notes need moving to sit near it.
  const staffOf = (it) => (it.staff ? it.staff === 'treble' : onTreble(staffPos(it.n)));
  const all = columns.flatMap((c) => c.notes);
  const ottava = {
    treble: ottavaFor(all.filter(staffOf).map((it) => staffPos(it.n)), true),
    bass: ottavaFor(all.filter((it) => !staffOf(it)).map((it) => staffPos(it.n)), false),
  };
  for (const [staff, k] of Object.entries(ottava)) {
    if (!k) continue;
    const y = staff === 'treble' ? (k > 0 ? T - 40 : T + 40 + 16) : (k > 0 ? B - 8 : B + 40 + 46);
    el('text', { x: 50, y, class: 'ottava' }, g).textContent = OTTAVA[k];
    el('line', { x1: 50 + OTTAVA[k].length * 6 + 4, x2: WIDTH - 12, y1: y - 3, y2: y - 3, class: 'ottava-line' }, g);
  }

  const n = Math.max(columns.length, 1);
  const colW = Math.min(110, (WIDTH - X0 - 24) / n);
  const accState = new Map();

  columns.forEach((col, ci) => {
    const x = X0 + colW * (ci + 0.5) + (columns.length === 1 ? (WIDTH - X0 - 24 - colW) / 2 : 0);
    const notes = col.notes.map((it) => {
      const treble = staffOf(it);
      const k = ottava[treble ? 'treble' : 'bass'];
      const n = k ? { ...it.n, octave: it.n.octave - k } : it.n;
      return { ...it, n, d: staffPos(n), treble };
    }).sort((a, b) => a.d - b.d);

    // Seconds within a staff: the upper note sits to the right.
    notes.forEach((it, i) => {
      const prev = notes[i - 1];
      it.dx = prev && it.d - prev.d === 1 && !prev.dx && prev.treble === it.treble ? 12.5 : 0;
    });

    // Which accidentals to show.
    // An accidental lasts until the bar line; otherwise each letter is what the key signature says.
    if (!carry || col.bar) accState.clear();
    for (const it of notes) {
      const key = `${it.n.letter}/${it.n.octave}`;
      const current = accState.get(key) ?? inKey[it.n.letter];
      it.showAcc = it.n.acc !== current;
      accState.set(key, it.n.acc);
    }

    // Stack accidentals into columns, top note first, so close ones don't collide.
    const placed = [];
    for (const it of [...notes].reverse().filter((x) => x.showAcc)) {
      let c = 0;
      while (placed.some((p) => p.c === c && Math.abs(p.d - it.d) < 6)) c++;
      placed.push({ c, d: it.d });
      it.accX = x - 15 - c * 11;
    }

    // Fingering, stacked like printed music with the highest note's finger on top: above the treble staff
    // for right-hand notes, below the bass staff for left-hand notes, and always clear of the notes.
    const above = notes.filter((it) => it.finger && it.treble);
    const below = notes.filter((it) => it.finger && !it.treble).reverse();
    if (above.length) {
      const base = Math.min(T - 6, ...above.map((it) => yOf(it.d, true) - 10));
      above.forEach((it, k) => { it.fy = base - k * 10; });
    }
    if (below.length) {
      const base = Math.max(B + 52, ...below.map((it) => yOf(it.d, false) + 16));
      below.forEach((it, k) => { it.fy = base + k * 10; });
    }

    for (const it of notes) {
      const y = yOf(it.d, it.treble);
      const hx = x + it.dx;
      for (const L of ledgers(it.d, it.treble)) {
        el('line', { x1: Math.min(x, hx) - 10, x2: Math.max(x, hx) + 10, y1: yOf(L, it.treble), y2: yOf(L, it.treble), class: 'staff-line ledger' }, g);
      }
      const head = el('g', { class: `note ${it.cls || ''}` }, g);
      el('ellipse', { cx: hx, cy: y, rx: 6.4, ry: 4.5, transform: `rotate(-22 ${hx} ${y})` }, head);
      if (it.fy) el('text', { x, y: it.fy, class: 'finger' }, head).textContent = it.finger;
      if (it.showAcc) placeAccidental(el('text', { x: it.accX, y, class: 'acc' }, head), ACC[it.n.acc], y, it.n.acc);
    }

    if (col.bar) el('line', { x1: x - colW / 2, x2: x - colW / 2, y1: T, y2: B + 40, class: 'staff-line system' }, g);
    if (col.label) el('text', { x, y: HEIGHT - 6, class: 'col-label' }, g).textContent = col.label;
  });

  // Never clip: if anything was drawn outside the usual area (notes spread over several octaves, say),
  // grow the view to take it in.
  const box = g.getBBox();
  const top = Math.min(0, box.y - 6);
  const bottom = Math.max(HEIGHT, box.y + box.height + 6);
  svg.setAttribute('viewBox', `0 ${top} ${WIDTH} ${bottom - top}`);
}
