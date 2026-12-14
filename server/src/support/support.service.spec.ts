import { SupportService } from './support.service';

describe('SupportService', () => {
  let service: SupportService;

  const mockTicketModel = {
    find: jest.fn(),
    findByIdAndUpdate: jest.fn(),
  };

  beforeEach(async () => {
    service = new SupportService(mockTicketModel as any);
    (service as any).ticketModel = function (data: any) {
      this.save = jest.fn().mockResolvedValue({ ...data, _id: 'ticket1' });
    };
    Object.assign((service as any).ticketModel, mockTicketModel);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('findAllForOrg', () => {
    it('should scope tickets to the given organization', async () => {
      mockTicketModel.find.mockReturnValue({ sort: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }) });
      await service.findAllForOrg('org1');
      expect(mockTicketModel.find).toHaveBeenCalledWith({ organizationId: 'org1' });
    });
  });

  describe('findVisibleTo', () => {
    const chain = () => ({ sort: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }) });

    it('shows an Organization Admin every ticket in their org', async () => {
      mockTicketModel.find.mockReturnValue(chain());
      await service.findVisibleTo('org1', { sub: 'admin1', role: 'Organization Admin' });
      expect(mockTicketModel.find).toHaveBeenCalledWith({ organizationId: 'org1' });
    });

    it.each(['Sales Representative', 'Distributor', 'Sales Manager'])(
      'shows a %s only the tickets they raised',
      async (role) => {
        mockTicketModel.find.mockReturnValue(chain());
        await service.findVisibleTo('org1', { sub: 'user7', role });
        expect(mockTicketModel.find).toHaveBeenCalledWith({ organizationId: 'org1', raisedByUserId: 'user7' });
      },
    );
  });

  describe('findAllGlobal', () => {
    it('should query without any organizationId filter', async () => {
      mockTicketModel.find.mockReturnValue({ sort: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }) });
      await service.findAllGlobal();
      expect(mockTicketModel.find).toHaveBeenCalledWith();
    });
  });

  describe('updateStatus', () => {
    it('should throw NotFoundException if ticket does not exist', async () => {
      mockTicketModel.findByIdAndUpdate.mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });
      await expect(service.updateStatus('missing', 'Resolved')).rejects.toThrow('Ticket not found');
    });
  });
});
