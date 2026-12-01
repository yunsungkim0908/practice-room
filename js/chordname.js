// Names the chord formed by a set of held notes: triads through 13ths, alterations, sus, 6/9, add, slash chords.
// Every pitch class is tried as the root; each reading is scored and the most plausible wins.
import { SPELLINGS, mod, noteName, pcOf, spellingCost, transposeBy } from './theory.js';

const INTERVAL_BY_SEMIS = ['unison', 'minor 2nd', 'major 2nd', 'minor 3rd', 'major 3rd', 'perfect 4th',
  'tritone', 'perfect 5th', 'minor 6th', 'major 6th', 'minor 7th', 'major 7th', 'octave'];

function read(rootPc, ivs) {
  const has = (x) => ivs.has(x);
  const used = new Map(); // semitones above the root -> letter steps, for spelling
  const take = (x, steps) => (used.set(x, steps), true);
  let penalty = 0;

  let third = 'none';
  if (has(4)) third = take(4, 2) && 'M';
  else if (has(3)) third = take(3, 2) && 'm';
  else if (has(5)) third = take(5, 3) && 'sus4';
  else if (has(2)) third = take(2, 1) && 'sus2';

  let fifth = null;
  if (has(7)) fifth = take(7, 4) && 'P';
  else if (third === 'm' && has(6)) fifth = take(6, 4) && 'd';
  else if (third === 'M' && has(8)) fifth = take(8, 4) && 'A';
  else if (third === 'M' && has(6) && !has(2) && !has(9) && !has(11)) fifth = take(6, 4) && 'd'; // with maj7, 9th or 13th it reads as ♯11

  let seventh = null;
  if (has(11)) seventh = take(11, 6) && 'M';
  if (has(10)) {
    if (seventh) penalty += 2; // both 7ths: unusual, call the ♭7 a ♯13
    else seventh = take(10, 6) && 'm';
  }
  if (!seventh && third === 'm' && fifth === 'd' && has(9)) seventh = take(9, 6) && 'd';

  const ext = {};
  if (has(9) && !used.has(9)) ext[seventh ? 13 : 6] = take(9, 5);
  if (has(2) && !used.has(2)) ext[9] = take(2, 1);
  if (has(5) && !used.has(5)) ext[11] = take(5, 3);
  const alts = [];
  if (has(1)) alts.push('♭9') && take(1, 1);
  if (has(3) && !used.has(3)) alts.push('♯9') && take(3, 1);
  if (has(6) && !used.has(6)) alts.push('♯11') && take(6, 3);
  if (has(8) && !used.has(8)) alts.push('♭13') && take(8, 5);
  if (has(10) && !used.has(10)) alts.push('♯13') && take(10, 5);

  let sym;
  const top = ext[13] ? '13' : ext[11] ? '11' : ext[9] ? '9' : '7';
  const sus = third === 'sus4' ? 'sus4' : third === 'sus2' ? 'sus2' : '';
  if (seventh === 'd') {
    sym = '°7';
    if (ext[9]) alts.unshift('9');
    if (ext[11]) alts.unshift('11');
  } else if (seventh && third === 'm' && fifth === 'd') {
    sym = 'm7♭5';
    if (ext[11]) alts.unshift('11');
    if (ext[9]) alts.unshift('9');
  } else if (seventh) {
    if (third === 'm') sym = seventh === 'M' ? `m(maj${top})` : `m${top}`;
    else sym = (seventh === 'M' ? `maj${top}` : top) + sus;
    if (fifth === 'A') alts.unshift('♯5');
    if (fifth === 'd') alts.unshift('♭5');
    if (third === 'none') { sym += '(no3)'; penalty += 1.5; }
    if (ext[11] && third === 'M') penalty += 1.2; // natural 11 against a major 3rd is a rare reading
  } else {
    const base = { M: '', m: 'm', sus4: 'sus4', sus2: 'sus2', none: '' }[third];
    if (third === 'none') {
      sym = fifth === 'P' ? '5' : '';
      penalty += 2;
    } else if (third === 'm' && fifth === 'd') sym = '°';
    else if (fifth === 'A') sym = '+';
    else sym = base;
    if (third === 'M' && fifth === 'd') alts.unshift('♭5');
    if ((sym === '°' || sym === '+') && (ext[6] || ext[9] || ext[11])) penalty += 0.8; // added notes on dim/aug triads are rare
    if (ext[6]) {
      sym = (third === 'm' ? 'm' : '') + (ext[9] ? '6/9' : '6') + (third.startsWith('sus') ? sus : '');
      penalty += 0.2;
    } else {
      if (ext[9]) { sym += 'add9'; penalty += 0.3; }
      if (ext[11]) { sym += 'add11'; penalty += 0.5; }
    }
    if (alts.length) penalty += 1; // altered tones without a 7th
  }

  if (third.startsWith('sus')) penalty += 0.6;
  if (fifth === null && third !== 'none') penalty += 0.3;
  if ((fifth === 'A' && seventh !== 'm') || seventh === 'd') penalty += 0.2;
  if (third.startsWith('sus') && ext[6]) penalty += 0.8;
  if ((seventh === 'd' || sym === 'm7♭5') && (ext[9] || ext[11])) penalty += 0.3;
  // Alterations are idiomatic on dominant 7ths, less so elsewhere.
  const dominant = third !== 'm' && seventh === 'm';
  penalty += alts.filter((a) => a.startsWith('♭') || a.startsWith('♯')).length * (dominant ? 0.5 : 1);
  if (third === 'm' && seventh === 'M' && top !== '7') penalty += 0.5;
  for (const x of ivs) if (!used.has(x)) { penalty += 3; used.set(x, Math.round(x * 7 / 12)); }

  // One alteration hangs straight off the number (C7♭9); added naturals or several go in parentheses.
  const altText = alts.length === 0 ? '' : alts.length === 1 && /\d$/.test(sym) && /^[♭♯]/.test(alts[0]) ? alts[0] : `(${alts.join(',')})`;
  return { rootPc, sym: sym + altText, penalty, steps: used };
}

