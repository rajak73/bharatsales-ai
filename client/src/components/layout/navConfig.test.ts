import { describe, expect, it } from 'vitest';
import { ROLES } from '../../lib/auth';
import { ROUTE_ROLES } from './navConfig';

describe('navConfig', () => {
  // The API already lets an Organization Admin read both (LiveMap:Read,
  // Collections:*); the route guard reads this table, so it must agree.
  it.each(['/dashboard/live-map', '/dashboard/collections'])('lets the business owner open %s', (path) => {
    expect(ROUTE_ROLES[path]).toContain(ROLES.ORG_ADMIN);
  });
});
