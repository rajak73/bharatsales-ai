import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeJwtPayload, hasRouteAccess, isPlatformAdmin, readCurrentUser, ROLES, type CurrentUser } from './auth';

// Builds an unsigned JWT whose payload segment is base64url without padding,
// the way the API's tokens are encoded.
function token(payload: Record<string, unknown>): string {
  const b64url = (o: unknown) =>
    Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64url({ alg: 'HS256' })}.${b64url(payload)}.signature`;
}

describe('decodeJwtPayload', () => {
  it('decodes base64url payloads with UTF-8 text', () => {
    // "?>" and "~~" encode to base64 with "/" and "+", which base64url turns into "_" and "-".
    const payload = { sub: 'u1', name: 'रवि कुमार', note: '?>~~' };
    expect(decodeJwtPayload(token(payload))).toEqual(payload);
  });

  it('throws on a token without a payload segment', () => {
    expect(() => decodeJwtPayload('not-a-jwt')).toThrow('Malformed token');
  });
});

describe('readCurrentUser', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('returns null when there is no token', () => {
    expect(readCurrentUser()).toBeNull();
  });

  it('takes auth claims from the token and the display name from the stored user', () => {
    localStorage.setItem(
      'bharatsales_token',
      token({ sub: 'u1', email: 'a@x.com', role: ROLES.SALES_MANAGER, orgId: 'org1', platformAdmin: false }),
    );
    // A stale stored role must not override the token's role.
    localStorage.setItem('user', JSON.stringify({ name: 'Asha', email: 'old@x.com', role: ROLES.ORG_ADMIN }));
    expect(readCurrentUser()).toEqual({
      id: 'u1',
      name: 'Asha',
      email: 'old@x.com',
      role: ROLES.SALES_MANAGER,
      orgId: 'org1',
      platformAdmin: false,
    });
  });

  it('falls back to the stored user, then to defaults', () => {
    localStorage.setItem('bharatsales_token', token({}));
    localStorage.setItem('user', JSON.stringify({ _id: 'u2', role: ROLES.DISTRIBUTOR }));
    expect(readCurrentUser()).toMatchObject({ id: 'u2', name: 'User', email: '', role: ROLES.DISTRIBUTOR });

    localStorage.removeItem('user');
    expect(readCurrentUser()).toMatchObject({ role: ROLES.SALES_REP, platformAdmin: false });
  });

  it('only treats platformAdmin === true as a platform admin', () => {
    localStorage.setItem('bharatsales_token', token({ role: ROLES.ORG_ADMIN, platformAdmin: 'true' }));
    expect(readCurrentUser()?.platformAdmin).toBe(false);
  });

  it('returns null for a token it cannot decode', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem('bharatsales_token', 'header.%%%.sig');
    expect(readCurrentUser()).toBeNull();
  });
});

describe('route access', () => {
  const user = (role: string, platformAdmin = false): CurrentUser => ({ name: 'U', email: '', role, platformAdmin });

  it('allows a role that is listed', () => {
    expect(hasRouteAccess(user(ROLES.SALES_MANAGER), [ROLES.ORG_ADMIN, ROLES.SALES_MANAGER])).toBe(true);
    expect(hasRouteAccess(user(ROLES.SALES_REP), [ROLES.ORG_ADMIN, ROLES.SALES_MANAGER])).toBe(false);
  });

  it('lets a platformAdmin into Super Admin routes only', () => {
    const operator = user(ROLES.ORG_ADMIN, true);
    expect(hasRouteAccess(operator, [ROLES.SUPER_ADMIN])).toBe(true);
    expect(hasRouteAccess(operator, [ROLES.SALES_MANAGER])).toBe(false);
  });

  it('isPlatformAdmin accepts the claim or the Super Admin role', () => {
    expect(isPlatformAdmin(user(ROLES.ORG_ADMIN, true))).toBe(true);
    expect(isPlatformAdmin(user(ROLES.SUPER_ADMIN))).toBe(true);
    expect(isPlatformAdmin(user(ROLES.ORG_ADMIN))).toBe(false);
  });
});
