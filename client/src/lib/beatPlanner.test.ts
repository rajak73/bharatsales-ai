import { describe, expect, it } from 'vitest';
import { DEFAULT_BEAT_INPUT, invalidField, planBeats } from './beatPlanner';

describe('planBeats', () => {
  it('works out the default territory', () => {
    // 8 h = 480 min; 12 + 6 = 18 min a stop -> 26 outlets a day.
    // 240 / 26 -> 10 beats of 24 outlets; 10 beats x 4 visits = 40 rep-days; 40 / 25 -> 2 reps.
    expect(planBeats(DEFAULT_BEAT_INPUT)).toEqual({
      outletsPerDay: 26,
      beats: 10,
      outletsPerBeat: 24,
      visitsPerMonthTotal: 960,
      repDaysPerMonth: 40,
      repsNeeded: 2,
    });
  });

  it('needs one rep for a small weekly territory', () => {
    const plan = planBeats({ ...DEFAULT_BEAT_INPUT, outlets: 50, visitsPerMonth: 1 });
    expect(plan?.beats).toBe(2);
    expect(plan?.repsNeeded).toBe(1);
  });

  it('allows zero travel time', () => {
    const plan = planBeats({ ...DEFAULT_BEAT_INPUT, minutesBetweenOutlets: 0, minutesPerVisit: 20 });
    expect(plan?.outletsPerDay).toBe(24);
  });

  it('returns null when one stop is longer than the day', () => {
    expect(planBeats({ ...DEFAULT_BEAT_INPUT, hoursPerDay: 1, minutesPerVisit: 50, minutesBetweenOutlets: 20 })).toBeNull();
  });

  it('returns null for empty or out-of-range fields', () => {
    expect(planBeats({ ...DEFAULT_BEAT_INPUT, outlets: Number.NaN })).toBeNull();
    expect(planBeats({ ...DEFAULT_BEAT_INPUT, workingDays: 0 })).toBeNull();
    expect(planBeats({ ...DEFAULT_BEAT_INPUT, hoursPerDay: 30 })).toBeNull();
  });
});

describe('invalidField', () => {
  it('names the first bad field', () => {
    expect(invalidField(DEFAULT_BEAT_INPUT)).toBeNull();
    expect(invalidField({ ...DEFAULT_BEAT_INPUT, visitsPerMonth: 0 })).toBe('visitsPerMonth');
    expect(invalidField({ ...DEFAULT_BEAT_INPUT, minutesBetweenOutlets: -1 })).toBe('minutesBetweenOutlets');
  });
});