// Spell every chord tone from the root by its function (a ♯11 is a raised 4th letter, not a ♭5).
function spellReading(r, rootNote) {
  const tones = new Map([[r.rootPc, rootNote]]);
  for (const [semis, steps] of r.steps) tones.set(mod(r.rootPc + semis, 12), transposeBy(rootNote, steps, semis));
  return tones;
}

// Use the caller's spelling for the root if it has one, otherwise the most readable option.
function spellRoot(r, preferred) {
  const given = preferred(r.rootPc);
  if (given) return spellReading(r, given);
  let best = null;
  for (const cand of SPELLINGS[r.rootPc]) {
    const tones = spellReading(r, cand);
    const cost = spellingCost([...tones.values()]);
    if (!best || cost < best.cost) best = { tones, cost };
  }
  return best.tones;
}

// midis: held notes. preferred(pc) may return a spelled note to use for that pitch class, or null.
// Returns { symbol, alternatives, detail, tones: Map(pc -> spelled note) } or null.
export function nameChord(midis, preferred = () => null) {
  const sorted = [...new Set(midis)].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const pcs = [...new Set(sorted.map(pcOf))];
  const bass = pcOf(sorted[0]);
  const simple = (pc) => preferred(pc) ?? SPELLINGS[pc][0];

  if (pcs.length === 1) {
    return { symbol: noteName(simple(bass)), alternatives: [], detail: sorted.length > 1 ? 'octaves' : 'single note', tones: new Map([[bass, simple(bass)]]) };
  }
  if (pcs.length === 2) {
    const top = pcs.find((p) => p !== bass); // the other note name, wherever it sits
    const semis = mod(top - bass, 12);
    const detail = INTERVAL_BY_SEMIS[semis] + (sorted.at(-1) - sorted[0] > 12 ? ' (compound)' : '');
    const tones = new Map([[bass, simple(bass)], [top, simple(top)]]);
    if (semis === 7) return { symbol: `${noteName(simple(bass))}5`, alternatives: [], detail: 'power chord, ' + detail, tones };
    return { symbol: `${noteName(simple(bass))}–${noteName(simple(top))}`, alternatives: [], detail, tones };
  }

  const readings = pcs.map((root) => {
    const ivs = new Set(pcs.filter((p) => p !== root).map((p) => mod(p - root, 12)));
    const r = read(root, ivs);
    if (root !== bass) r.penalty += 1.0;
    return r;
  }).sort((a, b) => a.penalty - b.penalty);

  const label = (r) => {
    const tones = spellRoot(r, preferred);
    return { tones, symbol: noteName(tones.get(r.rootPc)) + r.sym + (r.rootPc !== bass ? `/${noteName(tones.get(bass))}` : '') };
  };
  const [best, ...rest] = readings;
  const top = label(best);
  return {
    symbol: top.symbol,
    tones: top.tones,
    alternatives: rest.filter((r) => r.penalty < best.penalty + 1.1).slice(0, 2).map((r) => label(r).symbol),
    detail: `${pcs.length} notes`,
  };
}
