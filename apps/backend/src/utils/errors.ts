/** An error with a plain-English message that is safe to show to the user. */
export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export const notFound = (what = 'Record') => new AppError(404, 'not_found', `${what} not found.`);
export const badRequest = (message: string, details?: unknown) => new AppError(400, 'bad_request', message, details);
export const forbidden = (message = 'You do not have permission to do this.') => new AppError(403, 'forbidden', message);
/** Used by the "delete with safety check" rule: the record is used elsewhere. */
export const inUse = (message: string) => new AppError(409, 'in_use', message);
