/**
 * « Qui sert ? » Several people share one tablet, and every sale leaves under the name of the one who makes it (nomUtil). Typing a
 * username and a password at each change, nobody does: on a browser that a manager has chosen, a station, one touches one's own
 * name and types a PIN.
 *  - A station is known by a secret that only its browser holds (header X-Qcmev-Station). Anywhere else, a PIN opens nothing.
 *  - Five wrong PINs, and that person needs their password. Each try is counted before it is compared: many at once gain nothing.
 *  - A session opened with a PIN ends with the PIN, with the password and with the station (JwtStrategy). An admin has the rights
 *    of a manager in it: the team, the settings and the closing of the business stay behind a password.
 *  - PROVEN (« Transmission des renseignements exigés »): ending one's session sends the sales that still wait. Changing person
 *    ends the session of the one before (signOut, on the site).
 */
import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, Inject, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuditEventType, LogSeverity, Prisma, Station } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { PIN_THROTTLE } from '../common/throttle';
import { civilTime } from '../common/time';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { AuditAction, AuditLogService } from '../logging/audit-log.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService, AuthUser, BUSINESS, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard } from './auth';
import { AddStationDto, ChangeStationDto, PinSignInDto } from './dto/station.dto';
import { isPin } from './pin';

export const STATION_HEADER = 'x-qcmev-station';
const MAX_STATIONS = 50;
export const MAX_PIN_FAILURES = 5;

const fingerprint = (secret: string) => createHash('sha256').update(secret).digest('hex');
/** Who may sign in with a PIN. */
const HAS_PIN = { isActive: true, mustChangePassword: false, pinHash: { not: null }, passwordHash: { not: null } } satisfies Prisma.SEVUserWhereInput;

