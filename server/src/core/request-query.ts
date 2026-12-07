import type { Request } from 'express';

/**
 * Replaces req.query for the rest of the request. Express 5 defines req.query
 * as a getter that parses the URL again on every read, so assigning to it
 * throws and changing the object it returns does not stick.
 */
export function setRequestQuery(req: Request, value: unknown): void {
  Object.defineProperty(req, 'query', { value, writable: true, configurable: true, enumerable: true });
}
