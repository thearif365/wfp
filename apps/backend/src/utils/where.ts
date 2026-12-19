/** Case-insensitive "contains" on several columns, for Prisma where clauses. */
export const containsAny = (text: string, fields: string[]) => ({
  OR: fields.map((f) => ({ [f]: { contains: text, mode: 'insensitive' as const } })),
});
