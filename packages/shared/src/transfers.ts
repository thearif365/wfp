/** Moving a person to another site. The table keeps pending, approved, refused and cancelled; "moved" is approved and begun. */
export const TRANSFER_STATUSES = ['pending', 'approved', 'refused', 'cancelled'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];
/** Most people in one request. */
export const TRANSFER_MAX_PEOPLE = 200;

/** Business rule transferApproval: does this move wait for an approval? The Head Office has no project, so it counts as another one. */
export function needsApproval(rule: string, from: { projectId: string | null }, to: { projectId: string | null }): boolean {
  if (rule === 'never') return false;
  return rule !== 'project' || !from.projectId || from.projectId !== to.projectId;
}
