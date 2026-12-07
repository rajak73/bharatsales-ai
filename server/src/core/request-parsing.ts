import express, { type Express } from 'express';
import { sanitizeInput } from './sanitize.middleware';

/** Body and query parsing for the API (and the tests that exercise it). */
export function useRequestParsing(app: Express): void {
  // Express 5's default, set explicitly: unlike Express 4's "extended" (qs)
  // parser it never builds nested objects from `a[b]=c`, so every query value
  // is a string or an array of strings. No client sends bracket syntax.
  app.set('query parser', 'simple');
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  // Express 5 leaves req.body undefined when there is nothing to parse, where
  // Express 4 set {}. Several routes read req.body.x directly, so a request
  // without a body would throw (500) instead of failing validation (400).
  app.use((req, _res, next) => {
    if (req.body === undefined) req.body = {};
    next();
  });
  app.use(sanitizeInput);
}
