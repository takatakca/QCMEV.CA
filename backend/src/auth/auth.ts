/**
 * Staff authentication: JWT (one payload shape everywhere: sub = SEVUser id, operatorId, role) and role checks.
 * System users (FOODHUB-AUTO) have no password and can never log in.
 *
 *  - A session lasts as long as the password it was opened with: the token carries a fingerprint of the stored hash
 *    (`pwd`), compared on every request. Changing a password, or an admin giving a temporary one, ends every older
 *    session of that user at once; so does removing their access (isActive).
 *  - A temporary password (mustChangePassword) opens two routes only, GET /auth/me and PUT /auth/password, until the
 *    user has chosen their own. Every other staff route answers 403 password_change_required.
 *  - Whoever turned on the two-step sign-in gives a code after the password (two-steps.ts).
 *  - On a browser that several people share, a PIN opens a session with fewer rights (stations.ts).
 *  - A closed business (Operator.closedAt, operators/closure.ts) lets its admins in to read, and nobody else. Writing
 *    answers 403 operator_closed, except on the routes marked @AllowedWhenClosed().
 */
import {
  BadRequestException,
  Body,
  CanActivate,
  ConflictException,
  Controller,
  Delete,
  ExecutionContext,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Logger,
  Post,
  Put,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard, PassportStrategy } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { LOGIN_THROTTLE, PASSWORD_THROTTLE } from '../common/throttle';
import { AuditEventType, LogSeverity, Prisma, SEVUser, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { isNewPassword, passwordRule } from './dto/new-password';
import { ChangePasswordDto } from './dto/password.dto';
import { ChoosePinDto } from './dto/station.dto';
import { hashPin, isObvious, NO_PIN } from './pin';

export interface JwtPayload {
  /** Absent from a session. A ticket for one thing only: the second step of a sign-in, a browser that is trusted… */
  for?: TicketKind;
  sub: string;
  operatorId: string;
  role: UserRole;
  /** passwordStamp() of the hash in force when the token was signed. */
  pwd: string;
  /** Opened with a PIN: on which station, and passwordStamp() of the PIN's hash (stations.ts). */
  st?: string;
  pin?: string;
}

export type TicketKind = 'code' | 'two-steps' | 'trusted';

export interface AuthUser {
  sub: string;
  operatorId: string;
  /** With a PIN, an admin has the rights of a manager. */
  role: UserRole;
  /** Signed in with a PIN, on this station. */
  station?: string;
  /** Signed in with a temporary password (see JwtAuthGuard). */
  mustChangePassword?: boolean;
  /** The business closed its account (see JwtAuthGuard). */
  operatorClosed?: boolean;
}

/** One-way fingerprint of a stored bcrypt hash (the hash already holds its own random salt). */
export function passwordStamp(passwordHash: string): string {
  return createHash('sha256').update(passwordHash).digest('base64url').slice(0, 16);
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(@Inject(APP_CONFIG) cfg: AppConfig, private readonly prisma: PrismaService) {
    super({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), ignoreExpiration: false, secretOrKey: cfg.jwtSecret });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    if (payload.for) throw new UnauthorizedException(); // a ticket is no session
    const user = await this.prisma.sEVUser.findUnique({ where: { id: payload.sub }, include: { operator: { select: { closedAt: true } } } });
    if (!user || !user.isActive || !user.passwordHash || user.operatorId !== payload.operatorId) throw new UnauthorizedException();
    if (payload.pwd !== passwordStamp(user.passwordHash)) throw new UnauthorizedException(); // opened with an older password
    const closed = !!user.operator.closedAt;
    if (closed && (user.role !== UserRole.ADMIN || payload.st)) throw new UnauthorizedException();
    if (payload.st) {
      // Ends with the PIN, and with the station.
      if (!user.pinHash || payload.pin !== passwordStamp(user.pinHash)) throw new UnauthorizedException();
      if (!(await this.prisma.station.count({ where: { id: payload.st, operatorId: user.operatorId, removedAt: null } }))) throw new UnauthorizedException();
    }
    return { sub: user.id, operatorId: user.operatorId, role: roleOf(user, !!payload.st), ...(payload.st ? { station: payload.st } : {}), ...(user.mustChangePassword ? { mustChangePassword: true } : {}), ...(closed ? { operatorClosed: true } : {}) };
  }
}

