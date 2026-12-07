import { UnauthorizedException, BadRequestException } from '../core/http-errors';
import { Model, isValidObjectId } from 'mongoose';
import jwt from 'jsonwebtoken';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UserDocument, TenantDocument, SessionDocument, TokenDocument } from '../schemas';
import { BrevoEmailProvider, renderEmailHtml } from '../common/email.provider';

export interface ISMSProvider {
  sendSMS(to: string, message: string): Promise<boolean>;
}

export interface ISSOProvider {
  getAuthUrl(): string;
  verifyToken(token: string): Promise<any>;
}

import { Logger } from '../core/logger';
import { emailLookup, normalizeEmail } from '../core/validation';

class TwilioSMSProvider implements ISMSProvider {
  private readonly logger = new Logger(TwilioSMSProvider.name);
  private accountSid = process.env.TWILIO_ACCOUNT_SID;
  private authToken = process.env.TWILIO_AUTH_TOKEN;

  // No SMS gateway is integrated yet: say so loudly instead of pretending
  // the message was sent, and never write the message (it carries the OTP)
  // or the full phone number to the logs. OTPs are also emailed, so the
  // login flow still works.
  async sendSMS(to: string, _message: string): Promise<boolean> {
    const masked = to ? `***${String(to).slice(-3)}` : 'unknown';
    if (this.accountSid && this.authToken) {
      this.logger.warn(`SMS to ${masked} NOT sent: Twilio credentials are set but the SMS integration is not implemented.`);
    } else {
      this.logger.warn(`SMS to ${masked} NOT sent: no SMS provider configured (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN).`);
    }
    return false;
  }
}

class MockGoogleSSOProvider implements ISSOProvider {
  private readonly logger = new Logger(MockGoogleSSOProvider.name);
  getAuthUrl(): string {
    return 'https://accounts.google.com/o/oauth2/v2/auth?client_id=mock-client-id&redirect_uri=mock-redirect&response_type=code&scope=email%20profile';
  }
  async verifyToken(token: string): Promise<any> {
    // In a real app, this verifies the OAuth token with Google.
    // Never log the token itself.
    this.logger.log(`Verifying Google SSO token (${token ? token.length : 0} chars)`);
    return { email: 'mockuser@gmail.com', name: 'Mock Google User' };
  }
}

class MockMicrosoftSSOProvider implements ISSOProvider {
  private readonly logger = new Logger(MockMicrosoftSSOProvider.name);
  getAuthUrl(): string {
    return 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=mock-client-id&response_type=code&redirect_uri=mock-redirect&scope=user.read';
  }
  async verifyToken(token: string): Promise<any> {
    // In a real app, this verifies the OAuth token with Microsoft.
    // Never log the token itself.
    this.logger.log(`Verifying Microsoft SSO token (${token ? token.length : 0} chars)`);
    return { email: 'mockuser@outlook.com', name: 'Mock Microsoft User' };
  }
}

/** Refresh tokens are stored only as a SHA-256 hash. */
export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Keep a bounded history of rotated tokens per session for reuse detection.
const MAX_ROTATED_TOKENS = 20;

// A refresh token that was rotated out less than this long ago is accepted
// once more (and rotated again) instead of being treated as stolen: on a
// weak mobile network the server can rotate the token while the response
// carrying the new one never reaches the phone, which then (correctly) retries
// with the token it still has.
export const REFRESH_REUSE_GRACE_MS = 2 * 60 * 1000;

// bcrypt hash of a random string, compared against when the email is unknown
// so that path costs the same as a wrong password.
let dummyPasswordHash: string | undefined;
function dummyHash(): string {
  if (!dummyPasswordHash) dummyPasswordHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);
  return dummyPasswordHash;
}

/** Which credential the client submitted; each is fully verified by login(). */
function loginMethod(password: unknown, otp: unknown): 'password' | 'otp' | null {
  if (typeof password === 'string' && password.length > 0) return 'password';
  if (typeof otp === 'string' && otp.length > 0) return 'otp';
  return null;
}

/** bcrypt check that is simply false when the account has no password set. */
async function passwordMatches(candidate: unknown, hash: string | undefined | null): Promise<boolean> {
  if (typeof candidate !== 'string' || !hash) return false;
  return bcrypt.compare(candidate, hash);
}

/**
 * Exact-match filter for a client-supplied secret (verification / reset /
 * invitation token, OTP). The routes already validate these as strings; this
 * keeps the query safe even if a caller forgets: a non-string can never become
 * a Mongo operator or an implicit $in, and simply matches nothing.
 */
function eqString(value: unknown): { $eq: string } {
  return { $eq: typeof value === 'string' ? value : '' };
}

