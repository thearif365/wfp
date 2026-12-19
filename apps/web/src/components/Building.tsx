/**
 * The sign-in picture: a building of slanted windows, two faces meeting at a corner, a few of them lit.
 * Drawn from numbers (no picture file), coloured by styles.css, so it fits every theme.
 */
const FLOORS = 9;
const LIT = new Set(['r-1-2', 'r-4-0', 'r-6-3', 'l-3-1', 'r-7-1', 'l-6-0']);

/** One face: `cols` windows per floor from x0 (the corner) outwards, its roof falling away from the corner. */
function face(side: 'l' | 'r', x0: number, width: number, cols: number, drop: number) {
  const out: { id: string; d: string }[] = [];
  const gapX = width * 0.035;
  const w = (width - gapX * cols) / cols;
  const dir = side === 'l' ? -1 : 1;
  /** Height at distance dx from the corner: full slant on the roof, level on the ground. */
  const y = (floor: number, dx: number) => { const top = 20 + (drop * dx) / width; return top + ((600 - top) * floor) / FLOORS; };
  for (let f = 0; f < FLOORS; f += 1) {
    for (let c = 0; c < cols; c += 1) {
      const a = gapX + c * (w + gapX);
      const b = a + w;
      const p = [[a, y(f, a)], [b, y(f, b)], [b, y(f + 1, b) - 9], [a, y(f + 1, a) - 9]];
      out.push({ id: `${side}-${f}-${c}`, d: p.map(([dx, py]) => `${(x0 + dir * dx!).toFixed(1)},${py!.toFixed(1)}`).join(' ') });
    }
  }
  return out;
}
const WINDOWS = [...face('l', 150, 120, 3, 190), ...face('r', 156, 300, 4, 230)];

export function Building() {
  return (
    <svg className="building" viewBox="0 0 470 600" preserveAspectRatio="xMidYMax meet" aria-hidden>
      {WINDOWS.map((p, i) => <polygon key={p.id} points={p.d} className={`${p.id[0] === 'l' ? 'shade' : 'sun'}${LIT.has(p.id) ? ' lit' : ''}`} style={LIT.has(p.id) ? { animationDelay: `${(i % 7) * 120}ms` } : undefined} />)}
    </svg>
  );
}
