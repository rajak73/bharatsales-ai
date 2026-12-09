import request from 'supertest';
import mongoose, { Connection } from 'mongoose';
import { bootTestApp, TestApp, seedTestDatabase } from '../test/test-app';

// The onboarding wizard's company and policy steps are the organization's
// settings: saving a step writes them to the tenant, where the Settings page
// shows them and order approval (BR-026) enforces them.
describe('Onboarding saves the organization settings (e2e)', () => {
  jest.setTimeout(60000);

  let app: TestApp;
  let connection: Connection;
  let orgId: string;
  let outletId: string;
  let productId: string;
  let seq = 0;
  const auth = { Authorization: '' };

  const api = () => request(app.getHttpServer());
  const tenant = () => connection.collection('tenants').findOne({ _id: new mongoose.Types.ObjectId(orgId) });
  const saveStep = (step: number, body: Record<string, unknown>) => api().put(`/onboarding/step/${step}`).set(auth).send(body);

  const policies = {
    geofenceRadius: '40',
    gpsAccuracy: '15',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    shiftStart: '08:30',
    shiftEnd: '17:30',
    orderApprovalThreshold: '500',
    discountAuthority: '5',
  };

  beforeAll(async () => {
    app = await bootTestApp();
    connection = app.connection;
    await seedTestDatabase(connection);

    const login = await api().post('/auth/login').send({ email: 'admin@bharatfoods.com', password: 'password123' }).expect(200);
    auth.Authorization = `Bearer ${login.body.access_token}`;
    orgId = login.body.user.organizationId;

    const outlets = await api().get('/outlets').set(auth).expect(200);
    outletId = outlets.body[0]._id;
    await connection.collection('outlets').updateOne(
      { _id: new mongoose.Types.ObjectId(outletId) },
      { $set: { 'commercial.creditLimit': 1_000_000, 'commercial.outstandingBalance': 0 } },
    );
    const products = await api().get('/products').set(auth).expect(200);
    productId = products.body[0]._id;
  });

  beforeEach(async () => {
    await connection.collection('onboarding_states').deleteMany({ organizationId: orgId });
  });

  afterAll(async () => {
    await app.close();
  });

  it('applies the policies step to the tenant, so the Settings page shows them and orders follow them', async () => {
    await saveStep(3, { currentStep: 4, policies }).expect(200);

    const settings = await api().get('/settings').set(auth).expect(200);
    expect(settings.body).toMatchObject(policies);
    const state = await api().get('/onboarding').set(auth).expect(200);
    expect(state.body).toMatchObject({ currentStep: 4, policies });

    // ₹500 threshold: an order of 10 x ₹100 waits for a manager.
    const order = await api()
      .post('/orders')
      .set(auth)
      .send({ idempotencyKey: `onboarding-${++seq}`, outletId, items: [{ productId, quantity: 10, unitPrice: 100 }] })
      .expect(201);
    expect(order.body.status).toBe('Pending_Approval');
  });

  it('keeps the signup name when the legal name is left blank, and saves the other company details', async () => {
    const before = await tenant();

    await saveStep(1, {
      currentStep: 2,
      company: { name: '  ', tradeName: 'Bharat', gstNumber: '29AAECR1234F1Z5', industry: 'Pharmaceutical', timezone: 'Asia/Kolkata', fiscalYearStart: '01-01' },
    }).expect(200);

    const after = await tenant();
    expect(after!.name).toBe(before!.name);
    expect(after).toMatchObject({ gstNumber: '29AAECR1234F1Z5', industry: 'Pharmaceutical', timezone: 'Asia/Kolkata', fiscalYearStart: '01-01' });
    // A wizard-only detail stays on the onboarding state.
    expect(after!.tradeName).toBeUndefined();
    expect((await api().get('/onboarding').set(auth).expect(200)).body.company.tradeName).toBe('Bharat');

    await saveStep(1, { company: { name: ' Bharat Foods Ltd ' } }).expect(200);
    expect((await tenant())!.name).toBe('Bharat Foods Ltd');
  });

  it('never writes billing or lifecycle fields from a step', async () => {
    const before = await tenant();
    await saveStep(1, { company: { plan: 'Enterprise', status: 'Suspended', subscriptionUsersLimit: 999 } }).expect(200);
    const after = await tenant();
    expect({ plan: after!.plan, status: after!.status, limit: after!.subscriptionUsersLimit })
      .toEqual({ plan: before!.plan, status: before!.status, limit: before!.subscriptionUsersLimit });
  });

  it('rejects a malformed policy value, like PUT /settings does, and saves nothing', async () => {
    const before = await tenant();
    await saveStep(3, { policies: { ...policies, workingDays: 'Monday', orderApprovalThreshold: '1' } }).expect(400);
    const after = await tenant();
    expect(after!.orderApprovalThreshold).toBe(before!.orderApprovalThreshold);
    expect(after!.workingDays).toEqual(before!.workingDays);
  });

  it('does not change the tenant once onboarding is complete', async () => {
    await saveStep(3, { policies }).expect(200);
    await api().post('/onboarding/complete').set(auth).expect(201);

    await saveStep(3, { policies: { ...policies, orderApprovalThreshold: '99999' } }).expect(400);
    expect((await tenant())!.orderApprovalThreshold).toBe('500');
  });
});
