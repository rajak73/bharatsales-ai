import { ReportsService } from './reports.service';

describe('ReportsService.sendDueSchedules', () => {
  // 08:05 IST on Monday 28 and Tuesday 29 December 2026.
  const MONDAY_0805_IST = new Date('2026-12-28T02:35:00Z');
  const TUESDAY_0805_IST = new Date('2026-12-29T02:35:00Z');

  const outletModel = {
    find: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([{ _id: 'o1', name: 'Sharma Kirana', commercial: { outstandingBalance: 1200, creditLimit: 5000 } }]) }),
  };
  let scheduleModel: { find: jest.Mock; updateOne: jest.Mock };
  let email: { sendEmail: jest.Mock };
  let service: ReportsService;

  const schedule = (over: object = {}) => ({
    _id: 's1', organizationId: 'org-1', name: 'Outstanding Report', frequency: 'Daily', time: '08:00',
    recipients: 'owner@shop.in, accounts@shop.in', status: 'Active', ...over,
  });
  const withSchedules = (...list: object[]) => scheduleModel.find.mockReturnValue({ exec: jest.fn().mockResolvedValue(list) });

  beforeEach(() => {
    scheduleModel = { find: jest.fn(), updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }) };
    email = { sendEmail: jest.fn().mockResolvedValue(true) };
    service = new ReportsService({ db: {} } as any, outletModel as any, {} as any, scheduleModel as any, undefined, email);
  });

  it('emails a due schedule to every recipient with the CSV attached, once a day', async () => {
    withSchedules(schedule());

    await expect(service.sendDueSchedules(MONDAY_0805_IST)).resolves.toBe(1);

    expect(scheduleModel.find).toHaveBeenCalledWith({ status: 'Active', lastSent: { $ne: '2026-12-28' } });
    expect(scheduleModel.updateOne).toHaveBeenCalledWith({ _id: 's1', lastSent: { $ne: '2026-12-28' } }, { lastSent: '2026-12-28' });
    expect(email.sendEmail.mock.calls.map((c) => c[0])).toEqual(['owner@shop.in', 'accounts@shop.in']);
    const [attachment] = email.sendEmail.mock.calls[0][3];
    expect(attachment.name).toBe('Outstanding_Report_2026-12-28.csv');
    expect(Buffer.from(attachment.content, 'base64').toString()).toContain('Sharma Kirana,1200,5000');
  });

  it.each([
    ['before its time', schedule({ time: '09:30' }), MONDAY_0805_IST],
    ['weekly, on a Tuesday', schedule({ frequency: 'Weekly' }), TUESDAY_0805_IST],
    ['monthly, after the 1st', schedule({ frequency: 'Monthly' }), MONDAY_0805_IST],
  ])('skips a schedule %s', async (_label, due, at) => {
    withSchedules(due);

    await expect(service.sendDueSchedules(at)).resolves.toBe(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  it('sends a weekly schedule on Monday', async () => {
    withSchedules(schedule({ frequency: 'Weekly' }));
    await expect(service.sendDueSchedules(MONDAY_0805_IST)).resolves.toBe(1);
  });

  it('leaves a schedule another instance already claimed today', async () => {
    withSchedules(schedule());
    scheduleModel.updateOne.mockResolvedValue({ modifiedCount: 0 });

    await expect(service.sendDueSchedules(MONDAY_0805_IST)).resolves.toBe(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});
