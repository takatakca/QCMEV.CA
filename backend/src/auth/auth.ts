/**
 * Staff authentication: JWT (one payload shape everywhere: sub = SEVUser id, operatorId, role, ver) and role checks.
 * System users (FOODHUB-AUTO) have no password and can never log in.
 *
 * A token is never trusted alone: each request reads the account again, so these take effect at once, whatever the
 * token's remaining life:
 *  - deactivated, closed or erased account: refused;
 *  - `ver` other than SEVUser.sessionVersion (new password, deactivation since the sign-in): refused;
 *  - closed business: only its admins get in, to read (JwtAuthGuard);
 *  - password chosen by an admin: nothing but choosing one's own (JwtAuthGuard).
 */
import {
  BadRequestException,
  Body,
  CanActivate,
  ConflictException,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Header,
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
import { AuditEventType, LogSeverity, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';

export interface JwtPayload {
  sub: string;
  operatorId: string;
  role: UserRole;
  /** SEVUser.sessionVersion at the sign-in. Absent from the tokens issued before this field existed: 0. */
  ver?: number;
}

export interface AuthUser {
  sub: string;
  operatorId: string;
  role: UserRole;
  /** The password was chosen by an admin: see JwtAuthGuard. */
  mustChangePassword?: boolean;
  /** The business closed its account: see JwtAuthGuard. */
  operatorClosed?: boolean;
}

/** bcrypt reads 72 bytes at most and ignores the rest without a word: a longer password is refused, never truncated. */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX_BYTES = 72;

/**
 * Hash (cost 12, like every stored one) of a random value nobody kept. A sign-in with an unknown or inactive username is
 * compared with it, so that the response time does not tell which usernames exist.
 */
const NO_ACCOUNT_HASH = '$2a$12$P1yTBba/HvLLCEne5uzVuudPpm/FsaSUS/bzc4NC3UQBdJzGGj.Ea';

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(@Inject(APP_CONFIG) cfg: AppConfig, private readonly prisma: PrismaService) {
    super({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), ignoreExpiration: false, secretOrKey: cfg.jwtSecret });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    const user = await this.prisma.sEVUser.findUnique({ where: { id: payload.sub }, include: { operator: { select: { closedAt: true } } } });
    if (!user || !user.isActive || !user.passwordHash || user.operatorId !== payload.operatorId) throw new UnauthorizedException();
    if ((payload.ver ?? 0) !== user.sessionVersion) throw new UnauthorizedException();
    const operatorClosed = !!user.operator.closedAt;
    if (operatorClosed && user.role !== UserRole.ADMIN) throw new UnauthorizedException();
    return { sub: user.id, operatorId: user.operatorId, role: user.role, mustChangePassword: user.mustChangePassword, operatorClosed };
  }
}

