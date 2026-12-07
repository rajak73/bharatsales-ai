import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { validateQuery } from './http';
import { useRequestParsing } from './request-parsing';

// Runs the API's real parsing stack on Express 5, whose req.body and req.query
// behave differently from Express 4.
function makeApp() {
  const app = express();
  useRequestParsing(app);
  app.post('/body', (req, res) => {
    res.json({ type: typeof req.body, body: req.body, email: req.body.email ?? null });
  });
  app.get('/query', (req, res) => {
    res.json(req.query);
  });
  app.get('/validated', validateQuery(z.object({ n: z.coerce.number() })), (req, res) => {
    res.json({ n: req.query.n, type: typeof req.query.n });
  });
  return app;
}

describe('useRequestParsing (Express 5)', () => {
  const app = makeApp();

  it('gives a request without a body an empty object, as Express 4 did', async () => {
    const res = await request(app).post('/body');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ type: 'object', body: {}, email: null });
  });

  it('removes Mongo operators from JSON bodies', async () => {
    const res = await request(app).post('/body').send({ email: { $ne: '' }, name: 'x' });
    expect(res.body.body).toEqual({ email: {}, name: 'x' });
  });

  it('keeps the sanitized query for later handlers', async () => {
    const res = await request(app).get('/query?$where=1&a.b=2&ok=3');
    expect(res.body).toEqual({ ok: '3' });
  });

  it('never builds nested objects from bracket syntax', async () => {
    const res = await request(app).get('/query?role[$ne]=x&tag=a&tag=b');
    expect(res.body.role).toBeUndefined();
    expect(res.body['role[$ne]']).toBe('x');
    expect(res.body.tag).toEqual(['a', 'b']);
  });

  it('validateQuery replaces req.query with the parsed value', async () => {
    const ok = await request(app).get('/validated?n=5');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ n: 5, type: 'number' });
  });
});