/** A PIN is seen over a shoulder: it never opens the team, the settings nor the closing of the business. */
const roleOf = (user: Pick<SEVUser, 'role'>, byPin: boolean): UserRole => (byPin && user.role === UserRole.ADMIN ? UserRole.MANAGER : user.role);

const TEMPORARY_PASSWORD_KEY = 'allowTemporaryPassword';
/** Route open to a user who still has a temporary password. */
export const AllowTemporaryPassword = () => SetMetadata(TEMPORARY_PASSWORD_KEY, true);

const ALLOWED_WHEN_CLOSED_KEY = 'allowedWhenClosed';
/** Writing route that stays open to the admins of a closed business. */
export const AllowedWhenClosed = () => SetMetadata(ALLOWED_WHEN_CLOSED_KEY, true);
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!(await super.canActivate(ctx))) return false;
    const { user, method } = ctx.switchToHttp().getRequest<{ user?: AuthUser; method: string }>();
    if (user?.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(TEMPORARY_PASSWORD_KEY, [ctx.getHandler(), ctx.getClass()])) {
      throw new ForbiddenException({ statusCode: 403, error: 'password_change_required', message: 'Temporary password: choose your own password first (PUT /api/auth/password)' });
    }
    if (user?.operatorClosed && !READ_METHODS.has(method) && !this.reflector.getAllAndOverride<boolean>(ALLOWED_WHEN_CLOSED_KEY, [ctx.getHandler(), ctx.getClass()])) {
      throw new ForbiddenException({ statusCode: 403, error: 'operator_closed', message: 'This business account is closed: it can only be read' });
    }
    return true;
  }
}

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user = ctx.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!user || !roles.includes(user.role)) throw new ForbiddenException('Your role cannot do this');
    return true;
  }
}

export const MANAGERS = [UserRole.ADMIN, UserRole.MANAGER];
export const STAFF = [UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER];

