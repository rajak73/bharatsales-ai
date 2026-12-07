import type { Request, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { RBAC, Action, Resource } from '@bharatsales/permissions';
import { UnauthorizedException, ForbiddenException } from './http-errors';

// Checks that the login session an access token belongs to is still usable.
// createApp() stores it in app.locals.isSessionActive.
export type SessionCheck = (sessionId: string, userId: string) => Promise<boolean>;

// Replaces the Nest JwtAuthGuard: verifies the Bearer access token and puts
// its payload ({ sub, sid, email, orgId, role, ... }) on req.user.
export const authenticate: RequestHandler = (req, _res, next) => {
  const [type, token] = req.headers.authorization?.split(' ') ?? [];
  if (type !== 'Bearer' || !token) {
    return next(new UnauthorizedException('Authentication token is missing'));
  }
  let payload: any;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET as string, { algorithms: ['HS256'] });
  } catch {
    return next(new UnauthorizedException('Authentication token is invalid or expired'));
  }
  // Tokens issued before access tokens carried their session id have no sid
  // and stay valid until they expire (at most 15 minutes).
  if (!payload.sid) {
    (req as any).user = payload;
    return next();
  }
  // A revoked session (logout, password change, deactivation) ends its access
  // tokens at once instead of when they expire.
  const isSessionActive = req.app?.locals?.isSessionActive as SessionCheck | undefined;
  if (!isSessionActive) {
    return next(new UnauthorizedException('Authentication token is invalid or expired'));
  }
  isSessionActive(String(payload.sid), String(payload.sub)).then((active) => {
    if (!active) {
      return next(new UnauthorizedException('Your session has ended. Please log in again.'));
    }
    (req as any).user = payload;
    next();
  }, next);
};

/**
 * Whether the access token on an authenticated request can still be used.
 * authenticate() checks once, when the request starts; a long-lived response
 * (the live-map SSE stream) calls this again so it stops when the token
 * expires or its session is revoked.
 */
export async function isAccessStillValid(req: Request): Promise<boolean> {
  const user = (req as any).user;
  if (!user) return false;
  if (typeof user.exp === 'number' && Date.now() >= user.exp * 1000) return false;
  if (!user.sid) return true;
  const isSessionActive = req.app?.locals?.isSessionActive as SessionCheck | undefined;
  if (!isSessionActive) return false;
  return isSessionActive(String(user.sid), String(user.sub));
}

// Replaces PermissionsGuard + @RequirePermissions(resource, action).
export function requirePermission(resource: Resource, action: Action): RequestHandler {
  return (req, _res, next) => {
    const user = (req as any).user;
    if (!user || !user.role) {
      return next(new ForbiddenException('User role not found'));
    }
    if (!RBAC.can(user.role, action, resource)) {
      return next(
        new ForbiddenException(`User with role ${user.role} does not have ${action} permission on ${resource}`),
      );
    }
    next();
  };
}

// Replaces RolesGuard + @Roles(...).
export function requireRoles(...roles: string[]): RequestHandler {
  return (req, _res, next) => {
    const user = (req as any).user;
    if (!user || !roles.includes(user.role)) {
      return next(new ForbiddenException('Forbidden resource'));
    }
    next();
  };
}

// Platform (Super Admin) routes. The JWT's platformAdmin claim is only
// trusted because users can no longer set that field through any API body.
export const requirePlatformAdmin: RequestHandler = (req, _res, next) => {
  const user = (req as any).user;
  if (!user || (user.platformAdmin !== true && user.role !== 'Super Admin')) {
    return next(new ForbiddenException('Only platform administrators can access this endpoint'));
  }
  next();
};
