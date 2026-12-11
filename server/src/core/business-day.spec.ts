import { istDayRange, istDayRangeDaysAgo, istDateString } from './business-day';

describe('business-day (IST)', () => {
  it('maps a YYYY-MM-DD date to the IST calendar day in UTC', () => {
    const { start, end } = istDayRange('2026-12-11');
    expect(start.toISOString()).toBe('2026-12-10T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-12-11T18:29:59.999Z');
  });

  it('puts 00:30 IST in the new IST day, not the previous UTC day', () => {
    // 2026-12-11 00:30 IST = 2026-12-10 19:00 UTC.
    const { start } = istDayRange(new Date('2026-12-10T19:00:00Z'));
    expect(start.toISOString()).toBe('2026-12-10T18:30:00.000Z');
    expect(istDateString(new Date('2026-12-10T19:00:00Z'))).toBe('2026-12-11');
  });

  it('keeps 23:59 IST in the same IST day', () => {
    // 2026-12-11 23:59 IST = 2026-12-11 18:29 UTC.
    const { start } = istDayRange(new Date('2026-12-11T18:29:00Z'));
    expect(start.toISOString()).toBe('2026-12-10T18:30:00.000Z');
  });

  it('defaults to today in IST', () => {
    const { start, end } = istDayRange();
    const now = Date.now();
    expect(start.getTime()).toBeLessThanOrEqual(now);
    expect(end.getTime()).toBeGreaterThanOrEqual(now);
    expect(end.getTime() - start.getTime()).toBe(24 * 60 * 60 * 1000 - 1);
  });

  it('gives yesterday in IST', () => {
    const { start } = istDayRangeDaysAgo(1, new Date('2026-12-10T19:00:00Z'));
    expect(start.toISOString()).toBe('2026-12-09T18:30:00.000Z');
  });

  it('crosses month and year ends', () => {
    expect(istDayRange('2027-01-01').start.toISOString()).toBe('2026-12-31T18:30:00.000Z');
  });

  it('returns Invalid Dates for an unparseable input, as new Date() did', () => {
    expect(Number.isNaN(istDayRange('not-a-date').start.getTime())).toBe(true);
  });
});
