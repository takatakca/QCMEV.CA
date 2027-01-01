/**
 * Staff authentication: JWT (one payload shape everywhere: sub = SEVUser id, operatorId, role) and role checks.
 * System users (FOODHUB-AUTO) have no password and can never log in.
 *
 *  - A session lasts as long as the password it was opened with: the token carries a fingerprint of the stored hash
 *    (`pwd`), compared on every request. Changing a password, or an admin giving a temporary one, ends every older
 *    session of that user at once; so does removing their access (isActive).
 *  - A temporary password (mustChangePassword) opens two routes only, GET /auth/me and PUT /auth/password, until the
 *    user has chosen their own. Every other staff route answers 403 password_change_required.
 *  - A closed business (Operator.closedAt, operators/closure.ts) lets its admins in to read, and nobody else. Writing
 *    answers 403 operator_closed, except on the routes marked @AllowedWhenClosed().
 */
import {
  BadRequestException,
  Body,
  CanActivate,
  ConflictException,
  Controller,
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
import { LOGIN_THROTTLE } from '../common/throttle';
import { AuditEventType, LogSeverity, SEVUser, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { ChangePasswordDto } from './dto/password.dto';

export interface JwtPayload {
  sub: string;
  operatorId: string;
  role: UserRole;
  /** passwordStamp() of the hash in force when the token was signed. */
  pwd: string;
}

export interface AuthUser {
  sub: string;
  operatorId: string;
  role: UserRole;
  /** Signed in with a temporary password (see JwtAuthGuard). */
  mustChangePassword?: boolean;
  /** The business closed its account (see JwtAuthGuard). */
  operatorClosed?: boolean;
}

/** bcrypt reads 72 bytes and ignores the rest without a word: a longer password is refused, never cut short. */
export const PASSWORD_MAX_BYTES = 72;

/**
 * Hash (cost 12, like every stored one) of a random value nobody kept. A sign-in with an unknown username, or with an
 * account that cannot sign in, is compared with it: the response time does not tell which usernames exist.
 */
const NO_ACCOUNT_HASH = '$2a$12$P1yTBba/HvLLCEne5uzVuudPpm/FsaSUS/bzc4NC3UQBdJzGGj.Ea';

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
    const user = await this.prisma.sEVUser.findUnique({ where: { id: payload.sub }, include: { operator: { select: { closedAt: true } } } });
    if (!user || !user.isActive || !user.passwordHash || user.operatorId !== payload.operatorId) throw new UnauthorizedException();
    if (payload.pwd !== passwordStamp(user.passwordHash)) throw new UnauthorizedException(); // opened with an older password
    const closed = !!user.operator.closedAt;
    if (closed && user.role !== UserRole.ADMIN) throw new UnauthorizedException();
    return { sub: user.id, operatorId: user.operatorId, role: user.role, ...(user.mustChangePassword ? { mustChangePassword: true } : {}), ...(closed ? { operatorClosed: true } : {}) };
  }
}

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

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService, private readonly audit: AuditLogService) {}

  async login(username: string, password: string) {
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) throw new UnauthorizedException('Invalid credentials');
    const user = await this.prisma.sEVUser.findUnique({ where: { username }, include: { operator: { select: { closedAt: true } } } });
    const passwordHash = user?.isActive ? user.passwordHash : null;
    const matches = await bcrypt.compare(password, passwordHash ?? NO_ACCOUNT_HASH); // always one comparison: see NO_ACCOUNT_HASH
    if (!user || !passwordHash || !matches) {
      if (user) await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, description: 'failed login' });
      throw new UnauthorizedException('Invalid credentials');
    }
    const closed = !!user.operator.closedAt;
    if (closed && user.role !== UserRole.ADMIN) {
      await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, description: 'login refused: the business account is closed' });
      throw new ForbiddenException({ statusCode: 403, error: 'operator_closed', message: 'This business account is closed' });
    }
    await this.prisma.sEVUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN, userId: user.id, description: 'login' });
    return this.session(user, passwordHash, closed);
  }

  /** Who is signed in, read again from the database (an admin may have changed the role since the sign-in). */
  async me(userId: string) {
    const user = await this.prisma.sEVUser.findUnique({ where: { id: userId }, include: { operator: { select: { closedAt: true } } } });
    if (!user) throw new UnauthorizedException();
    return AuthService.identity(user, !!user.operator.closedAt);
  }

  /**
   * One's own password. The current one is asked again: an open session left on a till is not enough. Every older session
   * of the user ends with it, and the caller gets the token of the new one.
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string, operatorClosed = false) {
    const user = await this.prisma.sEVUser.findUnique({ where: { id: userId } });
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
    return this.session({ ...user, mustChangePassword: false }, passwordHash, operatorClosed);
  }

  /** The signed-in person types their password again before a sensitive gesture (closing the business account). */
  async assertPassword(userId: string, password: string, purpose: string): Promise<void> {
    const user = await this.prisma.sEVUser.findUnique({ where: { id: userId } });
    if (!user?.passwordHash || !user.isActive) throw new UnauthorizedException();
    if (await bcrypt.compare(password, user.passwordHash)) return;
    await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, entityId: user.id, entityType: 'SEVUser', description: `${purpose} refused: wrong current password` });
    throw new ForbiddenException({ statusCode: 403, error: 'wrong_password', message: 'The current password is not correct' });
  }

  private session(user: SEVUser, passwordHash: string, operatorClosed: boolean) {
    const payload: JwtPayload = { sub: user.id, operatorId: user.operatorId, role: user.role, pwd: passwordStamp(passwordHash) };
    return { accessToken: this.jwt.sign(payload), user: AuthService.identity(user, operatorClosed) };
  }

  private static identity(user: SEVUser, operatorClosed: boolean) {
    return { id: user.id, username: user.username, firstName: user.firstName, lastName: user.lastName, role: user.role, operatorId: user.operatorId, mustChangePassword: user.mustChangePassword, ...(operatorClosed ? { operatorClosed: true } : {}) };
  }

  /** bcrypt, cost 12. 400 when the password is too short, or longer than bcrypt reads. */
  static async hash(password: string): Promise<string> {
    if (!password || password.length < 12) throw new BadRequestException({ statusCode: 400, error: 'password_too_short', message: 'password must be at least 12 characters' });
    if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) throw new BadRequestException({ statusCode: 400, error: 'password_too_long', message: `password must be at most ${PASSWORD_MAX_BYTES} bytes (${PASSWORD_MAX_BYTES} characters, fewer with accents)` });
    return bcrypt.hash(password, 12);
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  @Throttle(LOGIN_THROTTLE)
  login(@Body() body: { username?: string; password?: string }) {
    return this.auth.login(String(body?.username ?? ''), String(body?.password ?? ''));
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @AllowTemporaryPassword()
  me(@CurrentUser() u: AuthUser) {
    return this.auth.me(u.sub);
  }

  /** As limited as the sign-in itself: an open session must not become a way to guess the password. */
  @Put('password')
  @UseGuards(JwtAuthGuard)
  @AllowTemporaryPassword()
  @AllowedWhenClosed()
  @Throttle(LOGIN_THROTTLE)
  changePassword(@CurrentUser() u: AuthUser, @Body() body: ChangePasswordDto) {
    return this.auth.changePassword(u.sub, body.currentPassword, body.newPassword, !!u.operatorClosed);
  }
}
