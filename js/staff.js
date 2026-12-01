// Grand staff renderer (SVG). Columns of notes, each note carrying a CSS class for its state.
import { staffPos } from './theory.js';

const NS = 'http://www.w3.org/2000/svg';
const S = 10;            // staff line spacing
const T = 72;            // treble top line (F5); room above for notes up to C7 and their fingering
const B = T + 70;        // bass top line (A3)
const HEIGHT = 244;
const X0 = 92;           // first column area starts after the clefs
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
function placeAccidental(text, glyph, y, acc) {
  text.textContent = glyph;
  const box = text.getBBox();
  if (!box.height) return;
  const target = acc < 0 ? y - box.height * 0.22 : y;
  text.setAttribute('y', y + target - (box.y + box.height / 2));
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
export function renderStaff(svg, columns, { carry = false, caption = '' } = {}) {
  // Long phrases widen the staff instead of crowding the notes.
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
    if (!carry || col.bar) accState.clear(); // accidentals last until the bar line
    for (const it of notes) {
      const key = `${it.n.letter}/${it.n.octave}`;
      const current = accState.get(key) ?? 0;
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
