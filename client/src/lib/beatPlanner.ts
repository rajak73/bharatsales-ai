/**
 * Beat planning arithmetic for the free public calculator at /tools/beat-planner.
 *
 * A beat is one rep's route for one working day. The plan answers three
 * questions: how many outlets fit in a day, how many beats cover the
 * territory, and how many reps keep every outlet on its visit frequency.
 */

export interface BeatPlanInput {
  /** Outlets (shops, chemists, dealers) in the territory. */
  outlets: number;
  /** How often each outlet should be visited per month. */
  visitsPerMonth: number;
  /** Average minutes spent inside an outlet (order, stock check, payment). */
  minutesPerVisit: number;
  /** Average travel minutes from one outlet to the next. */
  minutesBetweenOutlets: number;
  /** Field hours a rep works per day. */
  hoursPerDay: number;
  /** Working days per month. */
  workingDays: number;
}

export interface BeatPlan {
  /** Outlets one rep can cover in a day. */
  outletsPerDay: number;
  /** Beats (one-day routes) needed to cover every outlet once. */
  beats: number;
  /** Outlets on each beat when they are spread evenly. */
  outletsPerBeat: number;
  /** Outlet visits the whole team makes in a month. */
  visitsPerMonthTotal: number;
  /** Rep-days needed per month to keep every outlet on its frequency. */
  repDaysPerMonth: number;
  /** Reps needed, rounded up. */
  repsNeeded: number;
}

export const DEFAULT_BEAT_INPUT: BeatPlanInput = {
  outlets: 240,
  visitsPerMonth: 4,
  minutesPerVisit: 12,
  minutesBetweenOutlets: 6,
  hoursPerDay: 8,
  workingDays: 25,
};

const LIMITS: Record<keyof BeatPlanInput, [number, number]> = {
  outlets: [1, 100_000],
  visitsPerMonth: [1, 31],
  minutesPerVisit: [1, 480],
  minutesBetweenOutlets: [0, 480],
  hoursPerDay: [1, 16],
  workingDays: [1, 31],
};

/** Returns the field that is out of range, or null when every field is usable. */
export function invalidField(input: BeatPlanInput): keyof BeatPlanInput | null {
  for (const key of Object.keys(LIMITS) as (keyof BeatPlanInput)[]) {
    const value = input[key];
    const [min, max] = LIMITS[key];
    if (!Number.isFinite(value) || value < min || value > max) return key;
  }
  return null;
}

/**
 * Works out the plan, or returns null when an input is out of range or a
 * single visit plus travel takes longer than the working day.
 */
export function planBeats(input: BeatPlanInput): BeatPlan | null {
  if (invalidField(input)) return null;
  const outlets = Math.ceil(input.outlets);
  const visitsPerMonth = Math.ceil(input.visitsPerMonth);
  const minutesPerStop = input.minutesPerVisit + input.minutesBetweenOutlets;
  const outletsPerDay = Math.floor((input.hoursPerDay * 60) / minutesPerStop);
  if (outletsPerDay < 1) return null;

  const beats = Math.ceil(outlets / outletsPerDay);
  const repDaysPerMonth = beats * visitsPerMonth;
  return {
    outletsPerDay,
    beats,
    outletsPerBeat: Math.ceil(outlets / beats),
    visitsPerMonthTotal: outlets * visitsPerMonth,
    repDaysPerMonth,
    repsNeeded: Math.ceil(repDaysPerMonth / Math.floor(input.workingDays)),
  };
}
