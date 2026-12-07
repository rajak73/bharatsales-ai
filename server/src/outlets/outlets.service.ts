import { NotFoundException, BadRequestException, ForbiddenException } from '../core/http-errors';
import { RBAC, Action, Resource, type Role } from '@bharatsales/permissions';
import { Model, isValidObjectId } from 'mongoose';
import { Outlet } from '../schemas/outlet.schema';
import { Order } from '../schemas/order.schema';
import { Visit } from '../schemas/visit.schema';
import { Outlet as SharedOutlet } from '@bharatsales/shared-types';
import { Tenant } from '../schemas/tenant.schema';
import { HierarchyService } from '../hierarchy/hierarchy.service';
import { NotificationsService } from '../notifications/notifications.service';
import { toSafeUpdate } from '../core/query-safety';

export class OutletsService {
  constructor(
    private outletModel: Model<Outlet>,
    private orderModel: Model<Order>,
    private visitModel: Model<Visit>,
    private tenantModel: Model<Tenant>,
    private userModel: Model<any>,
    private readonly hierarchyService: HierarchyService,
    private readonly notificationsService: NotificationsService
  ) {}

  async findAllByOrgId(organizationId: string, user?: any): Promise<Outlet[]> {
    const query: any = { organizationId };

    if (user && user.role === 'Distributor') {
      // Distributors have no territories; their outlets are the ones routed
      // to them (and the ones on orders they serve), so the app and the web
      // dashboard can show outlet names instead of raw ids.
      if (!user.distributorId) return [];
      const distributorId = String(user.distributorId);
      const orders = await this.orderModel
        .find({ organizationId, assignedDistributorId: distributorId })
        .select('outletId')
        .exec();
      const outletIds = [...new Set(orders.map((o: any) => o.outletId).filter(Boolean).map(String))];
      query.$or = [
        { 'commercial.assignedDistributorId': distributorId },
        { _id: { $in: outletIds.filter((id) => isValidObjectId(id)) } },
      ];
    } else if (user && !['Super Admin', 'Organization Admin'].includes(user.role)) {
      if (!user.territoryIds || user.territoryIds.length === 0) {
        return []; // Non-admin with no territory sees nothing
      }
      const descendantIds = await this.hierarchyService.getDescendantTerritoryIds(organizationId, user.territoryIds);
      query.$or = [
        { territoryId: { $in: descendantIds } },
        { territoryId: { $exists: false } },
        { territoryId: null }
      ];
    }

    return this.outletModel.find(query).exec();
  }

  async getOutlet360(organizationId: string, outletId: string) {
    const [outlet, recentOrders, recentVisits] = await Promise.all([
      this.outletModel.findOne({ _id: outletId, organizationId }).exec(),
      this.orderModel.find({ outletId, organizationId }).sort({ createdAt: -1 }).limit(5).exec(),
      this.visitModel.find({ outlet: outletId, organizationId }).populate('user', 'name').sort({ checkInTime: -1 }).limit(5).exec(),
    ]);

    if (!outlet) {
      throw new NotFoundException('Outlet not found');
    }

    const totalOrders = await this.orderModel.countDocuments({ outletId, organizationId }).exec();
    const allOrders = await this.orderModel.find({ outletId, organizationId }).exec();
    const totalRevenue = allOrders.reduce((sum, order) => sum + (order.totals?.grandTotal || 0), 0);
    const averageOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    return {
      outlet: {
        id: (outlet as any)._id.toString(),
        code: outlet.code,
        name: outlet.name,
        owner: outlet.ownerName,
        status: outlet.status,
        tier: outlet.tier,
        category: outlet.category,
        mobile: outlet.mobile,
        address: outlet.location?.address || 'N/A',
        state: outlet.location?.state || 'Unknown',
        pin: outlet.location?.pinCode || 'Unknown',
        gstin: outlet.tax?.gstin || 'N/A',
        creditLimit: outlet.commercial?.creditLimit || 0,
        outstanding: outlet.commercial?.outstandingBalance || 0,
        distributorId: outlet.commercial?.assignedDistributorId || null,
      },
      recentOrders: recentOrders.map((o: any) => ({
        id: o._id.toString(),
        orderNumber: o.orderNumber,
        date: o.createdAt.toISOString().split('T')[0],
        amount: o.totals?.grandTotal || 0,
        items: o.items?.length || 0,
        status: o.status,
      })),
      recentVisits: recentVisits.map((v: any) => ({
        date: v.checkInTime.toISOString().split('T')[0],
        rep: v.user?.name || 'Unknown Rep',
        duration: v.checkOutTime
          ? `${Math.max(1, Math.round((new Date(v.checkOutTime).getTime() - new Date(v.checkInTime).getTime()) / 60000))} mins`
          : 'In Progress',
        verified: v.isWithinGeofence !== false,
      })),
      analytics: {
        totalOrders,
        totalRevenue,
        averageOrderValue
      }
    };
  }

