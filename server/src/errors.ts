/** Errors carry the body the web client expects: { code, message, details? }. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Record') => new HttpError(404, 'not_found', `${what} was not found.`);
export const forbidden = (message = 'Your role does not allow this action.') => new HttpError(403, 'forbidden', message);
export const unauthorised = (message = 'Sign in to continue.') => new HttpError(401, 'unauthorised', message);
export const invalid = (message: string, details?: Record<string, string[]>) => new HttpError(422, 'validation_error', message, details);
export const conflict = (message: string) => new HttpError(409, 'conflict', message);
