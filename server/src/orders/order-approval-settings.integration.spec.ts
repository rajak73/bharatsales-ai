import request from 'supertest';
import mongoose, { Connection } from 'mongoose';
import { bootTestApp, TestApp, seedTestDatabase } from '../test/test-app';

// BR-026: the order approval threshold and discount authority set on the
// Settings page send a new order to Pending_Approval. Approving it then runs
// the BR-006 credit check the order skipped while it waited.
describe('Order approval settings (BR-026)', () => {
  jest.setTimeout(60000);

  const QUANTITY = 10;
  const UNIT_PRICE = 100; // well above the seeded base prices, so no price override
  const LINE_VALUE = QUANTITY * UNIT_PRICE;

  let app: TestApp;
  let connection: Connection;
  let token: string;
  let orgId: string;
  let outletId: string;
  let productId: string;
  let orderTotal: number; // grand total of an undiscounted order
  let seq = 0;

  const api = () => request(app.getHttpServer());
  const auth = { Authorization: '' };

  const setSettings = (orderApprovalThreshold: string, discountAuthority: string) =>
    api().put('/settings').set(auth).send({ orderApprovalThreshold, discountAuthority }).expect(200);

  const placeOrder = (line: { discount?: number; appliedSchemeId?: string } = {}) =>
    api()
      .post('/orders')
      .set(auth)
      .send({
        idempotencyKey: `approval-settings-${++seq}`,
        outletId,
        items: [{ productId, quantity: QUANTITY, unitPrice: UNIT_PRICE, ...line }],
      })
      .expect(201);

  const approvalFor = async (orderNumber: string) => {
    const res = await api().get('/approvals').set(auth).expect(200);
    return res.body.find((a: any) => a.order === orderNumber);
  };

  const DAY_MS = 86_400_000;
  const running = { validFrom: new Date(Date.now() - DAY_MS).toISOString(), validUntil: new Date(Date.now() + DAY_MS).toISOString() };

  const insertScheme = async (discountPercentage: number, minQuantity: number, validity = running) => {
    const { insertedId } = await connection.collection('schemes').insertOne({
      organizationId: orgId,
      name: `Scheme ${++seq}`,
      description: 'test scheme',
      type: 'PERCENTAGE_DISCOUNT',
      isActive: true,
      applicableProductIds: [productId],
      minQuantity,
      minOrderValue: 0,
      discountPercentage,
      ...validity,
    });
    return String(insertedId);
  };

  const setOutletCredit = (creditLimit: number) =>
    connection.collection('outlets').updateOne(
      { _id: new mongoose.Types.ObjectId(outletId) },
      { $set: { 'commercial.creditLimit': creditLimit, 'commercial.outstandingBalance': 0 } },
    );

  beforeAll(async () => {
    app = await bootTestApp();
    connection = app.connection;
    await seedTestDatabase(connection);

    const login = await api()
      .post('/auth/login')
      .send({ email: 'admin@bharatfoods.com', password: 'password123' })
      .expect(200);
    token = login.body.access_token;
    auth.Authorization = `Bearer ${token}`;
    orgId = login.body.user.organizationId;

    const outlets = await api().get('/outlets').set(auth).expect(200);
    outletId = outlets.body[0]._id;
    const products = await api().get('/products').set(auth).expect(200);
    productId = products.body[0]._id;
    expect(products.body[0].pricing.basePrice).toBeLessThan(UNIT_PRICE / 2);

    // A Draft skips every check, so it gives the order total.
    await setSettings('', '');
    const draft = await api()
      .post('/orders')
      .set(auth)
      .send({ idempotencyKey: 'approval-settings-draft', status: 'Draft', outletId, items: [{ productId, quantity: QUANTITY, unitPrice: UNIT_PRICE }] })
      .expect(201);
    orderTotal = draft.body.totals.grandTotal;
  });

  beforeEach(async () => {
    for (const name of ['orders', 'schemes']) {
      await connection.collection(name).deleteMany({ organizationId: orgId });
    }
    await connection.collection('distributors').updateMany({ organizationId: orgId }, { $set: { 'commercial.creditLimit': 0 } });
    await setOutletCredit(1_000_000);
    await setSettings('', '');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('order approval threshold', () => {
    it('sends an order above the threshold for approval', async () => {
      await setSettings(String(orderTotal - 1), '');
      const res = await placeOrder();
      expect(res.body.status).toBe('Pending_Approval');
      const approval = await approvalFor(res.body.orderNumber);
      expect(approval.type).toBe('Order Value');
      expect(approval.reason).toMatch(/above the approval threshold/);
      expect(approval.amount).toBe(orderTotal);
    });

    it('accepts an order at the threshold', async () => {
      await setSettings(String(orderTotal), '');
      const res = await placeOrder();
      expect(res.body.status).not.toBe('Pending_Approval');
    });

    it('does nothing when the threshold is blank', async () => {
      await setSettings('', '');
      const res = await placeOrder();
      expect(res.body.status).not.toBe('Pending_Approval');
      expect(await approvalFor(res.body.orderNumber)).toBeUndefined();
    });
  });

  describe('discount authority', () => {
    it('accepts a discount within the authority', async () => {
      await setSettings('', '10');
      const res = await placeOrder({ discount: LINE_VALUE * 0.1 });
      expect(res.body.status).not.toBe('Pending_Approval');
    });

    it('sends a discount above the authority for approval', async () => {
      await setSettings('', '10');
      const res = await placeOrder({ discount: LINE_VALUE * 0.15 });
      expect(res.body.status).toBe('Pending_Approval');
      const approval = await approvalFor(res.body.orderNumber);
      expect(approval.type).toBe('Discount');
      expect(approval.reason).toMatch(/Discount of 15% on .* is above the 10% allowed without approval/);
    });

    it('does nothing when the authority is blank', async () => {
      await setSettings('', '');
      const res = await placeOrder({ discount: LINE_VALUE * 0.3 });
      expect(res.body.status).not.toBe('Pending_Approval');
    });

    it("allows a scheme's discount on top of the authority", async () => {
      await setSettings('', '10');
      const schemeId = await insertScheme(15, QUANTITY);
      const within = await placeOrder({ discount: LINE_VALUE * 0.25, appliedSchemeId: schemeId });
      expect(within.body.status).not.toBe('Pending_Approval');
      const above = await placeOrder({ discount: LINE_VALUE * 0.26, appliedSchemeId: schemeId });
      expect(above.body.status).toBe('Pending_Approval');
      expect((await approvalFor(above.body.orderNumber)).reason).toMatch(/above the 25% allowed/);
    });

    it('keeps a scheme running through its last day in India', async () => {
      await setSettings('', '10');
      const istToday = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
      const schemeId = await insertScheme(15, QUANTITY, { validFrom: '2020-01-01', validUntil: istToday });
      const res = await placeOrder({ discount: LINE_VALUE * 0.25, appliedSchemeId: schemeId });
      expect(res.body.status).not.toBe('Pending_Approval');
    });

    // An order booked offline while the scheme ran can sync after it ends.
    it('books an order whose scheme has ended, judging its discount by the authority alone', async () => {
      await setSettings('', '10');
      const schemeId = await insertScheme(15, QUANTITY, { validFrom: '2020-01-01', validUntil: '2020-12-31' });
      const res = await placeOrder({ discount: LINE_VALUE * 0.15, appliedSchemeId: schemeId });
      expect(res.body.status).toBe('Pending_Approval');
      expect((await approvalFor(res.body.orderNumber)).reason).toMatch(/Discount of 15% on .* is above the 10% allowed/);
    });

    it('does not allow the discount of a scheme the line does not qualify for', async () => {
      await setSettings('', '10');
      const schemeId = await insertScheme(15, QUANTITY + 1);
      const res = await placeOrder({ discount: LINE_VALUE * 0.15, appliedSchemeId: schemeId });
      expect(res.body.status).toBe('Pending_Approval');
    });
  });

  it('lists every reason an order needs approval', async () => {
    await setSettings('1', '10');
    const res = await placeOrder({ discount: LINE_VALUE * 0.2 });
    const approval = await approvalFor(res.body.orderNumber);
    expect(approval.type).toBe('Discount, Order Value');
    expect(approval.reason).toMatch(/Discount of 20%.*above the approval threshold/);
  });

  describe('approving an order that waited for approval', () => {
    const decide = async (orderNumber: string) => {
      const approval = await approvalFor(orderNumber);
      await api().put(`/approvals/${approval.id ?? approval._id}`).set(auth).send({ status: 'Approved' }).expect(200);
      const orders = await api().get('/orders').set(auth).expect(200);
      return orders.body.find((o: any) => o.orderNumber === orderNumber);
    };

    it('sends it back to the queue when it fits the credit limit', async () => {
      // Room for the order once: it must not count both as open and as new.
      await setOutletCredit(orderTotal);
      await setSettings('1', '');
      const res = await placeOrder();
      expect(res.body.status).toBe('Pending_Approval');
      expect((await decide(res.body.orderNumber)).status).toBe('Submitted');
    });

    it('holds it for credit when it is over the credit limit', async () => {
      await setOutletCredit(orderTotal - 1);
      await setSettings('1', '');
      const res = await placeOrder();
      expect(res.body.status).toBe('Pending_Approval');
      expect((await decide(res.body.orderNumber)).status).toBe('Hold_Credit');
    });

    it('holds it for credit when a manager approves the order directly', async () => {
      await setOutletCredit(orderTotal - 1);
      await setSettings('1', '');
      const res = await placeOrder();
      const approved = await api().post(`/orders/${res.body._id}/approve`).set(auth).send({}).expect(201);
      expect(approved.body.status).toBe('Hold_Credit');
      expect((await approvalFor(res.body.orderNumber)).status).toBe('Approved');
    });
  });
});
