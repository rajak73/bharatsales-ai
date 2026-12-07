import { describe, expect, it } from 'vitest';
import { localISODate } from './localDate';

describe('localISODate', () => {
  it('uses the local calendar day, not the UTC one', () => {
    // 00:15 local time on the 1st. In India toISOString() still says the 31st.
    const justAfterMidnight = new Date(2026, 0, 1, 0, 15);
    expect(localISODate(justAfterMidnight)).toBe('2026-01-01');
  });

  it('pads month and day', () => {
    expect(localISODate(new Date(2026, 2, 5, 12))).toBe('2026-03-05');
  });
});
