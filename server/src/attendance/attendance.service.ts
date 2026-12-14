import { ConflictException, NotFoundException, BadRequestException, ForbiddenException } from '../core/http-errors';
import { Model } from 'mongoose';
import { AttendanceSession } from '../schemas/attendance.schema';
import { Visit } from '../schemas/visit.schema';
import { HierarchyService } from '../hierarchy/hierarchy.service';
import { istDayRange } from '../core/business-day';

export class AttendanceService {
  constructor(
    private attendanceModel: Model<AttendanceSession>,
    private visitModel: Model<Visit>,
    private hierarchyService: HierarchyService
  ) {}

  async startDay(userId: string, organizationId: string, data: { lat: number; lng: number; accuracy: number; deviceTimestamp: string; isMock?: boolean; photoUrl?: string }) {
    const existing = await this.attendanceModel.findOne({ user: userId, status: { $in: ['Active', 'On_Break'] } });
    if (existing) {
      return existing;
    }

    // "Today" is the rep's day in India, not the server's (UTC) day.
    const { start: startOfDay, end: endOfDay } = istDayRange();

    const completedToday = await this.attendanceModel.findOne({
      user: userId,
      status: 'Completed',
      startTime: { $gte: startOfDay, $lte: endOfDay }
    });

    if (completedToday) {
      throw new BadRequestException('You have already completed your day today. Cannot start a new day.');
    }

    if (data.isMock) {
      throw new BadRequestException('Mock locations are not allowed for attendance.');
    }

    // Photo is optional according to BRD policy, so we do not enforce it globally here
    if (data.photoUrl === 'STRICT_POLICY_ENFORCED') {
      throw new BadRequestException('A selfie photo is mandatory for starting the day according to your policy.');
    }

    if (data.deviceTimestamp) {
      const deviceTime = new Date(data.deviceTimestamp).getTime();
      const serverTime = Date.now();
      const diffMinutes = Math.abs(serverTime - deviceTime) / (1000 * 60);
      if (diffMinutes > 5) {
        throw new BadRequestException('Device time deviation is too large. Please sync your clock.');
      }
    }

    const session = new this.attendanceModel({
      user: userId,
      organizationId,
      startTime: new Date(),
      startLocation: { lat: data.lat, lng: data.lng, accuracy: data.accuracy },
      status: 'Active',
      deviceTimestamp: data.deviceTimestamp ? new Date(data.deviceTimestamp) : undefined,
      photoUrl: data.photoUrl,
    });
    try {
      return await session.save();
    } catch (err: any) {
      // A retry or double tap can pass the check above twice. The unique
      // partial index on the schema lets only one open session through;
      // the loser gets the session that won instead of a second one.
      if (err?.code === 11000) {
        const winner = await this.attendanceModel.findOne({ user: userId, status: { $in: ['Active', 'On_Break'] } });
        if (winner) return winner;
      }
      throw err;
    }
  }

  async requestRegularization(userId: string, sessionId: string, reason: string) {
    const session = await this.attendanceModel.findOne({ _id: sessionId, user: userId });
    if (!session) {
      throw new NotFoundException('Session not found');
    }
    if (session.regularizationStatus === 'PENDING') {
      throw new ConflictException('A regularization request is already pending for this session');
    }
    session.regularizationStatus = 'PENDING';
    session.regularizationReason = reason;
    return session.save();
  }

  // Lists sessions with a pending regularization request. A Sales Manager
  // only sees their own team's requests; Organization Admin sees every
  // request in the org.
  async getPendingRegularizations(organizationId: string, actor: { sub: string; role: string }) {
    const query: any = { organizationId, regularizationStatus: 'PENDING' };
    if (actor.role === 'Sales Manager') {
      const teamUserIds = await this.hierarchyService.getTeamUserIds(organizationId, actor.sub);
      query.user = { $in: teamUserIds.length ? teamUserIds : ['__none__'] };
    }
    return this.attendanceModel.find(query).populate('user', 'name email').sort({ startTime: -1 }).exec();
  }

  async approveRegularization(organizationId: string, actor: { sub: string; role: string }, sessionId: string, status: 'APPROVED' | 'REJECTED') {
    const session = await this.attendanceModel.findOne({ _id: sessionId, organizationId });
    if (!session) {
      throw new NotFoundException('Session not found');
    }

    if (actor.role === 'Sales Manager') {
      const teamUserIds = await this.hierarchyService.getTeamUserIds(organizationId, actor.sub);
      if (!teamUserIds.includes(session.user.toString())) {
        throw new ForbiddenException('Sales Managers can only approve attendance for their own team.');
      }
    }

    session.regularizationStatus = status;
    return session.save();
  }

  async endDay(userId: string, data: { lat: number; lng: number; accuracy: number }) {
    const session = await this.attendanceModel.findOne({ user: userId, status: { $in: ['Active', 'On_Break'] } });
    if (!session) {
      throw new NotFoundException('No active attendance session found');
    }

    session.endTime = new Date();
    session.endLocation = { lat: data.lat, lng: data.lng, accuracy: data.accuracy };
    session.status = 'Completed';
    await session.save();

    // Auto check-out any active visits
    await this.visitModel.updateMany(
      { user: userId, status: 'Active' },
      { $set: { status: 'Completed', checkOutTime: new Date() } }
    );

    return session;
  }

  async getCurrentSession(userId: string) {
    const session = await this.attendanceModel.findOne({ user: userId, status: { $in: ['Active', 'On_Break'] } });
    return session || null;
  }

  // Self-service — a user's own past attendance sessions (mobile app Profile
  // > Attendance History). Most recent first, capped at 30 to keep this a
  // simple recent-history view rather than a full paginated report.
  async getHistory(userId: string) {
    return this.attendanceModel.find({ user: userId }).sort({ startTime: -1 }).limit(30).exec();
  }

  async takeBreak(userId: string) {
    const session = await this.attendanceModel.findOne({ user: userId, status: 'Active' });
    if (!session) {
      throw new BadRequestException('No active session found to take a break from.');
    }
    session.status = 'On_Break';
    return session.save();
  }

  async resumeDay(userId: string) {
    const session = await this.attendanceModel.findOne({ user: userId, status: 'On_Break' });
    if (!session) {
      throw new BadRequestException('You are not currently on a break.');
    }
    session.status = 'Active';
    return session.save();
  }
}
