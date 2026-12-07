import request from 'supertest';
import { Connection } from 'mongoose';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { bootTestApp, TestApp, seedTestDatabase } from '../test/test-app';

describe('AuthController (e2e)', () => {
  let app: TestApp;
  let connection: Connection;
  jest.setTimeout(30000);

  beforeAll(async () => {
    app = await bootTestApp();
    connection = app.connection;
    
    // Completely reset database to seed state
    await seedTestDatabase(connection);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Login & Session Edge Cases', () => {
    // 1. correct email/password
    it('/auth/login (POST) - correct email and password', () => {
      return request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'superadmin@bharatsales.com', password: 'password123' })
        .expect(200)
        .expect((res) => {
          expect(res.body.access_token).toBeDefined();
        });
    });

    // 2. invalid password
    it('/auth/login (POST) - invalid password', () => {
      return request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'superadmin@bharatsales.com', password: 'wrongpassword' })
        .expect(401);
    });

    // 3. inactive user
    it('/auth/login (POST) - inactive user', async () => {
      // Setup: Make user inactive in DB
      await connection.collection('users').updateOne(
        { email: 'superadmin@bharatsales.com' },
        { $set: { status: 'Inactive' } }
      );
      
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'superadmin@bharatsales.com', password: 'password123' })
        .expect(401);

      // Revert
      await connection.collection('users').updateOne(
        { email: 'superadmin@bharatsales.com' },
        { $set: { status: 'Active' } }
      );
    });

    // 4. suspended organization
    it('/auth/login (POST) - suspended organization', async () => {
      const user = await connection.collection('users').findOne({ email: 'admin@bharatfoods.com' });
      await connection.collection('tenants').updateOne(
        { _id: new mongoose.Types.ObjectId(user!.organizationId) },
        { $set: { status: 'Suspended' } }
      );

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'admin@bharatfoods.com', password: 'password123' })
        .expect(401);

      // Revert
      await connection.collection('tenants').updateOne(
        { _id: new mongoose.Types.ObjectId(user!.organizationId) },
        { $set: { status: 'Active' } }
      );
    });

    // 5. OTP when enabled
    it('/auth/otp/request & /verify (POST) - OTP flow', async () => {
      const reqRes = await request(app.getHttpServer())
        .post('/auth/otp/request')
        .send({ email: 'superadmin@bharatsales.com' })
        .expect(200);
      
      expect(reqRes.body.success).toBe(true);

      // Find token in DB
      const user = await connection.collection('users').findOne({ email: 'superadmin@bharatsales.com' });
      const otpDoc = await connection.collection('tokens').findOne({ userId: user!._id.toString(), type: 'OTP' });
      
      const verifyRes = await request(app.getHttpServer())
        .post('/auth/otp/verify')
        .send({ email: 'superadmin@bharatsales.com', otp: otpDoc!.token })
        .expect(200);

      expect(verifyRes.body.success).toBe(true);
    });

    // 6. forgot/reset password
    it('/auth/forgot-password & reset (POST)', async () => {
      await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'superadmin@bharatsales.com' })
        .expect(200);

      const user = await connection.collection('users').findOne({ email: 'superadmin@bharatsales.com' });
      const tokenDoc = await connection.collection('tokens').findOne({ userId: user!._id.toString(), type: 'PASSWORD_RESET' });
      
      await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token: tokenDoc!.token, newPassword: 'newpassword123' })
        .expect(200);

      // Test new password
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'superadmin@bharatsales.com', password: 'newpassword123' })
        .expect(200);

      // Reset back for subsequent tests
      await connection.collection('users').updateOne(
        { email: 'superadmin@bharatsales.com' },
        { $set: { password: user!.password } }
      );
    });

    // 7. expired invitation
    it('/auth/accept-invitation (POST) - expired invitation', async () => {
      // Create expired token
      const user = await connection.collection('users').findOne({ email: 'superadmin@bharatsales.com' });
      await connection.collection('tokens').insertOne({
        userId: user!._id.toString(),
        token: 'expiredtoken123',
        type: 'INVITATION',
        used: false,
        expiresAt: new Date(Date.now() - 10000) // Expired
      });

      await request(app.getHttpServer())
        .post('/auth/accept-invitation')
        .send({ token: 'expiredtoken123', newPassword: 'password123' })
        .expect(400); // Bad Request (invalid or expired)
    });

    // 8. refresh-token rotation
    it('/auth/refresh (POST) - refresh token rotation', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'superadmin@bharatsales.com', password: 'password123' })
        .expect(200);

      const refreshToken = loginRes.body.refresh_token;

      const refreshRes = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(200);

      expect(refreshRes.body.access_token).toBeDefined();
      expect(refreshRes.body.refresh_token).toBeDefined();
      expect(refreshRes.body.refresh_token).not.toEqual(refreshToken);
    });

    // 9. logout
    it('/auth/logout (POST) - logout', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'superadmin@bharatsales.com', password: 'password123' })
        .expect(200);

      const refreshToken = loginRes.body.refresh_token;

      await request(app.getHttpServer())
        .post('/auth/logout')
        .send({ refreshToken })
        .expect(200);

      // Attempt refresh
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(401);
    });

    // 10. remote logout
    it('DELETE /auth/sessions/:id - remote logout', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'superadmin@bharatsales.com', password: 'password123' })
        .expect(200);

      const token = loginRes.body.access_token;
      
      const sessionsRes = await request(app.getHttpServer())
        .get('/auth/sessions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      
      // Get the session created most recently
      const sessions = sessionsRes.body.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const sessionId = sessions[0]._id;

      await request(app.getHttpServer())
        .delete(`/auth/sessions/${sessionId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      // Expect session to be revoked
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken: loginRes.body.refresh_token })
        .expect(401);
    });

    // 11. unauthorized route
    it('GET /auth/sessions - unauthorized route (missing token)', () => {
      return request(app.getHttpServer())
        .get('/auth/sessions')
        .expect(401);
    });

    // 12. multiple devices
    it('Multiple devices login', async () => {
      const login1 = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'superadmin@bharatsales.com', password: 'password123', deviceInfo: 'iOS' })
        .expect(200);

      const login2 = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'superadmin@bharatsales.com', password: 'password123', deviceInfo: 'Android' })
        .expect(200);

      const sessionsRes = await request(app.getHttpServer())
        .get('/auth/sessions')
        .set('Authorization', `Bearer ${login2.body.access_token}`)
        .expect(200);

      expect(sessionsRes.body.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Access token revocation', () => {
    const login = async (email: string, deviceInfo?: string) => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'password123', deviceInfo })
        .expect(200);
      return res.body as { access_token: string; refresh_token: string; user: { id: string } };
    };
    const sessionsStatus = async (accessToken: string) =>
      (await request(app.getHttpServer()).get('/auth/sessions').set('Authorization', `Bearer ${accessToken}`)).status;

    it('logout ends the access token of that session', async () => {
      const rep = await login('rep@bharatfoods.com');
      expect(await sessionsStatus(rep.access_token)).toBe(200);

      await request(app.getHttpServer()).post('/auth/logout').send({ refreshToken: rep.refresh_token }).expect(200);

      expect(await sessionsStatus(rep.access_token)).toBe(401);
    });

    it('revoking another session ends only that session', async () => {
      const first = await login('rep@bharatfoods.com', 'Phone');
      const second = await login('rep@bharatfoods.com', 'Tablet');
      const secondSid = (jwt.decode(second.access_token) as any).sid;

      await request(app.getHttpServer())
        .delete(`/auth/sessions/${secondSid}`)
        .set('Authorization', `Bearer ${first.access_token}`)
        .expect(200);

      expect(await sessionsStatus(second.access_token)).toBe(401);
      expect(await sessionsStatus(first.access_token)).toBe(200);
    });

    it('deactivating a user or changing their role ends their access tokens at once', async () => {
      const rep = await login('rep@bharatfoods.com');
      const admin = await login('admin@bharatfoods.com');

      await request(app.getHttpServer())
        .put(`/users/${rep.user.id}`)
        .set('Authorization', `Bearer ${admin.access_token}`)
        .send({ status: 'Inactive' })
        .expect(200);
      expect(await sessionsStatus(rep.access_token)).toBe(401);

      await connection.collection('users').updateOne(
        { _id: new mongoose.Types.ObjectId(rep.user.id) },
        { $set: { status: 'Active' } }
      );
      const again = await login('rep@bharatfoods.com');
      expect(await sessionsStatus(again.access_token)).toBe(200);

      // A role change also signs the user out everywhere
      await request(app.getHttpServer())
        .put(`/users/${rep.user.id}`)
        .set('Authorization', `Bearer ${admin.access_token}`)
        .send({ role: 'Sales Manager' })
        .expect(200);
      expect(await sessionsStatus(again.access_token)).toBe(401);
      await connection.collection('users').updateOne(
        { _id: new mongoose.Types.ObjectId(rep.user.id) },
        { $set: { role: 'Sales Representative' } }
      );
    });

    it('changing your own password keeps the current device signed in', async () => {
      const current = await login('admin@bharatfoods.com', 'Laptop');
      const other = await login('admin@bharatfoods.com', 'Phone');

      await request(app.getHttpServer())
        .put(`/users/${current.user.id}`)
        .set('Authorization', `Bearer ${current.access_token}`)
        .send({ password: 'newPassword123' })
        .expect(200);

      expect(await sessionsStatus(current.access_token)).toBe(200);
      expect(await sessionsStatus(other.access_token)).toBe(401);

      // Restore the seeded password for the other tests
      await request(app.getHttpServer())
        .put(`/users/${current.user.id}`)
        .set('Authorization', `Bearer ${current.access_token}`)
        .send({ password: 'password123' })
        .expect(200);
    });

    it('accepts tokens issued without a session id and rejects unknown sessions', async () => {
      const user = await connection.collection('users').findOne({ email: 'rep@bharatfoods.com' });
      const claims = { sub: user!._id.toString(), email: user!.email, orgId: user!.organizationId, role: user!.role };
      const secret = process.env.JWT_SECRET as string;

      const legacy = jwt.sign(claims, secret, { expiresIn: '15m' });
      expect(await sessionsStatus(legacy)).toBe(200);

      const unknown = jwt.sign({ ...claims, sid: new mongoose.Types.ObjectId().toString() }, secret, { expiresIn: '15m' });
      expect(await sessionsStatus(unknown)).toBe(401);
    });
  });
});