export class AuthService {
  private smsProvider: ISMSProvider = new TwilioSMSProvider();
  public googleSSO: ISSOProvider = new MockGoogleSSOProvider();
  public microsoftSSO: ISSOProvider = new MockMicrosoftSSOProvider();

  constructor(
    private userModel: Model<UserDocument>,
    private tenantModel: Model<TenantDocument>,
    private sessionModel: Model<SessionDocument>,
    private tokenModel: Model<TokenDocument>,
    private auditService: AuditService,
    private notificationsService: NotificationsService,
    private emailProvider: BrevoEmailProvider
  ) {}

  async register(registerDto: any) {
    const { companyName, firstName, lastName, email, password } = registerDto;

    const existingUser = await this.userModel.findOne(emailLookup(email)).exec();
    if (existingUser) {
      throw new BadRequestException('User with this email already exists');
    }

    const newTenant = new this.tenantModel({
      name: companyName,
      status: 'Pending Approval',
      plan: 'Starter',
    });
    const savedTenant = await newTenant.save();

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = new this.userModel({
      organizationId: savedTenant._id.toString(),
      email: normalizeEmail(email),
      name: `${firstName} ${lastName}`.trim(),
      password: hashedPassword,
      role: 'Organization Admin',
      status: 'Active',
      emailVerified: false,
    });
    await newUser.save();

    const verifyToken = crypto.randomBytes(32).toString('hex');
    const verifyExpiresAt = new Date();
    verifyExpiresAt.setHours(verifyExpiresAt.getHours() + 24);
    await new this.tokenModel({
      userId: newUser._id.toString(),
      token: verifyToken,
      type: 'EMAIL_VERIFICATION',
      expiresAt: verifyExpiresAt,
      used: false,
    }).save();

    const verifyLink = `${process.env.FRONTEND_URL || 'http://localhost:6003'}/verify-email?token=${verifyToken}`;
    await this.emailProvider.sendEmail(
      email,
      'Verify your email for BharatSales AI',
      renderEmailHtml(
        'Verify your email',
        `Welcome to BharatSales AI! Please verify your email to activate your account. This link expires in 24 hours.`,
        { label: 'Verify Email', url: verifyLink }
      )
    );

    const platformAdmins = await this.userModel.find({ platformAdmin: true }).select('_id organizationId').exec();
    for (const admin of platformAdmins) {
      this.notificationsService.create((admin as any).organizationId, (admin as any)._id.toString(), {
        type: 'org_registered',
        title: 'New Organization Registered',
        message: `"${companyName}" has self-registered and is awaiting your approval.`
      }).catch(() => {});
    }

    return { success: true, message: 'Registration submitted. Please check your email to verify your address. Your organization is also awaiting platform administrator approval — you will be notified once approved.' };
  }

  async verifyEmail(token: string) {
    const validToken = await this.tokenModel.findOne({
      token: eqString(token),
      type: 'EMAIL_VERIFICATION',
      used: false,
      expiresAt: { $gt: new Date() }
    }).exec();

    if (!validToken) {
      throw new BadRequestException('Invalid or expired verification link');
    }

    const user = await this.userModel.findById(validToken.userId).exec();
    if (!user) {
      throw new BadRequestException('User not found');
    }

    user.emailVerified = true;
    await user.save();

    validToken.used = true;
    await validToken.save();

    return { success: true, message: 'Email verified successfully. You can now log in once your organization is approved.' };
  }

  async login(loginDto: { email: string; password?: string; otp?: string; deviceInfo?: string }, ipAddress?: string) {
    const { email, password, otp, deviceInfo } = loginDto;
    const user = await this.userModel.findOne(emailLookup(email)).exec();
    const method = loginMethod(password, otp);
    if (!method) {
      throw new BadRequestException('Password or OTP is required for login');
    }

    // An unknown email gets exactly the same answer as a wrong password (and
    // still pays for a bcrypt compare), so the login form can't be used to
    // find out which emails are registered.
    if (!user) {
      if (method === 'password') await passwordMatches(password, dummyHash());
      throw new UnauthorizedException(method === 'otp' ? 'Invalid or expired OTP' : 'Invalid credentials');
    }

    // Account Lockout Check
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException(`Account is locked due to too many failed attempts. Try again later.`);
    }