/** What a session says about the business of its user. */
export const BUSINESS = { operator: { select: { closedAt: true, _count: { select: { stations: { where: { removedAt: null } } } } } } } satisfies Prisma.SEVUserInclude;
export type Person = Prisma.SEVUserGetPayload<{ include: typeof BUSINESS }>;

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');
  /** Hash of nothing anyone knows, compared when there is no such account (see login). */
  private readonly nobody = bcrypt.hash(randomBytes(32).toString('hex'), 12);

  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService, private readonly audit: AuditLogService, @Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  /** `trusted`: what this browser was given to be asked for the password only. */
  async login(username: string, password: string, trusted?: string) {
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) throw new UnauthorizedException('Invalid credentials');
    const user = await this.prisma.sEVUser.findUnique({ where: { username }, include: BUSINESS });
    const stored = user?.isActive ? user.passwordHash : null;
    // Always one comparison: an unknown username must not answer faster than a known one, and so tell them apart.
    const ok = await bcrypt.compare(password, stored ?? (await this.nobody));
    if (!user || !stored || !ok) {
      if (user) await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, description: 'failed login' });
      throw new UnauthorizedException('Invalid credentials');
    }
    if (user.operator.closedAt && user.role !== UserRole.ADMIN) {
      await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, description: 'login refused: the business account is closed' });
    }
    this.assertOpen(user);
    if (user.twoStepSecretEnc && !this.isTrusted(trusted, user.id, stored, user.twoStepSecretEnc)) {
      return { twoSteps: true as const, ticket: this.jwt.sign({ sub: user.id, for: 'code' satisfies TicketKind, pwd: passwordStamp(stored) }, { expiresIn: '5m' }) };
    }
    return this.enter(user, stored);
  }

  assertOpen(user: Person): void {
    if (user.operator.closedAt && user.role !== UserRole.ADMIN) throw new ForbiddenException({ statusCode: 403, error: 'operator_closed', message: 'This business account is closed' });
  }

  /** Every step is passed: the session. */
  async enter(user: Person, passwordHash: string) {
    await this.prisma.sEVUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), pinFailures: 0 } });
    await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN, userId: user.id, description: 'login' });
    return this.session(user, passwordHash);
  }

  /** A ticket of ours, for this and nothing else, of this person, and not expired. */
  ticket<T extends object>(token: string, kind: TicketKind, userId?: string): (T & { sub: string }) | null {
    try {
      const read = this.jwt.verify<T & { sub: string; for?: string }>(token);
      return read.for === kind && (!userId || read.sub === userId) ? read : null;
    } catch {
      return null;
    }
  }

  /** « Do not ask again on this browser »: until the password or the two steps change, 30 days at most. */
  trust(userId: string, passwordHash: string, twoStepSecret: string): string {
    return this.jwt.sign({ sub: userId, for: 'trusted' satisfies TicketKind, pwd: passwordStamp(passwordHash), two: passwordStamp(twoStepSecret) }, { expiresIn: '30d' });
  }
  private isTrusted(token: string | undefined, userId: string, passwordHash: string, twoStepSecret: string): boolean {
    const read = token ? this.ticket<{ pwd: string; two: string }>(token, 'trusted', userId) : null;
    return !!read && read.pwd === passwordStamp(passwordHash) && read.two === passwordStamp(twoStepSecret);
  }

  /** Who is signed in, read again from the database (an admin may have changed the role since the sign-in). */
  async me(u: AuthUser) {
    const user = await this.prisma.sEVUser.findUnique({ where: { id: u.sub }, include: BUSINESS });
    if (!user) throw new UnauthorizedException();
    return AuthService.identity(user, !!u.station);
  }

  /** The password is asked again: an open session left on a tablet must not become a way in for later. */
  async choosePin(u: AuthUser, currentPassword: string, pin: string) {
    await this.assertPassword(u.sub, currentPassword, 'PIN change');
    if (isObvious(pin)) throw new BadRequestException({ statusCode: 400, error: 'pin_obvious', message: 'Choose another PIN: this one is among the first that anyone tries' });
    const pinHash = await hashPin(this.cfg.keyEncryptionKey, u.sub, pin);
    const user = await this.prisma.sEVUser.update({ where: { id: u.sub }, data: { pinHash, pinDigits: pin.length, pinFailures: 0 }, include: BUSINESS });
    await this.pinLog(u, 'pinChosen', 'PIN chosen by its user; sessions opened with an older one ended');
    return this.session(user, user.passwordHash!, u.station ? { id: u.station, pinHash } : undefined);
  }

  async removePin(u: AuthUser): Promise<void> {
    const { count } = await this.prisma.sEVUser.updateMany({ where: { id: u.sub, pinHash: { not: null } }, data: NO_PIN });
    if (count) await this.pinLog(u, 'pinRemoved', 'PIN removed by its user; sessions opened with it ended');
  }

  private pinLog(u: AuthUser, action: AuditAction, description: string) {
    return this.audit.log({ operatorId: u.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, userId: u.sub, entityId: u.sub, entityType: 'SEVUser', description, metadata: { action } });
  }

  /**
   * One's own password. The current one is asked again: an open session left on a till is not enough. Every older session
   * of the user ends with it, and the caller gets the token of the new one.
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.sEVUser.findUnique({ where: { id: userId }, include: BUSINESS });
    if (!user?.passwordHash || !user.isActive) throw new UnauthorizedException();
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, entityId: user.id, entityType: 'SEVUser', description: 'password change refused: wrong current password' });
      // 403, not 401: the session itself is still good.
      throw new ForbiddenException({ statusCode: 403, error: 'wrong_password', message: 'The current password is not correct' });
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) throw new BadRequestException({ statusCode: 400, error: 'same_password', message: 'The new password must be different from the current one' });
    const passwordHash = await AuthService.hash(newPassword);
    // Only over the password just checked: an admin may have given a temporary one in the meantime.
    const { count } = await this.prisma.sEVUser.updateMany({ where: { id: user.id, isActive: true, passwordHash: user.passwordHash }, data: { passwordHash, mustChangePassword: false } });
    if (!count) throw new ConflictException({ statusCode: 409, error: 'password_changed_meanwhile', message: 'The password was changed in the meantime: sign in again' });
    await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, userId: user.id, entityId: user.id, entityType: 'SEVUser', description: 'password changed by its user; older sessions ended', metadata: { action: 'passwordChanged' satisfies AuditAction } });
    return this.session({ ...user, mustChangePassword: false }, passwordHash);
  }

  /** The signed-in person types their password again before a sensitive gesture (closing the business account). */
  async assertPassword(userId: string, password: string, purpose: string): Promise<void> {
    const user = await this.prisma.sEVUser.findUnique({ where: { id: userId } });
    if (!user?.passwordHash || !user.isActive) throw new UnauthorizedException();
    if (await bcrypt.compare(password, user.passwordHash)) return;
    await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, entityId: user.id, entityType: 'SEVUser', description: `${purpose} refused: wrong current password` });
    throw new ForbiddenException({ statusCode: 403, error: 'wrong_password', message: 'The current password is not correct' });
  }

  /** `station`: opened there, with this PIN. */
  session(user: Person, passwordHash: string, station?: { id: string; pinHash: string }) {
    const payload: JwtPayload = { sub: user.id, operatorId: user.operatorId, role: roleOf(user, !!station), pwd: passwordStamp(passwordHash), ...(station ? { st: station.id, pin: passwordStamp(station.pinHash) } : {}) };
    return { accessToken: this.jwt.sign(payload), user: AuthService.identity(user, !!station) };
  }

  /** `stations`: the business has shared browsers, where a PIN is of use. */
  private static identity(user: Person, byPin: boolean) {
    return {
      id: user.id, username: user.username, firstName: user.firstName, lastName: user.lastName, role: roleOf(user, byPin), operatorId: user.operatorId, mustChangePassword: user.mustChangePassword,
      hasPin: !!user.pinHash, ...(user.twoStepSince ? { twoSteps: true } : {}), stations: user.operator._count.stations > 0, ...(byPin ? { byPin: true } : {}), ...(user.operator.closedAt ? { operatorClosed: true } : {}),
    };
  }

  static hash(password: string): Promise<string> {
    if (!isNewPassword(password)) throw new Error(`password: ${passwordRule}`);
    return bcrypt.hash(password, 12);
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  @Throttle(LOGIN_THROTTLE)
  login(@Body() body: { username?: string; password?: string; trusted?: string }) {
    return this.auth.login(String(body?.username ?? ''), String(body?.password ?? ''), body?.trusted ? String(body.trusted).slice(0, 2000) : undefined);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @AllowTemporaryPassword()
  me(@CurrentUser() u: AuthUser) {
    return this.auth.me(u);
  }

  /** As limited as the sign-in itself: an open session must not become a way to guess the password. */
  @Put('password')
  @UseGuards(JwtAuthGuard)
  @AllowTemporaryPassword()
  @AllowedWhenClosed()
  @Throttle(PASSWORD_THROTTLE)
  changePassword(@CurrentUser() u: AuthUser, @Body() body: ChangePasswordDto) {
    return this.auth.changePassword(u.sub, body.currentPassword, body.newPassword);
  }

  /** For the stations. Answers a new token: the sessions opened with the PIN before have ended, maybe this one too. */
  @Put('pin')
  @UseGuards(JwtAuthGuard)
  @Throttle(PASSWORD_THROTTLE)
  choosePin(@CurrentUser() u: AuthUser, @Body() body: ChoosePinDto) {
    return this.auth.choosePin(u, body.currentPassword, body.pin);
  }

  @Delete('pin')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  removePin(@CurrentUser() u: AuthUser) {
    return this.auth.removePin(u);
  }
}
