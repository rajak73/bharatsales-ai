import { VisitsService } from './visits.service';
import { BadRequestException } from '../core/http-errors';

describe('VisitsService', () => {
  let service: VisitsService;

  const mockVisitModel = {
    findOne: jest.fn(),
  };

  const mockOutletModel = {
    findOne: jest.fn(),
    updateOne: jest.fn(),
  };

  class MockVisit {
    save: any;
    constructor(private data: any) {
      this.save = jest.fn().mockResolvedValue(this.data);
    }
  }

  beforeEach(async () => {
    service = new VisitsService(mockVisitModel as any, mockOutletModel as any, { findOne: jest.fn() } as any);
    // override constructor
    (service as any).visitModel = function(data: any) {
      this.save = jest.fn().mockResolvedValue(data);
    };
    Object.assign((service as any).visitModel, mockVisitModel);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('checkIn', () => {
    it('should throw BadRequestException if photoUrl is missing', async () => {
      mockVisitModel.findOne.mockResolvedValue(null);
      mockOutletModel.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          location: { latitude: 1, longitude: 1 }
        })
      });

      await expect(
        service.checkIn('user1', 'org1', { outletId: '507f1f77bcf86cd799439011', lat: 1, lng: 1, accuracy: 10, deviceTimestamp: new Date().toISOString() })
      ).rejects.toThrow('A shopfront photo is mandatory for check-in.');
    });

    it('should succeed if photoUrl is provided', async () => {
      mockVisitModel.findOne.mockResolvedValue(null);
      mockOutletModel.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          location: { latitude: 1, longitude: 1 }
        })
      });

      const result = await service.checkIn('user1', 'org1', { outletId: '507f1f77bcf86cd799439011', lat: 1, lng: 1, accuracy: 10, deviceTimestamp: new Date().toISOString(), photoUrl: 'http://photo' });
      expect(result.photoUrl).toBe('http://photo');
    });

    it('should scope the existing-active-visit lookup by organizationId', async () => {
      mockVisitModel.findOne.mockResolvedValue(null);
      mockOutletModel.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue({ location: { latitude: 1, longitude: 1 } }) });

      await service.checkIn('user1', 'org1', { outletId: '507f1f77bcf86cd799439011', lat: 1, lng: 1, accuracy: 10, photoUrl: 'http://photo' });

      expect(mockVisitModel.findOne).toHaveBeenCalledWith({ user: 'user1', organizationId: 'org1', status: 'Active' });
    });

    describe('geofence', () => {
      const outletAt = (location: object) =>
        mockOutletModel.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue({ _id: 'o1', location }) });
      const checkIn = (lat: number, lng: number, accuracy: number) =>
        service.checkIn('user1', 'org1', { outletId: '507f1f77bcf86cd799439011', lat, lng, accuracy, photoUrl: 'http://photo' });

      beforeEach(() => mockVisitModel.findOne.mockResolvedValue(null));

      it('blocks a check-in outside the radius of a geotagged outlet', async () => {
        outletAt({ latitude: 28.5245, longitude: 77.2066, geofenceRadiusMeters: 100 });
        await expect(checkIn(28.5345, 77.2066, 10)).rejects.toThrow('Check-in blocked. You are 1112m away');
        expect(mockOutletModel.updateOne).not.toHaveBeenCalled();
      });

      it('saves the first accurate check-in as the location of an outlet left at 0,0', async () => {
        outletAt({ latitude: 0, longitude: 0, geofenceRadiusMeters: 100 });
        mockOutletModel.updateOne.mockResolvedValue({ modifiedCount: 1 });

        const visit: any = await checkIn(28.5245, 77.2066, 12);

        expect(mockOutletModel.updateOne).toHaveBeenCalledWith(
          { _id: 'o1', organizationId: 'org1', 'location.latitude': { $in: [0, null] }, 'location.longitude': { $in: [0, null] } },
          { $set: { 'location.latitude': 28.5245, 'location.longitude': 77.2066 } },
        );
        expect(visit).toMatchObject({ geotaggedOutlet: true, isWithinGeofence: true });
      });

      it('does not pin an outlet from a rough fix, and marks the visit unverified', async () => {
        outletAt({ address: 'x' });

        const visit: any = await checkIn(28.5245, 77.2066, 400);

        expect(mockOutletModel.updateOne).not.toHaveBeenCalled();
        expect(visit).toMatchObject({ geotaggedOutlet: false, isWithinGeofence: false });
      });

      it('leaves a pin another rep saved a moment earlier alone', async () => {
        outletAt({});
        mockOutletModel.updateOne.mockResolvedValue({ modifiedCount: 0 });

        const visit: any = await checkIn(28.5245, 77.2066, 12);

        expect(visit).toMatchObject({ geotaggedOutlet: false, isWithinGeofence: false });
      });
    });
  });

  describe('checkOut', () => {
    it('should scope the active-visit lookup by organizationId, not just user', async () => {
      mockVisitModel.findOne.mockResolvedValue(null);

      await expect(service.checkOut('user1', 'org1', 'visit1')).rejects.toThrow('Active visit not found');

      expect(mockVisitModel.findOne).toHaveBeenCalledWith({ _id: 'visit1', user: 'user1', organizationId: 'org1', status: 'Active' });
    });
  });

  describe('addActivity', () => {
    it('should scope the active-visit lookup by organizationId, not just user', async () => {
      mockVisitModel.findOne.mockResolvedValue(null);

      await expect(service.addActivity('user1', 'org1', 'visit1', { type: 'note' })).rejects.toThrow('Active visit not found or already completed');

      expect(mockVisitModel.findOne).toHaveBeenCalledWith({ _id: 'visit1', user: 'user1', organizationId: 'org1', status: 'Active' });
    });
  });
});
