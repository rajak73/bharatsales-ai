import { Types } from 'mongoose';
import { bootTestApp, TestApp } from './test/test-app';
import { normalizeDemoRefs } from './seed-demo-refs';

describe('normalizeDemoRefs (demo seed id repair)', () => {
  let app: TestApp;
  const day = (d: number) => new Date(Date.UTC(2026, 11, d, 3, 45));

  beforeAll(async () => {
    app = await bootTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  const models = () => app.container.models;
  const raw = (name: 'schedules' | 'attendancesessions' | 'visits') =>
    ({ schedules: models().BeatSchedule, attendancesessions: models().AttendanceSession, visits: models().Visit })[name].collection;

  it('converts ObjectId references to the string ids the API looks up', async () => {
    const orgId = `org-refs-${new Types.ObjectId()}`;
    const repId = new Types.ObjectId();
    const otherRepId = new Types.ObjectId();
    const beatId = new Types.ObjectId();
    const outletId = new Types.ObjectId();
    await raw('schedules').insertOne({ organizationId: orgId, user: repId, beat: beatId, date: day(14) });
    await raw('attendancesessions').insertOne({ organizationId: orgId, user: repId, startTime: day(14), status: 'Active' });
    await raw('visits').insertOne({ organizationId: orgId, user: repId, outlet: outletId, checkInTime: day(14), status: 'Completed' });
    // Someone else's data is left alone.
    await raw('visits').insertOne({ organizationId: orgId, user: otherRepId, outlet: new Types.ObjectId(), checkInTime: day(14), status: 'Completed' });

    // Before: the API's own lookup (by the JWT's string id) misses the session.
    expect(await app.container.attendanceService.getCurrentSession(String(repId))).toBeNull();

    await normalizeDemoRefs(models(), orgId, { repIds: [repId], beatId, outletIds: [outletId] });

    const schedule = await raw('schedules').findOne({ organizationId: orgId });
    expect(schedule).toMatchObject({ user: String(repId), beat: String(beatId) });
    expect(await raw('attendancesessions').findOne({ organizationId: orgId })).toMatchObject({ user: String(repId), status: 'Active' });
    expect(await raw('visits').findOne({ organizationId: orgId, user: String(repId) })).toMatchObject({ outlet: String(outletId) });
    const other = await raw('visits').findOne({ organizationId: orgId, user: otherRepId });
    expect(other?.user).toBeInstanceOf(Types.ObjectId);

    const current = await app.container.attendanceService.getCurrentSession(String(repId));
    expect(current?.status).toBe('Active');
  });

  it('keeps only the newest open session per rep, so the unique index holds', async () => {
    const orgId = `org-refs-${new Types.ObjectId()}`;
    const repId = new Types.ObjectId();
    // An older seeded session (ObjectId) and the one the app started (string).
    await raw('attendancesessions').insertOne({ organizationId: orgId, user: repId, startTime: day(12), status: 'Active' });
    await raw('attendancesessions').insertOne({ organizationId: orgId, user: String(repId), startTime: day(14), status: 'On_Break' });

    await normalizeDemoRefs(models(), orgId, { repIds: [repId], outletIds: [] });

    const sessions = await raw('attendancesessions').find({ organizationId: orgId }).sort({ startTime: 1 }).toArray();
    expect(sessions.map((s) => [s.user, s.status])).toEqual([
      [String(repId), 'Completed'],
      [String(repId), 'On_Break'],
    ]);
    expect(sessions[0].endTime).toBeInstanceOf(Date);
  });

  it('changes nothing when run again', async () => {
    const orgId = `org-refs-${new Types.ObjectId()}`;
    const repId = new Types.ObjectId();
    await raw('attendancesessions').insertOne({ organizationId: orgId, user: repId, startTime: day(14), status: 'Active' });

    await normalizeDemoRefs(models(), orgId, { repIds: [repId], outletIds: [] });
    const once = await raw('attendancesessions').find({ organizationId: orgId }).toArray();
    await normalizeDemoRefs(models(), orgId, { repIds: [repId], outletIds: [] });
    const twice = await raw('attendancesessions').find({ organizationId: orgId }).toArray();

    expect(twice).toEqual(once);
  });
});
