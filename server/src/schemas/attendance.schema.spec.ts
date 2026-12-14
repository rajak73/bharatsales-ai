import { AttendanceSessionSchema } from './attendance.schema';

describe('AttendanceSessionSchema indexes', () => {
  it('allows only one open (Active or On_Break) session per user', () => {
    const index = AttendanceSessionSchema.indexes().find(([, opts]) => (opts as any)?.name === 'one_open_session_per_user');
    expect(index).toBeDefined();
    const [fields, opts] = index as [Record<string, unknown>, any];
    expect(fields).toEqual({ user: 1 });
    expect(opts.unique).toBe(true);
    expect(opts.partialFilterExpression).toEqual({ status: { $in: ['Active', 'On_Break'] } });
  });
});
