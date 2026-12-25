import { BadRequestException, ForbiddenException } from '../core/http-errors';
import { Logger } from '../core/logger';
import { randomBytes } from 'crypto';
import { Model, Connection, isValidObjectId } from 'mongoose';
import { RBAC, Action, Resource, Role } from '@bharatsales/permissions';
import { Order, Outlet, Scheme, Distributor, Product } from '@bharatsales/shared-types';
import { InventoryService } from '../inventory/inventory.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { HierarchyService } from '../hierarchy/hierarchy.service';
import { AttendanceService } from '../attendance/attendance.service';
import { NotificationsService } from '../notifications/notifications.service';
import { asId } from '../core/query-safety';
import { istDateString } from '../core/business-day';
import { DeliveredLine, OrderLine, partialDeliveryValue } from './delivered-value';

/**
 * Orders whose value counts toward credit exposure (BR-006): everything the
 * outlet has ordered that is still on its way to delivery, including orders
 * waiting for approval or held for credit or stock, since any of them can
 * still be approved and shipped. Delivered and Partial_Delivery are final
 * states, so they are not open orders: their value counts through
 * unbilledDeliveredValue until they are invoiced, and through the outlet's
 * outstanding balance after that.
 */
export const CREDIT_EXPOSURE_STATUSES: readonly Order['status'][] = [
  'Submitted',
  'Pending_Approval',
  'Hold_Credit',
  'Hold_Stock',
  'Approved',
  'Dispatched',
];

interface UnbilledPartialDelivery {
  grandTotal: number;
  items?: OrderLine[];
  deliveredItems?: DeliveredLine[];
}

/**
 * A new order number. The time part keeps numbers roughly sortable; the
 * random part keeps two orders created in the same millisecond (offline sync
 * pushes a whole batch at once) from colliding on the unique
 * { organizationId, orderNumber } index.
 */
