import type { Types } from 'mongoose';
import type { Models } from './models';

const OPEN_STATUSES = ['Active', 'On_Break'];

/**
 * Converts the demo seed's old ObjectId references to the string ids the API
 * uses.
 *
 * Beat schedules, attendance sessions and visits keep `user`, `beat` and
 * `outlet` in Mixed fields, so nothing casts between ObjectId and string. The
 * API writes and looks up strings (the signed-in user's id, ids from the
 * request). Earlier runs of seed-demo-data wrote ObjectIds, so the apps never
 * found a seeded rep's beat, attendance session or visits.
 *
 * Earlier runs also added an open attendance session on every day they ran,
 * and a rep may hold only one (the one_open_session_per_user index, which is
 * not built while duplicates exist). All but the newest open session of each
 * rep are completed before the ids are converted.
 *
 * Safe to run again: once everything is a string it changes nothing.
 */
export async function normalizeDemoRefs(
  models: Pick<Models, 'AttendanceSession' | 'BeatSchedule' | 'Visit'>,
  organizationId: string,
  refs: { repIds: Types.ObjectId[]; beatId?: Types.ObjectId; outletIds: Types.ObjectId[] },
): Promise<void> {
  for (const repId of refs.repIds) {
    const open = await models.AttendanceSession
      .find({ organizationId, user: { $in: [repId, String(repId)] }, status: { $in: OPEN_STATUSES } })
      .sort({ startTime: -1 })
      .select('_id')
      .lean();
    if (open.length > 1) {
      await models.AttendanceSession.updateMany(
        { _id: { $in: open.slice(1).map((s) => s._id) } },
        { $set: { status: 'Completed', endTime: new Date() } },
      );
    }
    await models.AttendanceSession.updateMany({ organizationId, user: repId }, { $set: { user: String(repId) } });
    await models.BeatSchedule.updateMany({ organizationId, user: repId }, { $set: { user: String(repId) } });
    await models.Visit.updateMany({ organizationId, user: repId }, { $set: { user: String(repId) } });
  }
  if (refs.beatId) {
    await models.BeatSchedule.updateMany({ organizationId, beat: refs.beatId }, { $set: { beat: String(refs.beatId) } });
  }
  for (const outletId of refs.outletIds) {
    await models.Visit.updateMany({ organizationId, outlet: outletId }, { $set: { outlet: String(outletId) } });
  }
}
