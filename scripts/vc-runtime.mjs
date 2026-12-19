// The Microsoft Visual C++ runtime files (vcruntime140*.dll, msvcp140*.dll) that the .exe and .dll files in a folder
// import. PostgreSQL's Windows builds need them, but a fresh Windows may not have them installed, so the desktop app
// and the server kit put copies next to postgres.exe (allowed: they are on Microsoft's list of redistributable files).
//   import { vcRuntimeNeeded, copyVcRuntime } from '../../../scripts/vc-runtime.mjs'
import fs from 'node:fs';
import path from 'node:path';

const VC = /^(vcruntime140(_1)?|msvcp140(_\d|_atomic_wait|_codecvt_ids)?|concrt140)\.dll$/i;

/** DLL names imported by one PE file (normal and delay-load imports). */
export function peImports(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt16LE(0) !== 0x5a4d) return [];
  const pe = b.readUInt32LE(0x3c);
  if (b.readUInt32LE(pe) !== 0x4550) return [];
  const sections = b.readUInt16LE(pe + 6);
  const optSize = b.readUInt16LE(pe + 20);
  const opt = pe + 24;
  const pe32plus = b.readUInt16LE(opt) === 0x20b;
  const dirs = opt + (pe32plus ? 112 : 96);
  const secTable = opt + optSize;
  const rva = (r) => {
    for (let i = 0; i < sections; i++) {
      const s = secTable + i * 40;
      const va = b.readUInt32LE(s + 12), size = Math.max(b.readUInt32LE(s + 8), b.readUInt32LE(s + 16)), raw = b.readUInt32LE(s + 20);
      if (r >= va && r < va + size) return r - va + raw;
    }
    return -1;
  };
  const cstr = (off) => { let e = off; while (e < b.length && b[e]) e++; return b.toString('latin1', off, e); };
  const names = [];
  const walk = (dirIndex, entrySize, nameOffset) => {
    const start = rva(b.readUInt32LE(dirs + dirIndex * 8));
    if (start < 0 || !b.readUInt32LE(dirs + dirIndex * 8)) return;
    for (let d = start; d + entrySize <= b.length; d += entrySize) {
      const nameRva = b.readUInt32LE(d + nameOffset);
      if (!nameRva) break;
      const off = rva(nameRva);
      if (off >= 0) names.push(cstr(off));
    }
  };
  walk(1, 20, 12); // import table
  walk(13, 32, 4); // delay-load import table
  return names;
}

/** The runtime files that the folder's programs and libraries import. */
export function vcRuntimeNeeded(dir) {
  const need = new Set();
  for (const f of fs.readdirSync(dir)) {
    if (!/\.(exe|dll)$/i.test(f)) continue;
    for (const n of peImports(path.join(dir, f))) if (VC.test(n)) need.add(n.toLowerCase());
  }
  return [...need].sort();
}

/** Copies them from this computer's Windows\System32 (64-bit) into dir, unless already there. Returns the names. */
export function copyVcRuntime(dir) {
  const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const need = vcRuntimeNeeded(dir);
  for (const n of need) {
    const target = path.join(dir, n);
    if (fs.existsSync(target)) continue;
    const from = path.join(sys, n);
    if (!fs.existsSync(from)) throw new Error(`${n} is needed by PostgreSQL but is not in ${sys}. Install the Microsoft Visual C++ Redistributable (x64) on this computer and try again.`);
    fs.copyFileSync(from, target);
  }
  return need;
}
