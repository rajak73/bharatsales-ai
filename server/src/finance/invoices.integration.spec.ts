import request from 'supertest';
import mongoose, { Connection } from 'mongoose';
import { bootTestApp, TestApp, seedTestDatabase } from '../test/test-app';

// POST /api/v1/finance/invoices bills a delivered order: the invoice amount is
// added to the outlet's outstanding balance.
describe('Invoice generation', () => {
  jest.setTimeout(60000);

  let app: TestApp;
  let connection: Connection;
  let token: string;
  let orgId: string;
  let outletId: string;
  let productId: string;
  let seq = 0;

  const insertOrder = async (status: string, grandTotal: number) => {
    const { insertedId } = await connection.collection('orders').insertOne({
      organizationId: orgId,
      idempotencyKey: `invoice-spec-${++seq}`,
      orderNumber: `INVOICE-SPEC-${seq}`,
      outletId,
      createdByUserId: 'someone',
      status,
      items: [{ productId, quantity: 10, total: grandTotal }],
      totals: { subTotal: 0, discountTotal: 0, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, grandTotal },
    });
    return String(insertedId);
  };

  const invoice = (orderId: string) =>
    request(app.getHttpServer())
      .post('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${token}`)
      .send({ orderId });

  const outstanding = async () => {
    const outlet = await connection.collection('outlets').findOne({ _id: new mongoose.Types.ObjectId(outletId) });
    return outlet?.commercial?.outstandingBalance ?? 0;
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
    outletId = outlets.body[0]._id;
    const products = await request(app.getHttpServer()).get('/products').set('Authorization', `Bearer ${token}`).expect(200);
    productId = products.body[0]._id;
  });

  beforeEach(async () => {
    for (const name of ['invoices', 'dispatches']) {
      await connection.collection(name).deleteMany({ organizationId: orgId });
    }
    await connection.collection('outlets').updateOne(
      { _id: new mongoose.Types.ObjectId(outletId) },
      { $set: { 'commercial.outstandingBalance': 0 } },
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(['Submitted', 'Approved', 'Dispatched', 'Hold_Credit', 'Cancelled'])('refuses a %s order', async (status) => {
    const orderId = await insertOrder(status, 1000);
    const res = await invoice(orderId).expect(400);
    expect(res.body.message).toMatch(/Only delivered orders can be invoiced/);
    expect(await connection.collection('invoices').countDocuments({ orderId })).toBe(0);
    expect(await outstanding()).toBe(0);
  });

  it('bills a Delivered order in full', async () => {
    const orderId = await insertOrder('Delivered', 1000);
    const res = await invoice(orderId).expect(201);
    expect(res.body.totalAmount).toBe(1000);
    expect(await outstanding()).toBe(1000);
  });

  it('bills only the delivered quantities of a Partial_Delivery', async () => {
    const orderId = await insertOrder('Partial_Delivery', 1000);
    await connection.collection('dispatches').insertOne({
      organizationId: orgId,
      orderId,
      status: 'Partial_Delivery',
      deliveredItems: [{ productId, orderedQty: 10, dispatchedQty: 10, deliveredQty: 4, shortQty: 6 }],
    });
    const res = await invoice(orderId).expect(201);
    expect(res.body.totalAmount).toBe(400);
    expect(await outstanding()).toBe(400);
  });

  it('bills a Partial_Delivery in full when it has no delivery details', async () => {
    const orderId = await insertOrder('Partial_Delivery', 1000);
    const res = await invoice(orderId).expect(201);
    expect(res.body.totalAmount).toBe(1000);
  });

  it('refuses a second invoice for the same order', async () => {
    const orderId = await insertOrder('Delivered', 1000);
    await invoice(orderId).expect(201);
    await invoice(orderId).expect(400);
    expect(await outstanding()).toBe(1000);
  });
});