/** Why an account that is signed in may still be limited. */
export type Restriction = 'passwordChange' | 'closedOperator';
export const ALLOWED_WHILE_KEY = 'allowedWhile';
/** Keeps a route open to an account under these restrictions. */
export const AllowedWhile = (...restrictions: Restriction[]) => SetMetadata(ALLOWED_WHILE_KEY, restrictions);

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Signed in, and not limited:
 *  - mustChangePassword: every route answers 403 password_change_required, except those marked @AllowedWhile('passwordChange');
 *  - closed business: every writing route answers 403 operator_closed, except those marked @AllowedWhile('closedOperator').
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!(await super.canActivate(ctx))) return false;
    const req = ctx.switchToHttp().getRequest<{ method: string; user: AuthUser }>();
    const allowed = this.reflector.getAllAndOverride<Restriction[]>(ALLOWED_WHILE_KEY, [ctx.getHandler(), ctx.getClass()]) ?? [];
    if (req.user.mustChangePassword && !allowed.includes('passwordChange')) {
      throw new ForbiddenException({ statusCode: 403, error: 'password_change_required', message: 'Choose your own password first (PUT /api/auth/password)' });
    }
    if (req.user.operatorClosed && !READ_METHODS.has(req.method) && !allowed.includes('closedOperator')) {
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
    const hash = user?.isActive ? user.passwordHash : null;
    const matches = await bcrypt.compare(password, hash ?? NO_ACCOUNT_HASH); // always one comparison: see NO_ACCOUNT_HASH
    if (!user || !hash || !matches) {
      if (user) await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, description: 'failed login' });
      throw new UnauthorizedException('Invalid credentials');
    }
    const operatorClosed = !!user.operator.closedAt;
    if (operatorClosed && user.role !== UserRole.ADMIN) {
      await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, description: 'login refused: the business account is closed' });
      throw new ForbiddenException({ statusCode: 403, error: 'operator_closed', message: 'This business account is closed' });
    }
    await this.prisma.sEVUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN, userId: user.id, description: 'login' });
    return this.session(user, operatorClosed);
  }

  /** The signed-in person chooses a new password. Every session of the account ends; the answer carries a new one. */
  async changePassword(me: AuthUser, currentPassword: string, newPassword: string) {
    const user = await this.assertPassword(me, currentPassword, 'password change');
    if (currentPassword === newPassword) throw new BadRequestException('The new password must be different from the current one');
    const passwordHash = await AuthService.hash(newPassword);
    // The hash just checked is part of the condition: of two changes sent at the same moment, one wins and the other is told.
    const { count } = await this.prisma.sEVUser.updateMany({
      where: { id: user.id, isActive: true, passwordHash: user.passwordHash },
      data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false, sessionVersion: { increment: 1 } },
    });
    if (!count) throw new ConflictException('The password was changed at the same moment from another session: sign in again');
    await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, userId: user.id, entityId: user.id, entityType: 'StaffAccount', description: 'password changed by its owner: every other session ended', metadata: { action: 'passwordChanged' satisfies AuditAction } });
    const fresh = await this.prisma.sEVUser.findUniqueOrThrow({ where: { id: user.id } });
    return this.session(fresh, !!me.operatorClosed);
  }

  /** The signed-in person types their password again before a sensitive gesture. Wrong: 403 (401 would sign them out) and audited. */
  async assertPassword(me: AuthUser, password: string, purpose: string) {
    const user = await this.prisma.sEVUser.findFirst({ where: { id: me.sub, operatorId: me.operatorId, isActive: true } });
    if (!user?.passwordHash) throw new UnauthorizedException();
    if (typeof password !== 'string' || !(await bcrypt.compare(password, user.passwordHash))) {
      await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, description: `${purpose} refused: wrong current password` });
      throw new ForbiddenException({ statusCode: 403, error: 'wrong_password', message: 'The current password is wrong' });
    }
    return user;
  }

  private session(user: { id: string; username: string; role: UserRole; operatorId: string; sessionVersion: number; mustChangePassword: boolean }, operatorClosed: boolean) {
    const payload: JwtPayload = { sub: user.id, operatorId: user.operatorId, role: user.role, ver: user.sessionVersion };
    return {
      accessToken: this.jwt.sign(payload),
      user: { id: user.id, username: user.username, role: user.role, operatorId: user.operatorId, mustChangePassword: user.mustChangePassword, operatorClosed },
    };
  }

  /** bcrypt, cost 12. 400 when the password is too short or longer than bcrypt reads. */
  static async hash(password: string): Promise<string> {
    if (typeof password !== 'string' || password.length < PASSWORD_MIN) throw new BadRequestException(`password must be at least ${PASSWORD_MIN} characters`);
    if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) throw new BadRequestException(`password must be at most ${PASSWORD_MAX_BYTES} bytes (about ${PASSWORD_MAX_BYTES} characters, fewer with accents)`);
    return bcrypt.hash(password, 12);
  }
}

/** PUT /api/auth/password */
export class ChangePasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  currentPassword!: string;

  @IsString() @IsNotEmpty() @MaxLength(200)
  newPassword!: string;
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

  /** One's own password: { currentPassword, newPassword } → a new token; every other session of the account ends. */
  @Put('password')
  @UseGuards(JwtAuthGuard)
  @AllowedWhile('passwordChange', 'closedOperator')
  @Throttle(PASSWORD_THROTTLE)
  @Header('Cache-Control', 'no-store')
  password(@CurrentUser() u: AuthUser, @Body() body: ChangePasswordDto) {
    return this.auth.changePassword(u, body.currentPassword, body.newPassword);
  }
}
