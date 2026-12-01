// On-screen piano (SVG). Shows key states and doubles as a mouse/touch input.
const NS = 'http://www.w3.org/2000/svg';
const WHITE_W = 24;
const WHITE_H = 132;
const BLACK_W = 14;
const BLACK_H = 82;
const isBlack = (m) => [1, 3, 6, 8, 10].includes(m % 12);

export function createKeyboard(container, { lo = 36, hi = 96, onPress, onRelease }) {
  const svg = document.createElementNS(NS, 'svg');
  const keys = new Map();
  const whites = [];
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites.push(m);
  svg.setAttribute('viewBox', `0 0 ${whites.length * WHITE_W} ${WHITE_H + 2}`);
  svg.setAttribute('class', 'piano');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Piano keyboard');

  const blackLayer = [];
  let wi = 0;
  for (let m = lo; m <= hi; m++) {
    const rect = document.createElementNS(NS, 'rect');
    rect.dataset.midi = m;
    if (isBlack(m)) {
      Object.entries({ x: wi * WHITE_W - BLACK_W / 2, y: 0, width: BLACK_W, height: BLACK_H, rx: 2, class: 'key black' })
        .forEach(([k, v]) => rect.setAttribute(k, v));
      blackLayer.push(rect);
    } else {
      Object.entries({ x: wi * WHITE_W + 0.5, y: 0, width: WHITE_W - 1, height: WHITE_H, rx: 3, class: 'key white' })
        .forEach(([k, v]) => rect.setAttribute(k, v));
      svg.appendChild(rect);
      if (m % 12 === 0) {
        const t = document.createElementNS(NS, 'text');
        t.setAttribute('x', wi * WHITE_W + WHITE_W / 2);
        t.setAttribute('y', WHITE_H - 9);
        t.setAttribute('class', 'key-label');
        t.textContent = `C${m / 12 - 1}`;
        svg.appendChild(t);
      }
      wi++;
    }
    keys.set(m, rect);
  }
  blackLayer.forEach((r) => svg.appendChild(r));
  container.replaceChildren(svg);

  let down = null;
  svg.addEventListener('pointerdown', (e) => {
    const m = Number(e.target.dataset?.midi);
    if (!m) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    down = m;
    onPress(m);
  });
  const up = () => { if (down !== null) { onRelease(down); down = null; } };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);

  return {
    // states: Map(midi -> space-separated classes)
    paint(states) {
      for (const [m, rect] of keys) {
        rect.setAttribute('class', `key ${isBlack(m) ? 'black' : 'white'} ${states.get(m) || ''}`);
      }
    },
  };
}
