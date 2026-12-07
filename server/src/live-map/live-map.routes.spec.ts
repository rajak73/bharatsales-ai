import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { SessionCheck } from '../core/auth.middleware';
import { createLiveMapRouter } from './live-map.routes';

const REPS = [{ id: 'r1', name: 'Ravi', status: 'At Outlet' }];

function makeApp(isSessionActive: SessionCheck) {
  const app = express();
  app.locals.isSessionActive = isSessionActive;
  app.use(
    '/live-map',
    createLiveMapRouter({
      liveMapService: { getLiveReps: async () => REPS } as any,
      auditService: { logAction: async () => undefined } as any,
      streamIntervalMs: 20,
    }),
  );
  return app;
}

const token = (expiresIn: number | `${number}m` = '15m') =>
  jwt.sign({ sub: 'u1', sid: 's1', orgId: 'o1', role: 'Sales Manager' }, process.env.JWT_SECRET as string, {
    algorithm: 'HS256',
    expiresIn,
  });

const dataEvents = (text: string) => text.split('\n\n').filter((chunk) => chunk.includes('data: '));

// Each request below only resolves because the server ends the stream; before
// the stream re-checked access, they ran until the test timed out.
describe('GET /live-map/stream', () => {
  it('ends the stream once the session is revoked', async () => {
    let checks = 0;
    // Active for authenticate() and the first two ticks, then revoked.
    const app = makeApp(async () => ++checks <= 3);
    const res = await request(app).get('/live-map/stream').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    const events = dataEvents(res.text);
    expect(events).toHaveLength(2);
    expect(events[0]).toContain(`data: ${JSON.stringify(REPS)}`);
  }, 5000);

  it('ends the stream when the access token expires', async () => {
    const app = makeApp(async () => true);
    const res = await request(app).get('/live-map/stream').set('Authorization', `Bearer ${token(1)}`);
    expect(res.status).toBe(200);
    expect(dataEvents(res.text).length).toBeGreaterThan(0);
  }, 5000);

  it('ends the stream when the session check fails', async () => {
    let checks = 0;
    const app = makeApp(async () => {
      if (++checks > 1) throw new Error('db down');
      return true;
    });
    const res = await request(app).get('/live-map/stream').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(dataEvents(res.text)).toHaveLength(0);
  }, 5000);
});