    // Which credential the client chose is up to the client (password or
    // OTP); either way the credential itself is verified below and every
    // failure counts toward the same lockout, so the choice bypasses nothing.
    // The credential is checked BEFORE the account-state gates below, so
    // those more specific messages (inactive, unverified, org pending) are
    // only ever shown to someone who already proved they own the account.
    let usedOtp: any;
    if (method === 'password') {
      const isMatch = await passwordMatches(password, user.password);
      if (!isMatch) {
        await this.recordFailedAttempt(user);
        throw new UnauthorizedException('Invalid credentials');
      }
    } else {
      usedOtp = await this.tokenModel.findOne({
        userId: user._id.toString(),
        token: eqString(otp),
        type: 'OTP',
        used: false,
        expiresAt: { $gt: new Date() }
      }).exec();

      if (!usedOtp) {
        // A wrong OTP counts toward the same lockout as a wrong password,
        // otherwise the 6-digit code could be brute-forced.
        await this.recordFailedAttempt(user);
        throw new UnauthorizedException('Invalid or expired OTP');
      }
    }

    if (user.status !== 'Active') {
      throw new UnauthorizedException('User account is not active or not found');
    }

    if (user.emailVerified === false) {
      throw new UnauthorizedException('Please verify your email before logging in. Check your inbox for the verification link.');
    }

    if (!user.platformAdmin) {
      const tenant = await this.tenantModel.findById(user.organizationId).exec();
      if (!tenant || tenant.status === 'Suspended' || tenant.status === 'Archived') {
        throw new UnauthorizedException('Organization account is suspended or archived.');
      }
      if (tenant.status === 'Pending Approval') {
        throw new UnauthorizedException('Your organization is awaiting platform administrator approval.');
      }
    }

    if (usedOtp) {
      usedOtp.used = true;
      await usedOtp.save();
    }

    const refreshToken = crypto.randomBytes(40).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const session = new this.sessionModel({
      userId: user._id,
      organizationId: user.organizationId,
      refreshToken: hashRefreshToken(refreshToken),
      deviceInfo,
      ipAddress,
      expiresAt,
      revoked: false
    });
    await session.save();

    // Reset failed login attempts on success
    if (user.failedLoginAttempts! > 0 || user.lockedUntil) {
      user.failedLoginAttempts = 0;
      user.lockedUntil = undefined;
      await user.save();
    }

    // Log the successful login audit event
    this.auditService.logAction({
      organizationId: user.organizationId,
      actorId: user._id.toString(),
      actorRole: user.role,
      action: 'LOGIN',
      entityName: 'Session',
      entityId: session._id.toString(),
      ipAddress,
      deviceInfo,
      reason: 'User authenticated successfully'
    }).catch(err => console.error('Audit Log Error:', err));