@Injectable()
export class StationsService {
  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig, private readonly prisma: PrismaService, private readonly auth: AuthService, private readonly audit: AuditLogService) {}

  /** The secret is answered once, to the browser that becomes a station. */
  async add(user: AuthUser, b: AddStationDto) {
    if ((await this.prisma.station.count({ where: { operatorId: user.operatorId, removedAt: null } })) >= MAX_STATIONS) throw new ConflictException({ statusCode: 409, error: 'too_many_stations', message: `No more than ${MAX_STATIONS} stations` });
    const secret = randomBytes(32).toString('base64url');
    const station = await this.prisma.station.create({ data: { operatorId: user.operatorId, name: b.name.trim() || 'Tablette', lockMinutes: b.lockMinutes, secretHash: fingerprint(secret), addedById: user.sub } });
    await this.log(user, station, 'stationAdded');
    return { ...view(station), secret };
  }

  async list(operatorId: string) {
    return (await this.prisma.station.findMany({ where: { operatorId, removedAt: null }, orderBy: { createdAt: 'asc' } })).map(view);
  }

  async change(user: AuthUser, id: string, b: ChangeStationDto) {
    const station = await this.owned(user.operatorId, id);
    return view(await this.prisma.station.update({ where: { id: station.id }, data: { name: b.name?.trim() || undefined, lockMinutes: b.lockMinutes } }));
  }

  /** From any browser: a lost tablet is removed at once, and what was opened on it ends. */
  async remove(user: AuthUser, id: string): Promise<void> {
    const station = await this.owned(user.operatorId, id);
    await this.prisma.station.update({ where: { id: station.id }, data: { removedAt: new Date() } });
    await this.log(user, station, 'stationRemoved');
  }

  /** What a station shows to whoever stands in front of it: first names, and no more than it takes to tell two people apart. */
  async here(secret: string | undefined) {
    const station = await this.known(secret);
    const people = await this.prisma.sEVUser.findMany({ where: { operatorId: station.operatorId, ...HAS_PIN }, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }], select: { id: true, username: true, firstName: true, lastName: true, pinDigits: true, pinFailures: true } });
    const first = (p: (typeof people)[number]) => p.firstName.trim() || p.username;
    const same = (p: (typeof people)[number]) => people.filter((x) => first(x).toLowerCase() === first(p).toLowerCase()).length > 1;
    return {
      name: station.name,
      lockMinutes: station.lockMinutes,
      people: people.map((p) => ({ id: p.id, name: same(p) && p.lastName.trim() ? `${first(p)} ${p.lastName.trim()[0]}.` : first(p), digits: p.pinDigits, blocked: p.pinFailures >= MAX_PIN_FAILURES })),
    };
  }

  async signIn(secret: string | undefined, b: PinSignInDto) {
    const station = await this.known(secret);
    const user = await this.prisma.sEVUser.findFirst({ where: { id: b.userId, operatorId: station.operatorId, ...HAS_PIN }, include: BUSINESS });
    if (!user?.pinHash) throw new UnauthorizedException({ statusCode: 401, error: 'pin_wrong', message: 'Wrong PIN' });
    const counted = await this.prisma.sEVUser.updateMany({ where: { id: user.id, pinHash: user.pinHash, pinFailures: { lt: MAX_PIN_FAILURES } }, data: { pinFailures: { increment: 1 } } });
    if (!counted.count) throw new ForbiddenException({ statusCode: 403, error: 'pin_blocked', message: 'Too many wrong PINs: sign in with the password' });
    if (!(await isPin(this.cfg.keyEncryptionKey, user.id, b.pin, user.pinHash))) {
      const { pinFailures } = await this.prisma.sEVUser.findUniqueOrThrow({ where: { id: user.id }, select: { pinFailures: true } });
      await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN_FAILED, severity: LogSeverity.WARNING, userId: user.id, entityId: station.id, entityType: 'Station', description: `wrong PIN on ${station.name}` });
      throw new UnauthorizedException({ statusCode: 401, error: 'pin_wrong', message: 'Wrong PIN', left: Math.max(0, MAX_PIN_FAILURES - pinFailures) });
    }
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.sEVUser.update({ where: { id: user.id }, data: { pinFailures: 0, lastLoginAt: now } }),
      this.prisma.station.update({ where: { id: station.id }, data: { lastUsedAt: now } }),
    ]);
    // People change a hundred times a day: the log keeps the first time of the day, and each sale says who made it and when.
    if (!user.lastLoginAt || civilTime(user.lastLoginAt).civilDate !== civilTime(now).civilDate) {
      await this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.AUTH_LOGIN, userId: user.id, entityId: station.id, entityType: 'Station', description: `login with a PIN on ${station.name}, for the first time today` });
    }
    return this.auth.session(user, user.passwordHash!, { id: station.id, pinHash: user.pinHash });
  }

  private async known(secret: string | undefined): Promise<Station> {
    const station = secret ? await this.prisma.station.findFirst({ where: { secretHash: fingerprint(secret), removedAt: null, operator: { closedAt: null } } }) : null;
    if (!station) throw new NotFoundException({ statusCode: 404, error: 'station_unknown', message: 'This browser is not a station, or no longer' });
    return station;
  }

  private async owned(operatorId: string, id: string): Promise<Station> {
    const station = await this.prisma.station.findFirst({ where: { id, operatorId, removedAt: null } });
    if (!station) throw new NotFoundException('Station not found');
    return station;
  }

  private log(user: AuthUser, station: Station, action: AuditAction) {
    return this.audit.log({ operatorId: user.operatorId, eventType: AuditEventType.SETTINGS_CHANGED, userId: user.sub, entityId: station.id, entityType: 'Station', description: `${action === 'stationAdded' ? 'shared browser added' : 'shared browser removed; its sessions ended'}: ${station.name}`, metadata: { action } });
  }
}

const view = ({ id, name, lockMinutes, createdAt, lastUsedAt }: Station) => ({ id, name, lockMinutes, createdAt, lastUsedAt });

@Controller('stations')
export class StationsController {
  constructor(private readonly stations: StationsService) {}

  /** Before anyone has signed in: the secret of the browser is what opens it. */
  @Get('here')
  @Throttle(PIN_THROTTLE)
  here(@Headers(STATION_HEADER) secret?: string) {
    return this.stations.here(secret);
  }

  @Post('sign-in')
  @HttpCode(200)
  @Throttle(PIN_THROTTLE)
  signIn(@Headers(STATION_HEADER) secret: string | undefined, @Body() b: PinSignInDto) {
    return this.stations.signIn(secret, b);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...MANAGERS)
  list(@CurrentUser() u: AuthUser) {
    return this.stations.list(u.operatorId);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...MANAGERS)
  add(@CurrentUser() u: AuthUser, @Body() b: AddStationDto) {
    return this.stations.add(u, b);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...MANAGERS)
  change(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: ChangeStationDto) {
    return this.stations.change(u, id, b);
  }

  @Delete(':id')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...MANAGERS)
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stations.remove(u, id);
  }
}
