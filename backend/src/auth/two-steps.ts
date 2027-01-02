/**
 * Two-step sign-in, for whoever turns it on in « Mon compte »: the password, then the code that an application on their telephone
 * shows (totp.ts). A stolen password opens nothing any more.
 *
 *  - The password gives a ticket of five minutes, which opens nothing by itself; the ticket and a code give the session.
 *  - A code is good once. After five wrong ones, one try every fifteen minutes: six digits are never guessed.
 *  - Ten recovery codes, each good once, for a telephone that is lost. A temporary password (operators/team.ts, and the command line
 *    for the only admin) takes the two steps away with the old password: nobody stays outside.
 *  - « Do not ask again on this browser »: 30 days, or until the password or the two steps change.
 *  - The secret is encrypted in the database, the recovery codes are fingerprints keyed by a secret that is not in it.
 *  - A shared browser (stations.ts) asks for two things already, itself and a PIN, and opens the rights of a manager at most.
 */
import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, Post, Put, UnauthorizedException, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import { AuditEventType, LogSeverity, Prisma } from '@prisma/client';
import { createHmac, randomInt } from 'crypto';
import * as QRCode from 'qrcode';
import { LOGIN_CODE_THROTTLE, PASSWORD_THROTTLE } from '../common/throttle';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { KEY_VAULT, KeyVault } from '../crypto/key-vault';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService, AuthUser, BUSINESS, CurrentUser, JwtAuthGuard, passwordStamp } from './auth';
import { LoginCodeDto, PasswordAgainDto, TurnOnTwoStepsDto } from './dto/two-steps.dto';
import { keyUri, newSecret, stepOf } from './totp';

/** Turned off, or a new password given by someone else: nothing of it is left. */
export const NO_TWO_STEPS = { twoStepSecretEnc: null, twoStepSince: null, twoStepLast: null, twoStepFailures: 0, twoStepFailedAt: null, recoveryCodes: [] } satisfies Prisma.SEVUserUpdateManyMutationInput;