  async create(organizationId: string, createdByUserId: string, outletData: Partial<SharedOutlet>): Promise<Outlet> {
    const existing = await this.outletModel.findOne({
      organizationId,
      $or: [
        { mobile: outletData.mobile },
        ...(outletData.tax?.gstin ? [{ 'tax.gstin': outletData.tax.gstin }] : [])
      ]
    }).exec();
    if (existing) {
      throw new BadRequestException('An outlet with this mobile number or GSTIN already exists.');
    }

    // Tier limit validation
    const tenant = await this.tenantModel.findById(organizationId).exec();
    if (tenant) {
      const maxOutlets = (tenant as any).commercialSettings?.maxOutlets || 0; // assuming it exists or similar limit
      if (maxOutlets > 0) {
        const currentOutletCount = await this.outletModel.countDocuments({ organizationId }).exec();
        if (currentOutletCount >= maxOutlets) {
          throw new BadRequestException(`Organization has reached its maximum outlet limit of ${maxOutlets}. Please upgrade your plan.`);
        }
      }
    }

    const newOutlet = new this.outletModel({
      ...outletData,
      organizationId,
      status: 'Pending Approval', // BR-002 Default to Pending Approval
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    return newOutlet.save();
  }

  async softDelete(organizationId: string, id: string): Promise<Outlet> {
    const outlet = await this.outletModel.findOne({ _id: id, organizationId });
    if (!outlet) {
      throw new NotFoundException('Outlet not found');
    }
    // BR-015: Never hard delete. Just mark inactive.
    outlet.status = 'Inactive';
    return outlet.save();
  }

  async approve(organizationId: string, id: string): Promise<Outlet> {
    const outlet = await this.outletModel.findOne({ _id: id, organizationId });
    if (!outlet) {
      throw new NotFoundException('Outlet not found');
    }
    outlet.status = 'Active';
    return outlet.save();
  }

  /**
   * Non-admin write rules for PATCH /outlets/:id:
   *  - the outlet must be one the caller can see (same territory rule as
   *    findAllByOrgId);
   *  - commercial terms (credit limit, payment terms, price list, assigned
   *    distributor) and territoryId may only be changed by an Organization
   *    Admin — otherwise a rep could raise a credit limit to dodge the
   *    Hold_Credit check (BR-006);
   *  - status may only be changed by a holder of Outlets:Approve, so the
   *    outlet approval rule (BR-002) cannot be skipped.
   * Values equal to what is already stored are allowed through, because the
   * web/PWA clients send the full commercial subdocument back unchanged.
   */
  private async assertCanUpdate(organizationId: string, outlet: any, data: Record<string, any>, user?: any): Promise<void> {
    if (!user || ['Super Admin', 'Organization Admin'].includes(user.role)) return;

    const territoryId = outlet.territoryId ? String(outlet.territoryId) : null;
    if (territoryId) {
      const territoryIds: string[] = user.territoryIds || [];
      const descendantIds = territoryIds.length
        ? await this.hierarchyService.getDescendantTerritoryIds(organizationId, territoryIds)
        : [];
      if (!descendantIds.includes(territoryId)) {
        throw new NotFoundException('Outlet not found');
      }
    }

    const current = (key: string): any => key.split('.').reduce((v: any, k) => (v == null ? v : v[k]), outlet);
    const changed = (key: string) => {
      const before = current(key);
      const after = data[key];
      return String(before ?? '') !== String(after ?? '');
    };

    const adminOnly = Object.keys(data).filter((k) => k.startsWith('commercial.') || k === 'territoryId');
    const blocked = adminOnly.filter(changed);
    if (blocked.length > 0) {
      throw new ForbiddenException(`Only an Organization Admin can change: ${blocked.join(', ')}`);
    }
    if ('status' in data && changed('status') && !RBAC.can(user.role as Role, Action.Approve, Resource.Outlets)) {
      throw new ForbiddenException('Changing an outlet status requires outlet approval permission');
    }
  }

  async update(organizationId: string, id: string, data: any, user?: any): Promise<Outlet> {
    delete (data as any).organizationId;
    delete (data as any)._id;
    delete (data as any).createdAt;
    delete (data as any).updatedAt;
    const outlet = await this.outletModel.findOne({ _id: id, organizationId });
    if (!outlet) {
      throw new NotFoundException('Outlet not found');
    }
    await this.assertCanUpdate(organizationId, outlet, data, user);

    // Safely apply dot-notation update using mongoose $set (e.g. { 'commercial.assignedDistributorId': 'dist_id' })
    const updated = await this.outletModel.findOneAndUpdate(
      { _id: id, organizationId },
      { $set: toSafeUpdate(data) },
      { returnDocument: 'after' }
    );
    if (!updated) {
      throw new NotFoundException('Outlet not found during update');
    }

    const newDistributorId = data['commercial.assignedDistributorId'];
    const previousDistributorId = outlet.commercial?.assignedDistributorId?.toString();
    if (newDistributorId && newDistributorId !== previousDistributorId) {
      const distributorUsers = await this.userModel.find({ organizationId, role: 'Distributor', distributorId: String(newDistributorId) }).exec();
      for (const distributorUser of distributorUsers) {
        this.notificationsService.create(organizationId, distributorUser._id.toString(), {
          type: 'distributor_assigned',
          title: 'New Outlet Assigned',
          message: `Outlet ${updated.name} has been assigned to you.`
        }).catch(() => {});
      }
    }

    return updated;
  }
}
