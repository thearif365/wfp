// Writes a new migration from the difference between the last committed schema and database/schema.prisma.
// Usage: node scripts/migration-diff.mjs <name>      (no database needed; file saved as UTF-8 without BOM)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { root } from './_env.mjs';

const name = process.argv.find((a) => /^[a-z0-9_]+$/.test(a) && !a.startsWith('--'));
if (!name) { console.error('Give a migration name, e.g. node scripts/migration-diff.mjs accounting'); process.exit(1); }

const before = path.join(os.tmpdir(), `schema-before-${Date.now()}.prisma`);
fs.writeFileSync(before, execFileSync('git', ['show', 'HEAD:database/schema.prisma'], { cwd: root }));
const prisma = path.join(root, 'apps', 'backend', 'node_modules', '.bin', process.platform === 'win32' ? 'prisma.cmd' : 'prisma');
const sql = execFileSync(prisma, ['migrate', 'diff', '--from-schema-datamodel', before, '--to-schema-datamodel', path.join(root, 'database', 'schema.prisma'), '--script'],
  { cwd: root, shell: process.platform === 'win32', encoding: 'utf8' });
fs.rmSync(before);

const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
const dir = path.join(root, 'database', 'migrations', `${stamp}_${name}`);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'migration.sql'), sql);
console.log(`wrote ${path.relative(root, dir)}/migration.sql`);