const MAX_FAILURES = 5;
const WAIT_MS = 15 * 60_000;
const RECOVERY_CODES = 10;
/** No 0/O, 1/l/i: copied by hand. 10 characters of 31: 49 bits each. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const newRecoveryCode = () => Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
const shown = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;

const wrong = () => new UnauthorizedException({ statusCode: 401, error: 'code_wrong', message: 'Wrong code' });
const wrongRecovery = () => new UnauthorizedException({ statusCode: 401, error: 'recovery_wrong', message: 'Not one of the recovery codes, or already used' });
const blocked = () => new ForbiddenException({ statusCode: 403, error: 'code_blocked', message: 'Too many wrong codes: one try every 15 minutes, or a recovery code' });
const late = () => new UnauthorizedException({ statusCode: 401, error: 'code_expired', message: 'Too late: start again with the password' });

@Injectable()
export class TwoStepsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly auth: AuthService,
    private readonly audit: AuditLogService,
    @Inject(KEY_VAULT) private readonly vault: KeyVault,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async state(u: AuthUser) {
    const user = await this.prisma.sEVUser.findUniqueOrThrow({ where: { id: u.sub }, select: { twoStepSince: true, recoveryCodes: true } });
    return { since: user.twoStepSince, recoveryCodesLeft: user.recoveryCodes.length };
  }

  /** A secret to read with the application. Nothing changes yet: it travels in the ticket, encrypted, until a code proves that it was read. */
  async start(u: AuthUser, currentPassword: string) {
    await this.auth.assertPassword(u.sub, currentPassword, 'two-step sign-in');
    const { username } = await this.prisma.sEVUser.findUniqueOrThrow({ where: { id: u.sub }, select: { username: true } });
    const secret = newSecret();
    return {
      ticket: this.jwt.sign({ sub: u.sub, for: 'two-steps', key: this.vault.encrypt(secret, context(u.sub)) }, { expiresIn: '15m' }),
      secret: secret.match(/.{4}/g)!.join(' '),
      qr: await QRCode.toDataURL(keyUri(secret, username), { errorCorrectionLevel: 'M', margin: 1, width: 240 }),
    };
  }

  async turnOn(u: AuthUser, b: TurnOnTwoStepsDto) {
    const asked = this.auth.ticket<{ key: string }>(b.ticket, 'two-steps', u.sub);
    if (!asked) throw late();
    const step = stepOf(this.vault.decrypt(asked.key, context(u.sub)), b.code.replace(/\s/g, ''));
    if (step === null) throw new ForbiddenException({ statusCode: 403, error: 'code_wrong', message: 'Wrong code' }); // 403: the session itself is still good
    const { codes, recoveryCodes } = this.newCodes(u.sub);
    await this.prisma.sEVUser.update({ where: { id: u.sub }, data: { ...NO_TWO_STEPS, twoStepSecretEnc: asked.key, twoStepSince: new Date(), twoStepLast: step, recoveryCodes } });
    await this.log(u, 'twoStepsOn', 'two-step sign-in turned on by its user');
    return { recoveryCodes: codes };
  }

  async turnOff(u: AuthUser, currentPassword: string): Promise<void> {
    await this.auth.assertPassword(u.sub, currentPassword, 'two-step sign-in turned off');
    const { count } = await this.prisma.sEVUser.updateMany({ where: { id: u.sub, twoStepSecretEnc: { not: null } }, data: NO_TWO_STEPS });
    if (count) await this.log(u, 'twoStepsOff', 'two-step sign-in turned off by its user');
  }

  /** The codes that were written down before stop working. */
  async renewCodes(u: AuthUser, currentPassword: string) {
    await this.auth.assertPassword(u.sub, currentPassword, 'new recovery codes');
    const { codes, recoveryCodes } = this.newCodes(u.sub);
    const { count } = await this.prisma.sEVUser.updateMany({ where: { id: u.sub, twoStepSecretEnc: { not: null } }, data: { recoveryCodes } });
    if (count) await this.log(u, 'recoveryCodesRenewed', 'new recovery codes; the older ones no longer work');
    return { recoveryCodes: count ? codes : [] };
  }

  /** The second step: the ticket that the password gave, and a code. */
  async finish(b: LoginCodeDto) {
    const asked = this.auth.ticket<{ pwd: string }>(b.ticket, 'code');
    const user = asked && (await this.prisma.sEVUser.findUnique({ where: { id: asked.sub }, include: BUSINESS }));
    if (!asked || !user?.isActive || !user.passwordHash || !user.twoStepSecretEnc || asked.pwd !== passwordStamp(user.passwordHash)) throw late();
    this.auth.assertOpen(user);
    const typed = b.code.replace(/[\s-]/g, '').toLowerCase();
    const fromApplication = /^\d{6}$/.test(typed);
    if (!(fromApplication ? await this.isCode(user, typed) : await this.isRecoveryCode(user, typed))) {
      await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, description: 'right password, wrong code of the two-step sign-in' });
      if (!fromApplication) throw wrongRecovery();
      const { twoStepFailures } = await this.prisma.sEVUser.findUniqueOrThrow({ where: { id: user.id }, select: { twoStepFailures: true } });
      throw twoStepFailures >= MAX_FAILURES ? blocked() : wrong(); // the last one says at once that it was the last
    }
    return { ...(await this.auth.enter(user, user.passwordHash)), ...(b.remember ? { trusted: this.auth.trust(user.id, user.passwordHash, user.twoStepSecretEnc) } : {}) };
  }

  private async isCode(user: { id: string; twoStepSecretEnc: string | null }, typed: string): Promise<boolean> {
    // Counted before it is looked at: a hundred guesses sent together are a hundred guesses.
    const now = new Date();
    const since = new Date(now.getTime() - WAIT_MS);
    const { count } = await this.prisma.sEVUser.updateMany({
      where: { id: user.id, twoStepSecretEnc: user.twoStepSecretEnc, OR: [{ twoStepFailures: { lt: MAX_FAILURES } }, { twoStepFailedAt: { lt: since } }] },
      data: { twoStepFailures: { increment: 1 }, twoStepFailedAt: now },
    });
    if (!count) throw blocked();
    const step = stepOf(this.vault.decrypt(user.twoStepSecretEnc!, context(user.id)), typed, now.getTime());
    if (step === null) return false;
    // The same code again, seen over a shoulder or taken on the way: no.
    return (await this.prisma.sEVUser.updateMany({ where: { id: user.id, OR: [{ twoStepLast: null }, { twoStepLast: { lt: step } }] }, data: { twoStepLast: step, twoStepFailures: 0, twoStepFailedAt: null } })).count === 1;
  }

  private async isRecoveryCode(user: { id: string; operatorId: string; recoveryCodes: string[] }, typed: string): Promise<boolean> {
    const print = this.fingerprint(user.id, typed);
    const used = await this.prisma.$executeRaw`UPDATE "SEVUser" SET "recoveryCodes" = array_remove("recoveryCodes", ${print}), "twoStepFailures" = 0, "twoStepFailedAt" = NULL WHERE id = ${user.id} AND ${print} = ANY("recoveryCodes")`;
    if (used) await this.log({ sub: user.id, operatorId: user.operatorId }, 'recoveryCodeUsed', `signed in with a recovery code; ${user.recoveryCodes.length - 1} left`, LogSeverity.WARNING);
    return used === 1;
  }

  private newCodes(userId: string) {
    const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
    return { codes: codes.map(shown), recoveryCodes: codes.map((code) => this.fingerprint(userId, code)) };
  }
  private fingerprint(userId: string, code: string): string {
    return createHmac('sha256', this.cfg.keyEncryptionKey).update(`qcmev-recovery:${userId}:${code}`).digest('base64url');
  }
  private log(u: Pick<AuthUser, 'sub' | 'operatorId'>, action: AuditAction, description: string, severity: LogSeverity = LogSeverity.INFO) {
    return this.audit.log({ operatorId: u.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, severity, userId: u.sub, entityId: u.sub, entityType: 'SEVUser', description, metadata: { action } });
  }
}

