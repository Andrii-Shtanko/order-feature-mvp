import { Request, Response, NextFunction } from 'express';

/**
 * HTTP error with a status code and a generic, non-enumerating message.
 * Domain errors (identity, coupon, line rejections) map to 422 per the
 * plan's I/O matrix; internal failures fall through to a 500 handler that
 * never leaks details.
 */

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const GENERIC_SERVER_ERROR = 'Something went wrong. Please try again.';

export function badRequest(message: string): HttpError {
  return new HttpError(400, message);
}

/** Validation / domain rejection (REQ-03, REQ-05–14, REQ-20). */
export function unprocessable(message: string): HttpError {
  return new HttpError(422, message);
}

/** State conflict (REQ-29 late payment against the expiry deadline, INV-3). */
export function conflict(message: string): HttpError {
  return new HttpError(409, message);
}

export function notFound(message: string): HttpError {
  return new HttpError(404, message);
}

/** Missing/invalid credentials or bearer token (REQ-42, INV-5). */
export function unauthorized(message = 'Unauthorized.'): HttpError {
  return new HttpError(401, message);
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // Malformed JSON body (express.json / body-parser): contract says 400, not
  // 500. body-parser surfaces these as SyntaxError with type
  // 'entity.parse.failed' and status 400.
  if (
    err instanceof SyntaxError &&
    ((err as { status?: number }).status === 400 ||
      (err as { statusCode?: number }).statusCode === 400 ||
      (err as { type?: string }).type === 'entity.parse.failed')
  ) {
    res.status(400).json({ error: 'Malformed request body.' });
    return;
  }
  // Unexpected failure: log server-side, respond with a generic message.
  console.error('[api] unhandled error:', err);
  res.status(500).json({ error: GENERIC_SERVER_ERROR });
}
