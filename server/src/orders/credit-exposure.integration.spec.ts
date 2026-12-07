import request from 'supertest';
import mongoose, { Connection } from 'mongoose';
import { bootTestApp, TestApp, seedTestDatabase } from '../test/test-app';

// BR-006: a new order goes on Hold_Credit when outstanding balance + the
// outlet's open orders + the new order exceed its credit limit. Each test puts
// one existing order in the database and places a new order that fits the limit
// on its own but not together with that existing order.
describe('Credit exposure (BR-006)', () => {
  jest.setTimeout(60000);

  const CREDIT_LIMIT = 10_000;
  const OUTSTANDING = 1_000;
  const QUANTITY = 10;

  let app: TestApp;
  let connection: Connection;
  let token: string;
  let orgId: string;
  let outletId: string;
  let distributorId: string;
  let productId: string;
  let newOrderTotal: number;
  let seq = 0;

  const placeOrder = (quantity: number, extra: object = {}) =>
    request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ idempotencyKey: `exposure-${++seq}`, outletId, items: [{ productId, quantity, unitPrice: 100 }], ...extra });

  const insertOrder = (fields: { status: string; grandTotal: number; outletId?: string }) =>
    connection.collection('orders').insertOne({
      organizationId: orgId,
      idempotencyKey: `existing-${++seq}`,
      orderNumber: `EXISTING-${seq}`,
      outletId: fields.outletId ?? outletId,
      assignedDistributorId: distributorId,
      createdByUserId: 'someone',
      status: fields.status,
      items: [],
      totals: { subTotal: 0, discountTotal: 0, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, grandTotal: fields.grandTotal },
    });

  const setLimits = async (outletLimit: number, distributorLimit: number) => {
    await connection.collection('outlets').updateOne(
      { _id: new mongoose.Types.ObjectId(outletId) },
      { $set: { 'commercial.creditLimit': outletLimit, 'commercial.outstandingBalance': OUTSTANDING } },
    );
    await connection.collection('distributors').updateOne(
      { _id: new mongoose.Types.ObjectId(distributorId) },
      { $set: { 'commercial.creditLimit': distributorLimit, 'commercial.outstandingBalance': 0 } },
    );
  };

  beforeAll(async () => {
    app = await bootTestApp();
    connection = app.connection;
    await seedTestDatabase(connection);

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@bharatfoods.com', password: 'password123' })
      .expect(200);
    token = login.body.access_token;
    orgId = login.body.user.organizationId;

    const outlets = await request(app.getHttpServer()).get('/outlets').set('Authorization', `Bearer ${token}`).expect(200);
    const outlet = outlets.body.find((o: any) => o.commercial?.assignedDistributorId);
    outletId = outlet._id;
    distributorId = String(outlet.commercial.assignedDistributorId);

    const products = await request(app.getHttpServer()).get('/products').set('Authorization', `Bearer ${token}`).expect(200);
    productId = products.body[0]._id;

    // A Draft skips the credit check and is not counted, so it gives the new
    // order's total without affecting the tests.
    const draft = await placeOrder(QUANTITY, { status: 'Draft' }).expect(201);
    newOrderTotal = draft.body.totals.grandTotal;
    expect(OUTSTANDING + newOrderTotal).toBeLessThan(CREDIT_LIMIT);
  });

  beforeEach(async () => {
    await connection.collection('orders').deleteMany({ organizationId: orgId });
    await setLimits(CREDIT_LIMIT, 0);
  });

  afterAll(async () => {
    await app.close();
  });

  // Just enough that the existing order and the new one together exceed the limit.
  const overTheLimit = () => CREDIT_LIMIT - OUTSTANDING - newOrderTotal + 1;

  it('accepts an order that fits within the limit', async () => {
    const res = await placeOrder(QUANTITY).expect(201);
    expect(res.body.status).not.toBe('Hold_Credit');
  });

  it.each(['Submitted', 'Pending_Approval', 'Hold_Credit', 'Hold_Stock', 'Approved', 'Dispatched'])(
    'counts an existing %s order',
    async (status) => {
      await insertOrder({ status, grandTotal: overTheLimit() });
      const res = await placeOrder(QUANTITY).expect(201);
      expect(res.body.status).toBe('Hold_Credit');
    },
  );

  it.each(['Draft', 'Delivered', 'Partial_Delivery', 'Cancelled', 'Rejected'])(
    'does not count an existing %s order',
    async (status) => {
      await insertOrder({ status, grandTotal: overTheLimit() });
      const res = await placeOrder(QUANTITY).expect(201);
      expect(res.body.status).not.toBe('Hold_Credit');
    },
  );

  it("counts held orders against the distributor's limit", async () => {
    const distributorLimit = 5_000;
    await setLimits(1_000_000, distributorLimit);
    // Another outlet's order, routed to the same distributor.
    await insertOrder({
      status: 'Hold_Stock',
      grandTotal: distributorLimit - newOrderTotal + 1,
      outletId: new mongoose.Types.ObjectId().toString(),
    });
    const res = await placeOrder(QUANTITY).expect(201);
    expect(res.body.status).toBe('Hold_Credit');
  });
});
