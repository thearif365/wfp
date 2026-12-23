import { Prisma } from '@prisma/client';
import type { Tx } from './prisma';

/**
 * Writes many rows in one statement per few thousand: the rows go as one JSON parameter and Postgres turns each into a row of the
 * table (jsonb_populate_recordset), with its own type rules (text to date, number or text to numeric, objects to jsonb). Columns left
 * out get their defaults. Prisma's createMany took 6.5 s for the 1,700 items of a company payroll and ran out of time on their
 * 25,000 days (the speed test). It runs in the caller's transaction, so row-level security and the payroll guards still apply.
 * Keys are column names in snake_case; dates as "YYYY-MM-DD".
 */
export async function insertRows(tx: Tx, table: string, rows: Record<string, unknown>[], chunk = 5000): Promise<void> {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]!);
  for (const name of [table, ...columns]) if (!/^[a-z_]+$/.test(name)) throw new Error(`insertRows: bad name ${name}`);
  const list = Prisma.raw(columns.join(', '));
  for (let i = 0; i < rows.length; i += chunk) {
    const json = JSON.stringify(rows.slice(i, i + chunk));
    await tx.$executeRaw`INSERT INTO ${Prisma.raw(table)} (${list}) SELECT ${list} FROM jsonb_populate_recordset(NULL::${Prisma.raw(table)}, ${json}::jsonb)`;
  }
}

/**
 * Measures these tables again for the query planner (ANALYZE), after a write large enough to change what the best plan is.
 * Allowed by database/policies/005_maintain.sql; without that right PostgreSQL skips it with a warning, never an error.
 */
export async function measure(tx: Tx, tables: string[]): Promise<void> {
  for (const name of tables) if (!/^[a-z_]+$/.test(name)) throw new Error(`measure: bad name ${name}`);
  await tx.$executeRawUnsafe(`ANALYZE ${tables.join(', ')}`);
}