    return this.generateTokenResponse(user, refreshToken, session._id.toString());
  }

  private async recordFailedAttempt(user: UserDocument) {
    user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
    if (user.failedLoginAttempts >= 5) {
      const lockTime = new Date();
      lockTime.setMinutes(lockTime.getMinutes() + 15);
      user.lockedUntil = lockTime;
    }
    await user.save();
  }

  async requestOtp(email: string) {
    const user = await this.userModel.findOne(emailLookup(email)).exec();
    if (!user || user.status !== 'Active') {
      throw new BadRequestException('User account is not active or not found');
    }
    
    // Cryptographically secure 6-digit code.
    const otp = crypto.randomInt(100000, 1000000).toString();

    // Only the most recent OTP is ever valid: invalidate any earlier unused ones.
    await this.tokenModel.updateMany(
      { userId: user._id.toString(), type: 'OTP', used: false },
      { $set: { used: true } }
    ).exec();

    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 10);
    
    const token = new this.tokenModel({
      userId: user._id.toString(),
      token: otp,
      type: 'OTP',
      expiresAt,
      used: false
    });
    await token.save();
    
    // Use SMS Provider (or Email)
    await this.smsProvider.sendSMS(
      user.mobile || email, 
      `Your BharatSales OTP is ${otp}. It will expire in 10 minutes.`
    );
    await this.emailProvider.sendEmail(
      email,
      'BharatSales OTP Verification',
      renderEmailHtml('Your verification code', `Your login OTP is <strong style="font-size:20px;letter-spacing:2px;">${otp}</strong>. It will expire in 10 minutes.`)
    );
    
    return { success: true, message: 'OTP sent to registered email/mobile.' };
  }

  async verifyOtp(email: string, otp: string) {
    const user = await this.userModel.findOne(emailLookup(email)).exec();
    if (!user) {
      throw new UnauthorizedException('Invalid OTP');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException(`Account is locked due to too many failed attempts. Try again later.`);
    }

    const validToken = await this.tokenModel.findOne({
      userId: user._id.toString(),
      token: eqString(otp),
      type: 'OTP',
      used: false,
      expiresAt: { $gt: new Date() }
    }).exec();

    if (validToken) {
      validToken.used = true;
      await validToken.save();
      if (user.failedLoginAttempts! > 0 || user.lockedUntil) {
        user.failedLoginAttempts = 0;
        user.lockedUntil = undefined;
        await user.save();
      }
      return { success: true };
    }
    // Wrong OTPs count toward the same lockout as wrong passwords.
    await this.recordFailedAttempt(user);
    throw new UnauthorizedException('Invalid or expired OTP');
  }

  async forgotPassword(email: string) {
    const user = await this.userModel.findOne(emailLookup(email)).exec();
    if (!user || user.status !== 'Active') {
      // Don't leak user existence
      return { success: true, message: 'If the account exists, a reset link has been sent.' };
    }
    
    const resetToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 1);

    const token = new this.tokenModel({
      userId: user._id.toString(),
      token: resetToken,
      type: 'PASSWORD_RESET',
      expiresAt,
      used: false
    });
    await token.save();

    // Generate reset token and send email
    const resetLink = `${process.env.FRONTEND_URL || 'http://localhost:6003'}/reset-password?token=${resetToken}`;
    await this.emailProvider.sendEmail(
      email,
      'Reset your BharatSales password',
      renderEmailHtml(
        'Password reset requested',
        'We received a request to reset your BharatSales AI password. This link expires in 1 hour.',
        { label: 'Reset Password', url: resetLink }
      )
    );
    
    return { success: true, message: 'If the account exists, a reset link has been sent.' };
  }

  async resetPassword(token: string, newPassword: string) {
    const validToken = await this.tokenModel.findOne({
      token: eqString(token),
      type: 'PASSWORD_RESET',
      used: false,
      expiresAt: { $gt: new Date() }
    }).exec();

    if (!validToken) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const user = await this.userModel.findById(validToken.userId).exec();
    if (!user) {
      throw new BadRequestException('User not found');
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    validToken.used = true;
    await validToken.save();

    // A password reset must kick out every existing session (e.g. an
    // attacker who had the old password): revoke all of this user's
    // refresh tokens so they can't mint new access tokens.
    await this.sessionModel.updateMany(
      { userId: user._id.toString(), revoked: false },
      { $set: { revoked: true } }
    ).exec();

    this.auditService.logAction({
      organizationId: user.organizationId,
      actorId: user._id.toString(),
      actorRole: user.role,
      action: 'PASSWORD_RESET',
      entityName: 'User',
      entityId: user._id.toString(),
      reason: 'User completed password reset flow'
    }).catch(err => console.error('Audit Log Error:', err));

    return { success: true, message: 'Password reset successful.' };
  }

  async acceptInvitation(token: string, newPassword: string) {
    const validToken = await this.tokenModel.findOne({
      token: eqString(token),
      type: 'INVITATION',
      used: false,
      expiresAt: { $gt: new Date() }
    }).exec();

    if (!validToken) {
      throw new BadRequestException('Invalid or expired invitation token');
    }

    const user = await this.userModel.findById(validToken.userId).exec();
    if (!user) {
      throw new BadRequestException('User not found');
    }

    if (user.status !== 'Invited') {
      throw new BadRequestException('User is not in Invited state');
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.status = 'Active';
    // Only someone with access to the invited mailbox could have this
    // token, so accepting the invitation doubles as email verification.
    user.emailVerified = true;
    await user.save();

    validToken.used = true;
    await validToken.save();

    return { success: true, message: 'Invitation accepted successfully. You can now login.' };
  }

  async refresh(refreshToken: string) {
    const hashed = hashRefreshToken(refreshToken);
    // Legacy sessions (created before hashing) still hold the plaintext.
    let session = await this.sessionModel.findOne({
      refreshToken: { $in: [hashed, refreshToken] },
      revoked: false,
    }).exec();

    // Grace window: the token rotated out by the most recent normal refresh,
    // presented again shortly after, is the same client retrying because it
    // never received the response (see REFRESH_REUSE_GRACE_MS).
    let inGrace = false;
    if (!session) {
      session = await this.sessionModel.findOne({
        previousRefreshToken: hashed,
        revoked: false,
        rotatedAt: { $gt: new Date(Date.now() - REFRESH_REUSE_GRACE_MS) },
      }).exec();
      inGrace = !!session;
    }

    if (!session) {
      // Reuse detection: a token that was already rotated out is being
      // replayed — whoever holds the current token may be an attacker (or the
      // victim). Revoke the whole session so neither can continue.
      const reused = await this.sessionModel.findOneAndUpdate(
        { rotatedRefreshTokens: hashed, revoked: false },
        { $set: { revoked: true } },
      ).exec();
      if (reused) {
        this.auditService.logAction({
          organizationId: reused.organizationId,
          actorId: reused.userId?.toString(),
          actorRole: 'Unknown',
          action: 'REFRESH_TOKEN_REUSE',
          entityName: 'Session',
          entityId: reused._id.toString(),
          reason: 'Rotated refresh token was presented again; session revoked',
        }).catch(err => console.error('Audit Log Error:', err));
      }
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (session.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const user = await this.userModel.findById(session.userId).exec();
    if (!user || user.status !== 'Active') {
      throw new UnauthorizedException('User account is not active');
    }
    // Same gates as login.
    if (user.emailVerified === false) {
      throw new UnauthorizedException('Please verify your email before logging in.');
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException('Account is locked due to too many failed attempts. Try again later.');
    }

    if (!user.platformAdmin) {
      const tenant = await this.tenantModel.findById(user.organizationId).exec();
      if (!tenant || tenant.status === 'Suspended' || tenant.status === 'Archived' || tenant.status === 'Pending Approval') {
        throw new UnauthorizedException('Organization account is suspended, archived, or pending approval.');
      }
    }

    const newRefreshToken = crypto.randomBytes(40).toString('hex');
    // Retire whatever the session currently holds: normally the token just
    // presented, or — in the grace case — the one whose response was lost.
    const retiring = inGrace ? session.refreshToken : hashed;
    const rotated = [...(session.rotatedRefreshTokens || []), retiring].slice(-MAX_ROTATED_TOKENS);
    session.rotatedRefreshTokens = rotated;
    session.refreshToken = hashRefreshToken(newRefreshToken);
    if (!inGrace) {
      // The grace window is anchored to the last normal rotation and is not
      // extended by grace refreshes.
      session.previousRefreshToken = hashed;
      session.rotatedAt = new Date();
    }
    session.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await session.save();

    return this.generateTokenResponse(user, newRefreshToken, session._id.toString());
  }

  async logout(refreshToken: string) {
    const session = await this.sessionModel.findOneAndUpdate(
      { refreshToken: { $in: [hashRefreshToken(refreshToken), refreshToken] } },
      { $set: { revoked: true } }
    ).exec();

    if (session) {
      this.auditService.logAction({
        organizationId: session.organizationId,
        actorId: session.userId.toString(),
        actorRole: 'Unknown', // We don't have the user object here easily, but we can log the action
        action: 'LOGOUT',
        entityName: 'Session',
        entityId: session._id.toString(),
        reason: 'User initiated logout'
      }).catch(err => console.error('Audit Log Error:', err));
    }

    return { success: true };
  }

  // Whether the session an access token was issued for can still be used:
  // not revoked (logout, password change, admin action) and not expired.
  async isSessionActive(sessionId: string, userId: string): Promise<boolean> {
    if (!isValidObjectId(sessionId)) return false;
    const session = await this.sessionModel
      .exists({ _id: sessionId, userId, revoked: false, expiresAt: { $gt: new Date() } })
      .exec();
    return session !== null;
  }

  async getActiveSessions(userId: string) {
    return this.sessionModel.find({ userId, revoked: false, expiresAt: { $gt: new Date() } })
      .select('-refreshToken -rotatedRefreshTokens -previousRefreshToken')
      .exec();
  }

  async revokeSession(sessionId: string, userId: string) {
    const result = await this.sessionModel.updateOne(
      { _id: sessionId, userId },
      { $set: { revoked: true } }
    );
    if (result.modifiedCount === 0) {
      throw new BadRequestException('Session not found or already revoked');
    }
    return { success: true };
  }

  async registerPushToken(userId: string, pushToken: string) {
    if (!pushToken) {
      throw new BadRequestException('pushToken is required');
    }
    await this.userModel.updateOne({ _id: userId }, { $set: { pushToken } });
    return { success: true };
  }

  private async generateTokenResponse(user: UserDocument, refreshToken: string, sessionId: string) {
    const payload = {
      sub: user._id.toString(),
      // Lets authenticate() reject the token as soon as its session is revoked.
      sid: sessionId,
      email: user.email,
      orgId: user.organizationId,
      role: user.role,
      platformAdmin: user.platformAdmin === true,
      distributorId: user.distributorId,
      territoryIds: user.territoryIds || []
    };

    const access_token = jwt.sign(payload, process.env.JWT_SECRET as string, { expiresIn: '15m' });

    return {
      access_token,
      refresh_token: refreshToken,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        platformAdmin: user.platformAdmin === true,
        organizationId: user.organizationId
      }
    };
  }
}