export function generateOrderNumber(now: number = Date.now()): string {
  return `ORD-${now}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

/**
 * Minimum remaining shelf life (in days) a batch needs before it may be
 * reserved for an order: 20% of the product's shelf life. Shared by the
 * submit-time stock check and the reservation made at approval so both
 * judge the same batches.
 */
export function minShelfLifeDaysFor(product: { shelfLifeDays?: number } | null | undefined): number {
  return product?.shelfLifeDays ? Math.floor(product.shelfLifeDays * 0.2) : 0;
}

/** Why a new order has to wait for a manager's approval. */
interface ApprovalReason {
  type: 'Price Override' | 'Discount' | 'Order Value';
  reason: string;
}

/**
 * Reads one of the tenant's approval settings (orderApprovalThreshold,
 * discountAuthority). A blank or unusable value means the rule is off.
 */
function approvalSetting(value: unknown): number | null {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * The discount percentage a scheme gives an order line, worked out as the
 * order apps do it: a percentage scheme for this product, on a line of at
 * least the scheme's minimum quantity.
 */
function schemeDiscountPercent(scheme: Scheme | undefined, item: { productId: string; quantity: number }): number {
  if (!scheme || scheme.type !== 'PERCENTAGE_DISCOUNT') return 0;
  const forProduct = !scheme.applicableProductIds?.length || scheme.applicableProductIds.includes(item.productId);
  return forProduct && item.quantity >= (scheme.minQuantity || 0) ? scheme.discountPercentage || 0 : 0;
}

/**
 * Whether a scheme is on for the IST calendar day `today` (YYYY-MM-DD).
 * validFrom/validUntil are the calendar days picked on the Pricing page, both
 * included; the apps pick schemes by the same rule (api-client bestScheme).
 */
function isSchemeRunning(scheme: Scheme, today: string): boolean {
  return !!scheme.isActive
    && (!scheme.validFrom || scheme.validFrom.slice(0, 10) <= today)
    && (!scheme.validUntil || today <= scheme.validUntil.slice(0, 10));
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private orderModel: Model<Order>,
    private outletModel: Model<Outlet>,
    private schemeModel: Model<Scheme>,
    private distributorModel: Model<Distributor>,
    private productModel: Model<Product>,
    private inventoryService: InventoryService,
    // (ModuleRef was injected here under Nest but never used — removed.)
    private approvalsService: ApprovalsService,
    private hierarchyService: HierarchyService,
    private attendanceService: AttendanceService,
    private notificationsService: NotificationsService,
    private connection: Connection,
    // Tenant settings: the order approval threshold and discount authority.
    private tenantModel?: Model<any>,
  ) {}

  async findAll(organizationId: string, user?: any, mine?: boolean): Promise<Order[]> {
    const query: any = { organizationId };

    if (user && user.role === 'Distributor') {
      // A Distributor sees only orders routed to them, not territory-based access
      // (distributors aren't assigned territories the same way reps/managers are).
      query.assignedDistributorId = user.distributorId || '__none__';
    } else if (user && user.role === 'Sales Representative') {
      // A Sales Representative sees only their own orders, never another
      // rep's — territory scoping alone isn't enough here since a territory
      // can have more than one rep assigned to it.
      query.createdByUserId = user.sub;
    } else if (user && !['Super Admin', 'Organization Admin'].includes(user.role)) {
      if (!user.territoryIds || user.territoryIds.length === 0) {
        return []; // Non-admin with no territory sees nothing
      }

      const descendantIds = await this.hierarchyService.getDescendantTerritoryIds(organizationId, user.territoryIds);

      // Fetch outlets that belong to these territories
      const accessibleOutlets = await this.outletModel.find({
        organizationId,
        territoryId: { $in: descendantIds }
      }).select('_id').exec();

      const accessibleOutletIds = accessibleOutlets.map(o => o._id.toString());
      query.outletId = { $in: accessibleOutletIds };
    }

    if (mine && user?.sub) {
      query.createdByUserId = user.sub;
    }

    return this.orderModel.find(query).sort({ createdAt: -1 }).exec();
  }

  async create(organizationId: string, userId: string, orderData: Partial<Order>): Promise<Order> {
    delete (orderData as any).organizationId;
    delete (orderData as any)._id;
    delete (orderData as any).createdAt;
    delete (orderData as any).updatedAt;
    if (!orderData.idempotencyKey) {
      throw new BadRequestException('idempotencyKey is required');
    }

    // 1. Idempotency Check (BR-019)
    const idempotencyKey = String(orderData.idempotencyKey);
    const existingOrder = await this.orderModel.findOne({ 
      organizationId, 
      idempotencyKey 
    });

    if (existingOrder) {
      this.logger.log(`Idempotent return for order ${orderData.idempotencyKey}`);
      return existingOrder;
    }

    // BR-002: Check Attendance Session
    const userRole = await this.hierarchyService.getUserRole(userId);
    if (!['Super Admin', 'Organization Admin'].includes(userRole?.name || '')) {
      const activeSession = await this.attendanceService.getCurrentSession(userId);
      if (!activeSession) {
        throw new BadRequestException('Cannot create order: Attendance not started. You must clock in first.');
      }
    }

    const outlet = await this.outletModel.findOne({ _id: asId(orderData.outletId), organizationId });
    if (!outlet) {
      throw new BadRequestException('Outlet not found');
    }

    // BR-003: Check Outlet Assignment
    if (!['Super Admin', 'Organization Admin'].includes(userRole?.name || '')) {
      const userTerritories = await this.hierarchyService.getUserTerritories(userId);
      const descendantIds = await this.hierarchyService.getDescendantTerritoryIds(organizationId, userTerritories);
      if (!outlet.territoryId || !descendantIds.includes(outlet.territoryId)) {
        throw new BadRequestException('Cannot create order: This outlet is not assigned to your territory.');
      }
    }

    // 2. Fetch Product Master Data to validate prices and calculate exact GST
    // Enforce tenant isolation (BRD Phase 8)
    const productIds = (orderData.items || []).map((i: any) => i.productId);
    const products = await this.productModel.find({ _id: { $in: productIds }, organizationId });
    const productMap = new Map(products.map(p => [p._id.toString(), p]));

    const schemeIds = (orderData.items || []).map((i: any) => i.appliedSchemeId).filter(Boolean);
    const schemes = await this.schemeModel.find({ _id: { $in: schemeIds }, organizationId });
    const schemeMap = new Map(schemes.map(s => [s._id.toString(), s]));

    // 3. Determine Inter-state vs Intra-state (BR-004) and Automatic Distributor Routing (BR-007)
    let isInterState = false;
    
    // Auto-route to the mapped distributor if not explicitly provided
    if (!orderData.assignedDistributorId && outlet.commercial?.assignedDistributorId) {
      orderData.assignedDistributorId = outlet.commercial.assignedDistributorId.toString();
    }

    let assignedDistributor = null;
    if (orderData.assignedDistributorId) {
      assignedDistributor = await this.distributorModel.findOne({ _id: String(orderData.assignedDistributorId), organizationId });
      if (assignedDistributor) {
        if (assignedDistributor.status !== 'Active') {
          throw new BadRequestException(`Cannot route order to inactive distributor ${assignedDistributor.name}`);
        }
        if (assignedDistributor.location?.state !== outlet.location?.state) {
          isInterState = true;
        }
      }
    }

    // 4. Validate Items (BR-022 Minimum Price, Scheme Validation & BR-004 GST Calculation)
    const approvalReasons: ApprovalReason[] = [];
    const tenant: any = isValidObjectId(organizationId)
      ? await this.tenantModel?.findById(organizationId).select('orderApprovalThreshold discountAuthority').lean()
      : null;
    const approvalThreshold = approvalSetting(tenant?.orderApprovalThreshold);
    const discountAuthority = approvalSetting(tenant?.discountAuthority);
    const today = istDateString();

    const items = (orderData.items || []).map((item: any) => {
      const product = productMap.get(item.productId);
      if (!product) {
        throw new BadRequestException(`Product ${item.productId} not found`);
      }

      // BR-022: only a running scheme earns its discount. A scheme that ended
      // (or was switched off) before an offline order synced no longer fails
      // the order: the line's discount is judged like any other discount below.
      const scheme = item.appliedSchemeId ? schemeMap.get(item.appliedSchemeId) : undefined;
      const runningScheme = scheme && isSchemeRunning(scheme, today) ? scheme : undefined;

      // Trigger approval instead of throwing error if price is below minimum (BR-022)
      if (item.unitPrice < product.pricing.basePrice) {
        approvalReasons.push({
          type: 'Price Override',
          reason: `Unit price of ${product.name} is below minimum base price of ${product.pricing.basePrice}.`,
        });
      }

      // Trigger approval if item quantity is less than Minimum Order Quantity (BR-023)
      if (item.quantity < (product.moq || 1)) {
        approvalReasons.push({
          type: 'Price Override',
          reason: `Quantity of ${product.name} (${item.quantity}) is below MOQ of ${product.moq || 1}.`,
        });
      }

      const baseSubTotal = item.unitPrice * item.quantity;
      const discount = Number(item.discount) || 0;
      if (discount < 0 || discount > baseSubTotal) {
        throw new BadRequestException(
          `Discount on ${product.name} (${discount}) cannot exceed the line value (${baseSubTotal}).`,
        );
      }
      // A line discount lowers the effective unit price just like a price
      // override does, so it goes through the same BR-022 approval.
      const effectiveUnitPrice = item.quantity > 0 ? (baseSubTotal - discount) / item.quantity : item.unitPrice;
      if (discount > 0 && effectiveUnitPrice < product.pricing.basePrice) {
        approvalReasons.push({
          type: 'Price Override',
          reason: `Discounted unit price of ${product.name} (${effectiveUnitPrice.toFixed(2)}) is below minimum base price of ${product.pricing.basePrice}.`,
        });
      }
      // Discount authority (BR-026): the percentage a rep may take off a line
      // without approval, on top of the scheme the line qualifies for.
      if (discountAuthority !== null && discount > 0 && baseSubTotal > 0) {
        const allowedPercent = schemeDiscountPercent(runningScheme, item) + discountAuthority;
        // One paisa of slack for the floating-point scheme maths in the apps.
        if (discount > (baseSubTotal * allowedPercent) / 100 + 0.01) {
          const percent = Number(((discount / baseSubTotal) * 100).toFixed(2));
          approvalReasons.push({
            type: 'Discount',
            reason: `Discount of ${percent}% on ${product.name} is above the ${allowedPercent}% allowed without approval.`,
          });
        }
      }
      const subTotal = baseSubTotal - discount;
      
      const gstRate = product.pricing.gstPercentage || 0;
      const gstAmount = parseFloat((subTotal * (gstRate / 100)).toFixed(2));
      
      let cgstAmount = 0, sgstAmount = 0, igstAmount = 0;
      
      if (isInterState) {
        igstAmount = gstAmount;
      } else {
        // Fix precision issues so cgst + sgst perfectly equals gstAmount
        cgstAmount = Math.round((gstAmount / 2) * 100) / 100;
        sgstAmount = Math.round((gstAmount - cgstAmount) * 100) / 100;
      }

      return {
        ...item,
        sku: product.sku,
        name: product.name,
        discount: item.discount || 0,
        gstPercentage: gstRate,
        subTotal: parseFloat(subTotal.toFixed(2)),
        cgstAmount,
        sgstAmount,
        igstAmount,
        total: parseFloat((subTotal + cgstAmount + sgstAmount + igstAmount).toFixed(2)),
      };
    });

    const totals = {
      subTotal: parseFloat(items.reduce((sum: number, item: any) => sum + item.subTotal, 0).toFixed(2)),
      discountTotal: parseFloat(items.reduce((sum: number, item: any) => sum + item.discount, 0).toFixed(2)),
      cgstTotal: parseFloat(items.reduce((sum: number, item: any) => sum + item.cgstAmount, 0).toFixed(2)),
      sgstTotal: parseFloat(items.reduce((sum: number, item: any) => sum + item.sgstAmount, 0).toFixed(2)),
      igstTotal: parseFloat(items.reduce((sum: number, item: any) => sum + item.igstAmount, 0).toFixed(2)),
      grandTotal: parseFloat(items.reduce((sum: number, item: any) => sum + item.total, 0).toFixed(2)),
    };

    // Order approval threshold (BR-026): orders above it need approval.
    if (approvalThreshold !== null && totals.grandTotal > approvalThreshold) {
      approvalReasons.push({
        type: 'Order Value',
        reason: `Order value ${rupees(totals.grandTotal)} is above the approval threshold of ${rupees(approvalThreshold)}.`,
      });
    }

    // Clients may only choose between saving a Draft and submitting. Any other
    // client-supplied status (e.g. 'Approved') is ignored — the server decides
    // Pending_Approval / Hold_Credit / Hold_Stock below.
    let initialStatus: Order['status'] = orderData.status === 'Draft' ? 'Draft' : 'Submitted';

    // Draft orders skip credit and stock checks completely until submitted
    if (initialStatus === 'Draft') {
      this.logger.log(`Order saved as Draft for outlet ${outlet._id}`);
    } else if (approvalReasons.length > 0) {
      // The credit check runs once a manager approves (resolveApprovalRequest).
      initialStatus = 'Pending_Approval';
      this.logger.warn(`Order placed on Pending_Approval. Reason: ${approvalReasons.map((r) => r.reason).join(' ')}`);
    } else {
      // 5. Credit Exposure Calculation (BR-006)
      const creditHold = await this.creditHold(outlet, assignedDistributor, totals.grandTotal);
      if (creditHold) {
        initialStatus = 'Hold_Credit';
        this.logger.warn(`Order placed on Hold_Credit. ${creditHold}`);
      } else {
        // BR-016: If exposure is fine, check stock availability.
        let hasInsufficientStock = false;
        for (const item of items) {
          // Same batch eligibility as reserveStock() at approval, including
          // the minimum shelf life, so an order is not shown as Submitted
          // only to land on Hold_Stock when it is approved.
          const isStockAvailable = await this.inventoryService.checkStockAvailable(
            organizationId,
            item.productId,
            item.quantity,
            minShelfLifeDaysFor(productMap.get(item.productId) as any),
          );
          if (!isStockAvailable) {
            hasInsufficientStock = true;
            break;
          }
        }
        if (hasInsufficientStock) {
          initialStatus = 'Hold_Stock';
          this.logger.warn(`Order placed on Hold_Stock due to insufficient inventory for one or more items.`);
        }
      }
    }

    // Never trust client-supplied workflow/audit fields.
    delete (orderData as any).statusHistory;
    delete (orderData as any).createdByUserId;
    // The server numbers orders. Client-made numbers (the apps used a random
    // 5-digit suffix) collide on the unique index and fail the whole order.
    delete (orderData as any).orderNumber;

    const newOrder = new this.orderModel({
      ...orderData,
      orderNumber: generateOrderNumber(),
      createdByUserId: userId,
      items,
      totals,
      organizationId,
      status: initialStatus,
    });

    const session = await this.connection.startSession();
    session.startTransaction();

    try {
      const savedOrder = await newOrder.save({ session });

      if (initialStatus === 'Pending_Approval') {
        await this.approvalsService.createApproval(organizationId, {
          outlet: outlet.name,
          order: savedOrder.orderNumber,
          type: [...new Set(approvalReasons.map((r) => r.type))].join(', '),
          reason: approvalReasons.map((r) => r.reason).join(' '),
          amount: totals.grandTotal,
          priority: 'High',
          requestedBy: userId
        }, session);
      }

      await session.commitTransaction();
      return savedOrder;
    } catch (error: any) {
      await session.abortTransaction();
      // Handle race condition on idempotency key
      if (error.code === 11000 && error.keyPattern?.idempotencyKey) {
        this.logger.log(`Idempotent return (race condition) for order ${orderData.idempotencyKey}`);
        return this.orderModel.findOne({ organizationId, idempotencyKey }) as any;
      }
      throw error;
    } finally {
      session.endSession();
    }
  }

  async updateStatus(
    organizationId: string, 
    orderId: string, 
    status: Order['status'], 
    actorId: string, 
    reason?: string,
    session?: any
  ): Promise<Order> {
    const order = await this.orderModel.findOne({ _id: asId(orderId), organizationId }).session(session);
    if (!order) {
      throw new BadRequestException(`Order ${orderId} not found`);
    }

    // Mirrors the real persisted status enum on the Order schema exactly
    // (server/src/schemas/order.schema.ts) — previously included
    // 'Allocated'/'Damaged_Delivery'/'Returned'/'Closed' transitions that
    // aren't valid enum values, so those states could never actually be
    // reached (Mongoose validation would reject them).
    const validTransitions: Record<string, string[]> = {
      'Draft': ['Submitted', 'Cancelled'],
      'Submitted': ['Pending_Approval', 'Hold_Credit', 'Hold_Stock', 'Approved', 'Rejected', 'Cancelled'],
      'Pending_Approval': ['Submitted', 'Hold_Credit', 'Approved', 'Rejected', 'Cancelled'],
      'Hold_Credit': ['Approved', 'Rejected', 'Cancelled'],
      'Hold_Stock': ['Approved', 'Rejected', 'Cancelled'],
      'Approved': ['Dispatched', 'Cancelled'],
      'Dispatched': ['Delivered', 'Partial_Delivery', 'Cancelled'],
      'Delivered': [],
      'Partial_Delivery': [],
      'Rejected': [],
      'Cancelled': []
    };

    if (validTransitions[order.status as string] && !validTransitions[order.status as string].includes(status as string)) {
      throw new BadRequestException(`Invalid order state transition from ${order.status} to ${status}`);
    }

    order.status = status;
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status,
      actorId,
      timestamp: new Date().toISOString(),
      reason
    });

    return await order.save({ session }) as any;
  }

  /**
   * PUT /orders/:id/status. A bare status change must never let a user skip
   * the real workflows (stock reservation on approve, stock deduction on
   * dispatch, reservation release on cancel/reject), and only roles holding
   * Orders:Approve may move an order forward. The one thing a user without
   * Orders:Approve may do here is cancel an order they created themselves.
   */
  async changeStatus(
    organizationId: string,
    orderId: string,
    status: Order['status'],
    user: { sub: string; role: string; distributorId?: string },
    reason?: string,
  ): Promise<Order> {
    const order: any = await this.findById(organizationId, orderId);
    const canApprove = RBAC.can(user.role as Role, Action.Approve, Resource.Orders);
    const isCreator = !!order.createdByUserId && order.createdByUserId.toString() === user.sub;

    if (status === 'Cancelled') {
      if (!canApprove && !isCreator) {
        throw new ForbiddenException('Only the order creator or an approver can cancel this order');
      }
    } else if (!canApprove) {
      throw new ForbiddenException(`User with role ${user.role} does not have approve permission on ${Resource.Orders}`);
    }
    if (!(status === 'Cancelled' && isCreator)) {
      this.assertDistributorOwnsOrder(order, user);
    }

    switch (status) {
      case 'Cancelled':
        // Releases any stock reservations held by an Approved order.
        return this.cancelOrder(organizationId, orderId, user.sub, reason);
      case 'Approved':
        // Goes through FEFO reservation, exactly like POST /orders/:id/approve.
        return this.approveOrder(organizationId, orderId, user.sub, undefined, reason, this.reservationScope(user));
      case 'Rejected':
        return this.rejectOrder(organizationId, orderId, user.sub, reason);
      case 'Dispatched':
        // Deducts reserved stock, exactly like POST /orders/:id/dispatch.
        return this.dispatchOrder(organizationId, orderId, user.sub);
      default:
        return this.updateStatus(organizationId, orderId, status, user.sub, reason);
    }
  }

  /**
   * BR-006: whether an order worth `grandTotal` takes the outlet, or the
   * distributor it is routed to, over its credit limit. Returns what was
   * exceeded, or null. `excludeOrderId` is an order that is already saved
   * (one coming back from approval), so that it is not counted twice: once as
   * an open order and once as the new one.
   */
  private async creditHold(outlet: any, distributor: any, grandTotal: number, excludeOrderId?: string): Promise<string | null> {
    const notThisOrder = excludeOrderId ? { _id: { $ne: asId(excludeOrderId) } } : {};
    const openValue = (orders: any[]) => orders.reduce((sum, ord) => sum + (ord.totals?.grandTotal || ord.total || 0), 0);

    const openOrders = await this.orderModel.find({
      outletId: String(outlet._id),
      status: { $in: [...CREDIT_EXPOSURE_STATUSES] },
      ...notThisOrder,
    });
    const unbilledDelivered = await this.unbilledDeliveredValue(String(outlet._id));
    const projectedExposure = outlet.commercial.outstandingBalance + openValue(openOrders) + unbilledDelivered + grandTotal;

    let projectedDistributorExposure = grandTotal;
    if (distributor) {
      const openDistributorOrders = await this.orderModel.find({
        assignedDistributorId: String(distributor._id),
        status: { $in: [...CREDIT_EXPOSURE_STATUSES] },
        ...notThisOrder,
      });
      projectedDistributorExposure += (distributor.commercial?.outstandingBalance || 0) + openValue(openDistributorOrders);
    }

    if (projectedExposure > outlet.commercial.creditLimit) {
      return `Projected Exposure: ₹${projectedExposure}, Limit: ₹${outlet.commercial.creditLimit}`;
    }
    const distributorLimit = distributor?.commercial?.creditLimit ?? 0;
    if (distributor && distributorLimit > 0 && projectedDistributorExposure > distributorLimit) {
      return `Distributor Projected Exposure: ₹${projectedDistributorExposure}, Limit: ₹${distributorLimit}`;
    }
    return null;
  }

  /**
   * BR-006 "Unbilled Delivered Value": goods the outlet has received that are
   * not invoiced yet. An invoice adds its amount to the outlet's outstanding
   * balance, so an order counts here only until it has one. Outlet only: the
   * invoice is the outlet's, so a distributor's exposure would drop the order
   * again as soon as it was billed.
   */
  private async unbilledDeliveredValue(outletId: string): Promise<number> {
    const [result] = await this.orderModel.aggregate<{ delivered: { total: number }[]; partial: UnbilledPartialDelivery[] }>([
      { $match: { outletId, status: { $in: ['Delivered', 'Partial_Delivery'] } } },
      {
        $project: {
          status: 1,
          'items.productId': 1,
          'items.quantity': 1,
          'items.total': 1,
          grandTotal: { $ifNull: ['$totals.grandTotal', { $ifNull: ['$total', 0] }] },
          orderKey: { $toString: '$_id' },
        },
      },
      { $lookup: { from: 'invoices', localField: 'orderKey', foreignField: 'orderId', as: 'invoices' } },
      { $match: { invoices: { $size: 0 } } },
      {
        $facet: {
          delivered: [{ $match: { status: 'Delivered' } }, { $group: { _id: null, total: { $sum: '$grandTotal' } } }],
          partial: [
            { $match: { status: 'Partial_Delivery' } },
            { $lookup: { from: 'dispatches', localField: 'orderKey', foreignField: 'orderId', as: 'dispatches' } },
            { $project: { grandTotal: 1, items: 1, deliveredItems: { $first: '$dispatches.deliveredItems' } } },
          ],
        },
      },
    ]);
    const delivered = result?.delivered[0]?.total ?? 0;
    const partial = (result?.partial ?? []).reduce((sum, order) => sum + partialDeliveryValue(order.grandTotal, order.items, order.deliveredItems), 0);
    return parseFloat((delivered + partial).toFixed(2));
  }

  /**
   * A Distributor only ever sees orders routed to them (see findAll); make
   * sure they also can't approve/dispatch/reject someone else's order by id.
   */
  async assertDistributorCanActOnOrder(
    organizationId: string,
    orderId: string,
    user: { role: string; distributorId?: string },
  ): Promise<void> {
    if (user.role !== 'Distributor') return;
    const order = await this.findById(organizationId, orderId);
    this.assertDistributorOwnsOrder(order, user);
  }

  assertDistributorOwnsOrder(order: any, user: { role: string; distributorId?: string }): void {
    if (user.role === 'Distributor') {
      const assigned = order?.assignedDistributorId?.toString();
      if (!user.distributorId || assigned !== user.distributorId) {
        throw new ForbiddenException('This order is not assigned to you');
      }
    }
  }

  async approveOrder(
    organizationId: string, 
    orderId: string, 
    actorId: string, 
    manualAllocations?: Record<string, { batch: string; quantity: number }[]>,
    reason?: string,
    // When the approver is a Distributor, only their own batches may be
    // reserved (never another distributor's or the company's stock).
    opts: { distributorId?: string } = {},
  ): Promise<Order> {
    const session = await this.connection.startSession();
    session.startTransaction();
    let aborted = false;
    try {
      const order = await this.orderModel.findOne({ _id: asId(orderId), organizationId }).session(session);
      if (!order) {
        throw new BadRequestException(`Order ${orderId} not found`);
      }

      if (!['Submitted', 'Hold_Stock', 'Pending_Approval'].includes(order.status as string)) {
        throw new BadRequestException(`Order cannot be approved from status ${order.status}`);
      }
      // Pending_Approval means a manager has to sign off a price, MOQ,
      // discount or order value exception first (Approvals). A Distributor
      // accepting the order must not be able to skip that step.
      if (order.status === 'Pending_Approval' && opts.distributorId) {
        throw new ForbiddenException('This order is waiting for manager approval');
      }
      const wasPendingApproval = order.status === 'Pending_Approval';

      if (wasPendingApproval) {
        const creditHold = await this.creditHoldForOrder(organizationId, order);
        if (creditHold) {
          this.logger.warn(`Approved order ${order.orderNumber} placed on Hold_Credit. ${creditHold}`);
          const held = await this.updateStatus(
            organizationId, orderId, 'Hold_Credit', actorId, `${reason || 'Approved by manager'}; over the credit limit`, session,
          );
          await session.commitTransaction();
          if (order.orderNumber) {
            this.approvalsService.settlePendingForOrder(organizationId, order.orderNumber, 'Approved')
              .catch(err => this.logger.error('Failed to settle approval request', err));
          }
          return held;
        }
      }

      if (manualAllocations && !reason) {
        throw new BadRequestException('A reason is mandatory when providing manual batch overrides');
      }

      // Reserve stock for all items (FEFO) and capture batch allocations
      let hasInsufficientStock = false;
      for (const item of order.items || []) {
        try {
          const product = await this.productModel.findOne({ _id: item.productId, organizationId }).session(session);
          const minShelfLife = minShelfLifeDaysFor(product as any); // Require at least 20% shelf life remaining

          const itemManualAllocations = manualAllocations ? manualAllocations[item.productId] : undefined;
          const allocations = await this.inventoryService.reserveStock(
            organizationId, 
            item.productId, 
            item.quantity, 
            undefined, 
            session,
            itemManualAllocations,
            minShelfLife,
            opts.distributorId,
          );
          item.allocations = allocations;
        } catch (error: any) {
          if (error.message.includes('Insufficient stock')) {
            hasInsufficientStock = true;
            break;
          } else {
            throw error;
          }
        }
      }

      if (hasInsufficientStock) {
        // Roll back every reservation already made for earlier items in this
        // attempt: committing them alongside Hold_Stock leaked reservedStock,
        // because re-approving a Hold_Stock order reserves (and overwrites
        // item.allocations) all over again.
        await session.abortTransaction();
        aborted = true;
        // Record the hold directly: going through updateStatus would attempt
        // a Hold_Stock -> Hold_Stock transition, which isn't a valid transition.
        const held = await this.orderModel.findOneAndUpdate(
          { _id: orderId, organizationId },
          {
            $set: { status: 'Hold_Stock' },
            $push: {
              statusHistory: {
                status: 'Hold_Stock',
                actorId,
                timestamp: new Date().toISOString(),
                reason: 'Insufficient stock during approval attempt',
              },
            },
          } as any,
          { returnDocument: 'after' },
        );
        return held as any;
      }

      order.markModified('items');
      await order.save({ session });
      const updated = await this.updateStatus(organizationId, orderId, 'Approved', actorId, reason || 'Approved by web dashboard', session);
      await session.commitTransaction();

      if (wasPendingApproval && order.orderNumber) {
        // Approving the order directly also settles its pending price request.
        this.approvalsService.settlePendingForOrder(organizationId, order.orderNumber, 'Approved')
          .catch(err => this.logger.error('Failed to settle approval request', err));
      }

      this.notificationsService.create(organizationId, order.createdByUserId, {
        type: 'order_approved',
        title: 'Order Approved',
        message: `Your order ${order.orderNumber || orderId} has been approved.`
      }).catch(err => this.logger.error('Failed to create order-approved notification', err));

      return updated;
    } catch (error) {
      if (!aborted) await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async dispatchOrder(organizationId: string, orderId: string, actorId: string): Promise<Order> {
    const session = await this.connection.startSession();
    session.startTransaction();
    try {
      const order = await this.orderModel.findOne({ _id: asId(orderId), organizationId }).session(session);
      if (!order) {
        throw new BadRequestException(`Order ${orderId} not found`);
      }

      if (order.status !== 'Approved') {
        throw new BadRequestException(`Order cannot be dispatched from status ${order.status}`);
      }

      // Deduct stock for all items using specific batch allocations
      for (const item of order.items || []) {
        await this.inventoryService.deductStock(organizationId, item.productId, item.quantity, undefined, session, item.allocations);
      }

      const updated = await this.updateStatus(organizationId, orderId, 'Dispatched', actorId, 'Dispatched via operations', session);
      await session.commitTransaction();
      return updated;
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  /** Batch scope for stock reservations made on behalf of `user`. */
  reservationScope(user: { role: string; distributorId?: string }): { distributorId?: string } {
    if (user.role !== 'Distributor') return {};
    if (!user.distributorId) throw new ForbiddenException('Distributor account is not linked to a distributor');
    return { distributorId: user.distributorId };
  }

  /**
   * GET /orders/:id — same visibility rules as findAll: reps see only their
   * own orders, distributors only orders routed to them, other non-admins
   * only orders for outlets in their territories. Anything else is a 404-style
   * "not found" so ids of other users' orders are not confirmed.
   */
  async findByIdForUser(organizationId: string, orderId: string, user: any): Promise<Order> {
    const order: any = await this.findById(organizationId, orderId);
    if (!user || ['Super Admin', 'Organization Admin'].includes(user.role)) return order;

    let visible: boolean;
    if (user.role === 'Distributor') {
      visible = !!user.distributorId && order.assignedDistributorId?.toString() === user.distributorId;
    } else if (user.role === 'Sales Representative') {
      visible = order.createdByUserId?.toString() === user.sub;
    } else {
      if (!user.territoryIds || user.territoryIds.length === 0) {
        visible = false;
      } else {
        const descendantIds = await this.hierarchyService.getDescendantTerritoryIds(organizationId, user.territoryIds);
        const outlet = await this.outletModel
          .findOne({ _id: order.outletId, organizationId, territoryId: { $in: descendantIds } })
          .select('_id')
          .exec();
        visible = !!outlet;
      }
    }
    if (!visible) throw new BadRequestException(`Order ${orderId} not found`);
    return order;
  }

  async findById(organizationId: string, orderId: string): Promise<Order> {
    const order = await this.orderModel.findOne({ _id: orderId, organizationId }).exec();
    if (!order) {
      throw new BadRequestException(`Order ${orderId} not found`);
    }
    return order as any;
  }

  /**
   * Called when a manager decides an order's approval request: price
   * override, MOQ, discount or order value (PUT /approvals/:id). Approving
   * sends the order back into the normal queue (Submitted) so the distributor
   * can accept it and reserve stock, or onto Hold_Credit if it is over a
   * credit limit; rejecting rejects the order. Orders no longer
   * Pending_Approval are left alone.
   */
  async resolveApprovalRequest(
    organizationId: string,
    orderNumber: string,
    decision: 'Approved' | 'Rejected',
    actorId: string,
    reason?: string,
  ): Promise<void> {
    const order: any = await this.orderModel.findOne({ organizationId, orderNumber: String(orderNumber) }).exec();
    if (!order || order.status !== 'Pending_Approval') return;
    const id = order._id.toString();
    if (decision === 'Approved') {
      const creditHold = await this.creditHoldForOrder(organizationId, order);
      if (creditHold) {
        this.logger.warn(`Approved order ${order.orderNumber} placed on Hold_Credit. ${creditHold}`);
        await this.updateStatus(organizationId, id, 'Hold_Credit', actorId, `${reason || 'Approved by manager'}; over the credit limit`);
      } else {
        await this.updateStatus(organizationId, id, 'Submitted', actorId, reason || 'Approved by manager');
      }
    } else {
      await this.rejectOrder(organizationId, id, actorId, reason || 'Rejected by manager');
    }
  }

  /**
   * An order waits in Pending_Approval before its credit check (see create).
   * A manager's approval covers the price, discount or order value, not the
   * credit limit, so the check runs when the order is approved.
   */
  private async creditHoldForOrder(organizationId: string, order: any): Promise<string | null> {
    const outlet = await this.outletModel.findOne({ _id: asId(order.outletId), organizationId });
    if (!outlet) return null;
    const distributor = order.assignedDistributorId
      ? await this.distributorModel.findOne({ _id: String(order.assignedDistributorId), organizationId })
      : null;
    return this.creditHold(outlet, distributor, order.totals?.grandTotal || 0, String(order._id));
  }

  async rejectOrder(organizationId: string, orderId: string, actorId: string, reason?: string): Promise<Order> {
    const session = await this.connection.startSession();
    session.startTransaction();
    try {
      const order = await this.orderModel.findOne({ _id: asId(orderId), organizationId }).session(session);
      if (!order) {
        throw new BadRequestException(`Order ${orderId} not found`);
      }

      if (['Dispatched', 'Delivered', 'Cancelled', 'Rejected'].includes(order.status as string)) {
        throw new BadRequestException(`Order cannot be rejected from status ${order.status}`);
      }

      // Release stock if it was approved, using specific batch allocations
      if (order.status === 'Approved') {
        for (const item of order.items || []) {
          await this.inventoryService.releaseReservedStock(organizationId, item.productId, item.quantity, undefined, session, item.allocations);
        }
      }

      const updated = await this.updateStatus(organizationId, orderId, 'Rejected', actorId, reason || 'Rejected by manager', session);
      await session.commitTransaction();

      this.notificationsService.create(organizationId, order.createdByUserId, {
        type: 'order_rejected',
        title: 'Order Rejected',
        message: `Your order ${order.orderNumber || orderId} was rejected.${reason ? ` Reason: ${reason}` : ''}`
      }).catch(err => this.logger.error('Failed to create order-rejected notification', err));

      return updated;
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async cancelOrder(organizationId: string, orderId: string, actorId: string, reason?: string): Promise<Order> {
    const session = await this.connection.startSession();
    session.startTransaction();
    try {
      const order = await this.orderModel.findOne({ _id: asId(orderId), organizationId }).session(session);
      if (!order) {
        throw new BadRequestException(`Order ${orderId} not found`);
      }

      if (['Dispatched', 'Delivered', 'Cancelled', 'Rejected'].includes(order.status as string)) {
        throw new BadRequestException(`Order cannot be cancelled from status ${order.status}`);
      }

      // Release stock if it was approved, using specific batch allocations
      if (order.status === 'Approved') {
        for (const item of order.items || []) {
          await this.inventoryService.releaseReservedStock(organizationId, item.productId, item.quantity, undefined, session, item.allocations);
        }
      }

      const updated = await this.updateStatus(organizationId, orderId, 'Cancelled', actorId, reason || 'Cancelled by user', session);
      await session.commitTransaction();
      return updated;
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async syncOfflineOrders(organizationId: string, userId: string, ordersData: Partial<Order>[]): Promise<{ success: number; failed: number; errors: any[] }> {
    const results = {
      success: 0,
      failed: 0,
      errors: [] as any[]
    };

    for (const orderData of ordersData) {
      try {
        await this.create(organizationId, userId, orderData);
        results.success++;
      } catch (error: any) {
        results.failed++;
        results.errors.push({ idempotencyKey: orderData.idempotencyKey, error: error.message });
      }
    }

    return results;
  }
}