const context = (userId: string) => `two-steps:${userId}`;

@Controller('auth')
export class TwoStepsController {
  constructor(private readonly twoSteps: TwoStepsService) {}

  @Post('login/code')
  @HttpCode(200)
  @Throttle(LOGIN_CODE_THROTTLE)
  finish(@Body() b: LoginCodeDto) {
    return this.twoSteps.finish(b);
  }

  @Get('two-steps')
  @UseGuards(JwtAuthGuard)
  state(@CurrentUser() u: AuthUser) {
    return this.twoSteps.state(u);
  }

  @Post('two-steps')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @Throttle(PASSWORD_THROTTLE)
  start(@CurrentUser() u: AuthUser, @Body() b: PasswordAgainDto) {
    return this.twoSteps.start(u, b.currentPassword);
  }

  @Put('two-steps')
  @UseGuards(JwtAuthGuard)
  @Throttle(PASSWORD_THROTTLE)
  turnOn(@CurrentUser() u: AuthUser, @Body() b: TurnOnTwoStepsDto) {
    return this.twoSteps.turnOn(u, b);
  }

  @Post('two-steps/off')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  @Throttle(PASSWORD_THROTTLE)
  turnOff(@CurrentUser() u: AuthUser, @Body() b: PasswordAgainDto) {
    return this.twoSteps.turnOff(u, b.currentPassword);
  }

  @Post('two-steps/codes')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @Throttle(PASSWORD_THROTTLE)
  renewCodes(@CurrentUser() u: AuthUser, @Body() b: PasswordAgainDto) {
    return this.twoSteps.renewCodes(u, b.currentPassword);
  }
}
