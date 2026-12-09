import { BadRequestException } from '../core/http-errors';
import { Model } from 'mongoose';
import { OnboardingStateDocument } from '../schemas/onboarding-state.schema';
import { TenantDocument } from '../schemas/tenant.schema';

// Step fields a client may save; organizationId / isComplete / _id are never
// taken from the request body (completion goes through completeOnboarding).
const ONBOARDING_STEP_FIELDS = ['currentStep', 'company', 'policies', 'hierarchy', 'users', 'products', 'channels'] as const;

// Values in these sections are the tenant's own settings: the Settings page
// shows them from the tenant and order approval (BR-026) reads them there. A
// saved step writes them to the tenant as well, so they take effect.
const TENANT_FIELDS_BY_SECTION = {
  company: ['name', 'gstNumber', 'industry', 'timezone', 'fiscalYearStart'],
  policies: ['geofenceRadius', 'gpsAccuracy', 'workingDays', 'shiftStart', 'shiftEnd', 'orderApprovalThreshold', 'discountAuthority'],
} as const;

function tenantSettingsFrom(stepData: Record<string, any>): Record<string, unknown> {
  const update: Record<string, unknown> = {};
  for (const [section, fields] of Object.entries(TENANT_FIELDS_BY_SECTION)) {
    const values = stepData[section];
    if (!values || typeof values !== 'object') continue;
    for (const field of fields) {
      if (values[field] === undefined) continue;
      // A blank legal name keeps the name the organization signed up with.
      if (field === 'name' && !String(values[field] ?? '').trim()) continue;
      update[field] = field === 'name' ? String(values[field]).trim() : values[field];
    }
  }
  return update;
}

export class OnboardingService {
  constructor(
    private onboardingModel: Model<OnboardingStateDocument>,
    private tenantModel: Model<TenantDocument>
  ) {}

  async getState(organizationId: string) {
    let state = await this.onboardingModel.findOne({ organizationId }).exec();
    if (!state) {
      state = new this.onboardingModel({ organizationId });
      await state.save();
    }
    return state;
  }

  async saveStep(organizationId: string, stepData: any) {
    const state = await this.getState(organizationId);
    
    if (state.isComplete) {
      throw new BadRequestException('Onboarding is already complete.');
    }

    // Merge the incoming step data (whitelisted fields only)
    const safeStepData: Record<string, any> = {};
    if (stepData && typeof stepData === 'object') {
      for (const key of ONBOARDING_STEP_FIELDS) {
        if (stepData[key] !== undefined) safeStepData[key] = stepData[key];
      }
    }
    Object.assign(state, safeStepData);
    const saved = await state.save();

    const tenantSettings = tenantSettingsFrom(safeStepData);
    if (Object.keys(tenantSettings).length > 0) {
      await this.tenantModel.updateOne({ _id: organizationId }, { $set: tenantSettings }).exec();
    }
    return saved;
  }

  async completeOnboarding(organizationId: string) {
    const state = await this.getState(organizationId);

    // Idempotent: a second call must not touch the tenant again (it used to
    // re-activate a tenant a platform admin had since suspended).
    if (state.isComplete) {
      return { success: true, message: 'Onboarding complete.' };
    }

    // We could validate all steps here before allowing completion
    state.isComplete = true;
    await state.save();

    // Finishing onboarding only moves a Trial tenant to Active. A platform
    // decision (Pending Approval, Suspended, Archived, Past Due, Expired) is
    // never overridden by the tenant's own admin.
    await this.tenantModel.updateOne(
      { _id: organizationId, status: 'Trial' },
      { $set: { status: 'Active' } }
    ).exec();

    return { success: true, message: 'Onboarding complete.' };
  }
}
