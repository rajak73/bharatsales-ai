import { Router } from 'express';
import { z } from 'zod';
import { Resource, Action } from '@bharatsales/permissions';
import { authenticate, requirePermission } from '../core/auth.middleware';
import { audit } from '../core/audit.middleware';
import { route, validateBody } from '../core/http';
import type { OnboardingService } from './onboarding.service';
import type { AuditService } from '../audit/audit.service';
import { tenantSettingsFields as tenant } from '../settings/settings.routes';

// The OnboardingState step fields. organizationId / isComplete can never be
// set from the body; other top-level keys are stripped.
const section = z.record(z.string(), z.any()).optional();
// OnboardingService copies these company and policy values to the tenant, so
// they are checked like PUT /settings. A blank legal name is allowed: it keeps
// the name given at signup. Other keys (e.g. tradeName) stay on the state.
const company = z.looseObject({
  name: z.string().optional(),
  gstNumber: tenant.gstNumber,
  industry: tenant.industry,
  timezone: tenant.timezone,
  fiscalYearStart: tenant.fiscalYearStart,
}).optional();
const policies = z.looseObject({
  geofenceRadius: tenant.geofenceRadius,
  gpsAccuracy: tenant.gpsAccuracy,
  workingDays: tenant.workingDays,
  shiftStart: tenant.shiftStart,
  shiftEnd: tenant.shiftEnd,
  orderApprovalThreshold: tenant.orderApprovalThreshold,
  discountAuthority: tenant.discountAuthority,
}).optional();
const saveStepSchema = z.object({
  currentStep: z.coerce.number().int().min(1).optional(),
  company,
  policies,
  hierarchy: section,
  users: section,
  products: section,
  channels: section,
});

export function createOnboardingRouter(deps: { onboardingService: OnboardingService; auditService: AuditService }): Router {
  const { onboardingService, auditService } = deps;
  const router = Router();
  router.use(authenticate);

  router.get('/', requirePermission(Resource.Settings, Action.Read),
    route((req) => onboardingService.getState(req.user.orgId)));

  router.put('/step/:stepNumber', requirePermission(Resource.Settings, Action.Update), audit(auditService, 'OnboardingState'),
    validateBody(saveStepSchema),
    route((req) => onboardingService.saveStep(req.user.orgId, req.body)));

  router.post('/complete', requirePermission(Resource.Settings, Action.Create), audit(auditService, 'OnboardingState'),
    route((req) => onboardingService.completeOnboarding(req.user.orgId)));

  return router;
}
