import { NotFoundException } from '../core/http-errors';
import { Model } from 'mongoose';
import { RBAC, Action, Resource } from '@bharatsales/permissions';
import { SupportTicket } from '../schemas/support-ticket.schema';

export class SupportService {
  constructor(
    private ticketModel: Model<SupportTicket>,
  ) {}

  async create(organizationId: string, raisedByUserId: string, data: { subject: string; message: string; priority?: string }) {
    const ticket = new this.ticketModel({
      organizationId,
      raisedByUserId,
      subject: data.subject,
      message: data.message,
      priority: data.priority || 'Medium',
      status: 'Open'
    });
    return ticket.save();
  }

  async findAllForOrg(organizationId: string) {
    return this.ticketModel.find({ organizationId }).sort({ createdAt: -1 }).exec();
  }

  /**
   * Tickets the caller may see. Organization admins (who manage the org's
   * settings) see every ticket in their org; everyone else (reps, managers,
   * distributors) only sees the tickets they raised. Tickets can hold
   * anything a user typed, so they are not shared across the org by default.
   */
  async findVisibleTo(organizationId: string, user: { sub: string; role: string }) {
    if (RBAC.can(user.role as any, Action.Read, Resource.Settings)) {
      return this.findAllForOrg(organizationId);
    }
    return this.ticketModel
      .find({ organizationId, raisedByUserId: String(user.sub) })
      .sort({ createdAt: -1 })
      .exec();
  }

  // Cross-tenant view for the Super Admin Support console — deliberately
  // unscoped, mirroring the same precedent as AuditService.getGlobalLogs().
  async findAllGlobal() {
    return this.ticketModel.find().sort({ createdAt: -1 }).exec();
  }

  async updateStatus(id: string, status: string) {
    // Both values come from the request (the status is zod-validated); coerce
    // them to strings so neither can carry a MongoDB operator object.
    const ticket = await this.ticketModel.findByIdAndUpdate(String(id), { status: String(status) }, { returnDocument: 'after' }).exec();
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }
    return ticket;
  }
}
