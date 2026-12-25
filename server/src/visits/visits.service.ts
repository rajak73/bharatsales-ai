import { NotFoundException, BadRequestException } from '../core/http-errors';
import { Model, Types } from 'mongoose';
import { Visit } from '../schemas/visit.schema';
import { Outlet } from '../schemas/outlet.schema';
import { Order } from '../schemas/order.schema';
import { calculateDistanceMeters } from '../common/geo.util';

/** A check-in fix rougher than this is not saved as an outlet's location. */
const GEOTAG_MAX_ACCURACY_METERS = 50;

export class VisitsService {
  constructor(
    private visitModel: Model<Visit>,
    private outletModel: Model<Outlet>,
    private orderModel: Model<Order>
  ) {}

  async checkIn(userId: string, organizationId: string, data: { outletId: string; lat: number; lng: number; accuracy: number; isMock?: boolean; deviceTimestamp?: string; photoUrl?: string; idempotencyKey?: string }) {
    // Retry of a previously-synced check-in (e.g. offline-first client resubmit)
    if (data.idempotencyKey) {
      const existingByKey = await this.visitModel.findOne({ organizationId, idempotencyKey: String(data.idempotencyKey) });
      if (existingByKey) {
        return existingByKey;
      }
    }

    // Check if user already has an active visit
    const existingVisit = await this.visitModel.findOne({ user: userId, organizationId, status: 'Active' });
    if (existingVisit) {
      if (existingVisit.outlet.toString() === data.outletId) {
        return existingVisit; // Idempotent
      }
      throw new BadRequestException('You already have an active visit at another outlet.');
    }
    if (!Types.ObjectId.isValid(data.outletId)) {
      throw new BadRequestException('Invalid outlet ID format');
    }

    const outlet = await this.outletModel.findOne({ _id: data.outletId, organizationId }).lean();
    if (!outlet) {
      throw new NotFoundException('Outlet not found');
    }

    // Enforce GPS Validation (BRD Phase 6)
    // Use the outlet's configured radius, falling back to 50 meters if undefined.
    const GEOFENCE_RADIUS = outlet.location?.geofenceRadiusMeters || 50; 

    if (data.isMock) {
      throw new BadRequestException('Mock locations are not allowed for check-in.');
    }

    if (!data.photoUrl) {
      throw new BadRequestException('A shopfront photo is mandatory for check-in.');
    }

    if (data.deviceTimestamp) {
      const deviceTime = new Date(data.deviceTimestamp).getTime();
      const serverTime = Date.now();
      const diffMinutes = Math.abs(serverTime - deviceTime) / (1000 * 60);
      if (diffMinutes > 5) {
        throw new BadRequestException('Device time deviation is too large. Please sync your clock.');
      }
    }

    const outletLat = outlet.location?.latitude ?? (outlet.location as any)?.coordinates?.lat;
    const outletLng = outlet.location?.longitude ?? (outlet.location as any)?.coordinates?.lng;

    // An outlet added without a map pin (no coordinates, or the old 0,0
    // placeholder) is not geotagged yet: its first accurate check-in saves the
    // rep's position as the outlet location instead of blocking every visit.
    const geotagged = Boolean(outletLat && outletLng);
    let distanceFromOutlet = 0;
    let geotaggedOutlet = false;
    if (geotagged) {
      distanceFromOutlet = calculateDistanceMeters(data.lat, data.lng, outletLat, outletLng);
      if (distanceFromOutlet > GEOFENCE_RADIUS) {
        throw new BadRequestException(`Check-in blocked. You are ${Math.round(distanceFromOutlet)}m away from the outlet. Must be within ${GEOFENCE_RADIUS}m.`);
      }
    } else if (data.accuracy != null && data.accuracy <= GEOTAG_MAX_ACCURACY_METERS) {
      // Only while the outlet is still untagged, so two reps checking in at
      // the same time cannot overwrite each other's pin.
      const { modifiedCount } = await this.outletModel.updateOne(
        { _id: outlet._id, organizationId, 'location.latitude': { $in: [0, null] }, 'location.longitude': { $in: [0, null] } },
        { $set: { 'location.latitude': data.lat, 'location.longitude': data.lng } },
      );
      geotaggedOutlet = modifiedCount === 1;
    }

    const visit = new this.visitModel({
      user: userId,
      outlet: data.outletId,
      organizationId,
      checkInTime: new Date(),
      checkInLocation: { lat: data.lat, lng: data.lng, accuracy: data.accuracy },
      distanceFromOutlet: Math.round(distanceFromOutlet),
      // False only when there was no location to check against and this fix
      // was too rough to become one: the visit is then unverified.
      isWithinGeofence: geotagged || geotaggedOutlet,
      geotaggedOutlet,
      photoUrl: data.photoUrl,
      idempotencyKey: data.idempotencyKey,
      status: 'Active'
    });

    return visit.save();
  }

  async checkOut(userId: string, organizationId: string, visitId: string) {
    const visit = await this.visitModel.findOne({ _id: visitId, user: userId, organizationId, status: 'Active' });
    if (!visit) {
      throw new NotFoundException('Active visit not found');
    }

    // Verify Business Logic: Visit cannot complete if Draft Order exists
    const draftOrder = await this.orderModel.findOne({
      createdByUserId: userId,
      outletId: String(visit.outlet),
      status: 'Draft',
      createdAt: { $gte: visit.checkInTime }
    });

    if (draftOrder) {
      throw new BadRequestException('Checkout blocked: You have a Draft order pending. Please submit or cancel it before checking out.');
    }

    const checkOutTime = new Date();
    visit.checkOutTime = checkOutTime;
    visit.status = 'Completed';
    
    // Calculate visit duration in minutes
    if (visit.checkInTime) {
      const diffMs = checkOutTime.getTime() - new Date(visit.checkInTime).getTime();
      visit.durationMinutes = Math.round(diffMs / 60000);
    }

    return visit.save();
  }

  async addActivity(userId: string, organizationId: string, visitId: string, activity: any) {
    const visit = await this.visitModel.findOne({ _id: visitId, user: userId, organizationId, status: 'Active' });
    if (!visit) {
      throw new NotFoundException('Active visit not found or already completed');
    }

    visit.activities = visit.activities || [];
    visit.activities.push({
      ...activity,
      timestamp: new Date()
    });

    return visit.save();
  }
}
