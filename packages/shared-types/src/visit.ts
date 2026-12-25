export interface Visit {
  _id: string;
  user: string;
  outlet: string;
  organizationId: string;
  checkInTime: string;
  checkOutTime?: string;
  checkInLocation: { lat: number; lng: number; accuracy: number };
  distanceFromOutlet?: number;
  isWithinGeofence?: boolean;
  /** This check-in saved the outlet's (previously unknown) location. */
  geotaggedOutlet?: boolean;
  status: 'Active' | 'Completed';
  idempotencyKey?: string;
}
