import { OrdersService, generateOrderNumber, minShelfLifeDaysFor } from './orders.service';

/**
 * OrdersService.create() with mocked models: order numbering, the approval
 * request joining the order's transaction, and the submit-time stock check
 * using the same shelf-life rule as the reservation made at approval.
 */
describe('OrdersService.create', () => {
  const dbSession = {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    abortTransaction: jest.fn().mockResolvedValue(undefined),
    endSession: jest.fn(),
  };
  const connection = { startSession: jest.fn().mockResolvedValue(dbSession) };
  const inventoryService = { checkStockAvailable: jest.fn() };
  const approvalsService = { createApproval: jest.fn() };
  const hierarchyService = {
    getUserRole: jest.fn().mockResolvedValue({ name: 'Organization Admin' }),
    getUserTerritories: jest.fn().mockResolvedValue([]),
    getDescendantTerritoryIds: jest.fn().mockResolvedValue([]),
  };
  const outlet = { _id: 'outlet1', name: 'Outlet One', location: { state: 'KA' }, commercial: {}, territoryId: 't1' };
  const product = { _id: 'prod1', sku: 'SKU1', name: 'Product 1', pricing: { basePrice: 100, gstPercentage: 18 }, moq: 1, shelfLifeDays: 100 };

  let saved: any[];
  let service: OrdersService;

  beforeEach(() => {
    jest.clearAllMocks();
    saved = [];
    const orderModel: any = function (this: any, data: any) {
      Object.assign(this, data);
      this.save = jest.fn().mockImplementation(async (opts: any) => {
        saved.push({ data, opts });
        return { ...data };
      });
    };
    orderModel.findOne = jest.fn().mockResolvedValue(null);
    service = new OrdersService(
      orderModel,
      { findOne: jest.fn().mockResolvedValue(outlet) } as any,
      { find: jest.fn().mockResolvedValue([]) } as any,
      { findOne: jest.fn().mockResolvedValue(null) } as any,
      { find: jest.fn().mockResolvedValue([product]) } as any,
      inventoryService as any,
      approvalsService as any,
      hierarchyService as any,
      { getCurrentSession: jest.fn() } as any,
      { create: jest.fn() } as any,
      connection as any,
    );
    jest.spyOn(service as any, 'creditHold').mockResolvedValue(null);
  });

  const order = (extra: Record<string, unknown> = {}) => ({
    idempotencyKey: `key-${Math.random()}`,
    outletId: 'outlet1',
    items: [{ productId: 'prod1', quantity: 2, unitPrice: 100 }],
    ...extra,
  });

  it('ignores a client-supplied order number and generates its own', async () => {
    inventoryService.checkStockAvailable.mockResolvedValue(true);
    const result: any = await service.create('org1', 'admin1', order({ orderNumber: 'ORD-12345' }) as any);
    expect(result.orderNumber).not.toBe('ORD-12345');
    expect(result.orderNumber).toMatch(/^ORD-\d+-[0-9A-F]{8}$/);
  });

  it('gives two orders created in the same millisecond different numbers', async () => {
    inventoryService.checkStockAvailable.mockResolvedValue(true);
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      const [a, b]: any[] = await Promise.all([
        service.create('org1', 'admin1', order() as any),
        service.create('org1', 'admin1', order() as any),
      ]);
      expect(a.orderNumber).not.toBe(b.orderNumber);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('checks stock with the same minimum shelf life that reserveStock uses at approval', async () => {
    inventoryService.checkStockAvailable.mockResolvedValue(true);
    await service.create('org1', 'admin1', order() as any);
    expect(inventoryService.checkStockAvailable).toHaveBeenCalledWith('org1', 'prod1', 2, minShelfLifeDaysFor(product));
    expect(minShelfLifeDaysFor(product)).toBe(20);
  });

  it('puts the order on Hold_Stock when only short-dated stock exists', async () => {
    inventoryService.checkStockAvailable.mockResolvedValue(false);
    const result: any = await service.create('org1', 'admin1', order() as any);
    expect(result.status).toBe('Hold_Stock');
  });

  it('writes the approval request inside the order transaction', async () => {
    approvalsService.createApproval.mockResolvedValue({});
    // Unit price below the product's base price needs a manager's approval.
    const result: any = await service.create('org1', 'admin1', order({ items: [{ productId: 'prod1', quantity: 2, unitPrice: 50 }] }) as any);
    expect(result.status).toBe('Pending_Approval');
    expect(approvalsService.createApproval).toHaveBeenCalledTimes(1);
    expect(approvalsService.createApproval.mock.calls[0][2]).toBe(dbSession);
    expect(saved[0].opts).toEqual({ session: dbSession });
  });

  it('aborts the transaction (and so the approval) when writing the approval fails', async () => {
    approvalsService.createApproval.mockRejectedValue(new Error('write failed'));
    await expect(
      service.create('org1', 'admin1', order({ items: [{ productId: 'prod1', quantity: 2, unitPrice: 50 }] }) as any),
    ).rejects.toThrow('write failed');
    expect(dbSession.abortTransaction).toHaveBeenCalled();
    expect(dbSession.commitTransaction).not.toHaveBeenCalled();
  });
});

describe('generateOrderNumber', () => {
  it('keeps the time prefix and adds a random suffix', () => {
    const numbers = new Set(Array.from({ length: 1000 }, () => generateOrderNumber(42)));
    expect(numbers.size).toBe(1000);
    for (const n of numbers) expect(n.startsWith('ORD-42-')).toBe(true);
  });
});
