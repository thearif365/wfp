/**
 * Suggested codes for forms (components/CodeInput.tsx). Only a suggestion: the API still checks every code.
 * `taken`: the codes the person can see. A name without Latin letters or digits gives no suggestion.
 */
const words = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’.]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean);

/** The code itself when it is free, else with 2, 3 … behind it; never longer than `max`. */
function free(code: string, taken: string[], max: number, join = '') {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  const base = code.slice(0, max);
  if (!base || !used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n += 1) {
    const end = `${join}${n}`;
    const next = base.slice(0, max - end.length) + end;
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** "Canal Road Housing" → CANAL (then CANAL-ROAD, then CANAL2 when those are used). */
export function projectCode(name: string, taken: string[]) {
  const w = words(name.replace(/^\s*(the|new)\s+/i, '')).map((x) => x.toUpperCase());
  const used = new Set(taken.map((t) => t.toUpperCase()));
  const two = w.slice(0, 2).join('-');
  if (w.length > 1 && used.has(w[0]!) && two.length <= 20 && !used.has(two)) return two;
  return free(w[0] ?? '', taken, 20);
}

/** "Tameer Construction Ltd" → TCL; one word → its first three letters. */
export function initialsCode(name: string, taken: string[]) {
  const w = words(name);
  return free((w.length > 1 ? w.map((x) => x[0]).join('') : (w[0] ?? '').slice(0, 3)).toUpperCase(), taken, 8);
}

/** "Steel Fixer" → STEEL_FIXER. */
export const listCode = (name: string, taken: string[]) => free(words(name).join('_').toUpperCase(), taken, 30);
/** "Ahmed Khan" → ahmed.khan (at least 3 characters, like the User ID rule). */
export const loginIdFor = (name: string, taken: string[]) => { const s = free(words(name).join('.').toLowerCase(), taken, 30); return s.length < 3 ? '' : s; };
/** "Ocean Blue" → ocean-blue. */
export const dashKey = (name: string, taken: string[]) => { const s = free(words(name).join('-').toLowerCase(), taken, 30, '-'); return s.length < 2 ? '' : s; };

/** The next number after the codes in use: S01, S02 → S03. Follows the pattern most codes have; `first` when none has a number. */
export function nextCode(taken: string[], first: string, max = 10) {
  const groups = new Map<string, { count: number; top: number; width: number }>();
  for (const t of taken) {
    const m = /^(.*?)(\d{1,6})$/.exec(t.trim().toUpperCase());
    if (!m) continue;
    const g = groups.get(m[1]!) ?? { count: 0, top: 0, width: 0 };
    groups.set(m[1]!, { count: g.count + 1, top: Math.max(g.top, Number(m[2])), width: Math.max(g.width, m[2]!.length) });
  }
  const best = [...groups].sort((a, b) => b[1].count - a[1].count)[0];
  if (!best) return free(first, taken, max);
  const next = best[0] + String(best[1].top + 1).padStart(best[1].width, '0');
  return next.length <= max ? next : '';
}
