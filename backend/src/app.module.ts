/**
 * Root module. Built from the validated AppConfig so that what is mounted depends on the environment:
 *  - the simulator only in SIMULATOR / DEV;
 *  - the Food Hub integration only when QCMEV_FOODHUB_ENABLED=true.
 * Global rate limit (two tiers, per person once signed in, per client IP before; per tenant on the Food Hub routes) and the
 * nightly certificate renewal job (ScheduleModule) are always on.
 */
import { HttpModule } from '@nestjs/axios';
import { Controller, DynamicModule, Get, Header, Inject, Injectable, Module, Res, ServiceUnavailableException } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ScheduleModule } from '@nestjs/schedule';
import { SkipThrottle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Response } from 'express';
import { ClosingsController, ClosingsService } from './closings/closings';
import { APP_CONFIG, AppConfig } from './config/app-config';
import { ApiErrorFilter } from './common/errors.filter';
import { SKIP_ALL_THROTTLES } from './common/throttle';
import { GcpKmsKeyCustody } from './crypto/gcp-kms';
import { KEY_CUSTODY, SoftwareKeyCustody } from './crypto/key-custody';
import { KEY_VAULT, KeyVault } from './crypto/key-vault';
import { AuthController, AuthService, JwtPayload, JwtStrategy } from './auth/auth';
import { StationsController, StationsService } from './auth/stations';
import { TwoStepsController, TwoStepsService } from './auth/two-steps';
import { CertificateLifecycleService } from './certificates/certificate-lifecycle.service';
import { CertificatesService } from './certificates/certificates.service';
import { CertificatesController, DevicesController, DevicesService } from './devices/devices';
import { FoodHubController } from './integrations/foodhub/foodhub.controller';
import { FoodHubLocationsController, FoodHubLocationsService } from './integrations/foodhub/foodhub-locations';
import { FoodHubSignatureGuard } from './integrations/foodhub/foodhub.guard';
import { FoodHubService } from './integrations/foodhub/foodhub.service';
import { AuditLogService } from './logging/audit-log.service';
import { AuditTrailController, AuditTrailService } from './logging/audit-trail';
import { MenuController, MenuService } from './menu/menu';
import { MenuHistoryController, MenuHistoryService } from './menu/menu-history';
import { MevWebService } from './mev-web/mev-web.service';
import { OfflineWatchService } from './offline/offline-watch.service';
import { AccountClosureController, AccountClosureService, StaffClosureController } from './operators/closure';
import { FirstStepsController, FirstStepsService } from './operators/first-steps';
import { MevStatusController, MevStatusService } from './operators/mev-status';
import { OperatorRegistrationController, OperatorsController, OperatorsService } from './operators/operators';
import { TeamController, TeamService } from './operators/team';
import { PrismaService } from './prisma/prisma.service';
import { PrivacyController, PrivacyService } from './privacy/privacy';
import { ReceiptService } from './receipts/receipt.service';
import { ReportsController, ReportsService } from './reports/reports';
import { SalesBookController, SalesBookService } from './reports/sales-book';
import { SalesReportController, SalesReportService } from './reports/sales-report';
import { MevSimulatorController } from './simulator/mev-simulator.controller';
import { MevSimulatorService } from './simulator/mev-simulator.service';
import { BillsController, BillsService } from './transactions/bills';
import { CorrectionsController, CorrectionsService } from './transactions/corrections';
import { GroupController, GroupService } from './transactions/group';
import { KitchenController, KitchenService } from './transactions/kitchen';
import { RefusedController, RefusedService } from './transactions/refused';
import { SplitController, SplitService } from './transactions/split';
import { SalesController, SalesService } from './transactions/sales';
import { TransactionsController } from './transactions/transactions.controller';
import { TransactionsService } from './transactions/transactions.service';

/** Rate limit per tenant for the Food Hub routes, per person who is signed in, per IP elsewhere (common/throttle.ts). */
@Injectable()
export class TenantThrottlerGuard extends ThrottlerGuard {
  @Inject(JwtService) private readonly jwt!: JwtService;

  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const headers = (req.headers ?? {}) as Record<string, string | undefined>;
    const url = String(req.url ?? '');
    if (url.includes('/integrations/foodhub') && headers['x-tenant-id']) return `tenant:${headers['x-tenant-id']}`;
    // Only a token that we signed: made-up ones all count for the address that sends them.
    const person = await this.jwt.verifyAsync<JwtPayload>(/^Bearer (\S+)$/i.exec(headers.authorization ?? '')?.[1] ?? '').catch(() => null);
    return person ? `user:${person.sub}` : String(req.ip ?? 'unknown');
  }
}

@SkipThrottle(SKIP_ALL_THROTTLES)
@Controller('health')
export class HealthController {
  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig, private readonly prisma: PrismaService) {}

  /**
   * Liveness only: no data, no identity. `release` is the Git commit the image was built from (QCMEV_RELEASE), also sent
   * as the X-QCMEV-Release header, so that scripts/verify-live.mjs can prove which commit is served.
   */
  @Get()
  @Header('Cache-Control', 'no-store')
  health(@Res({ passthrough: true }) res?: Response) {
    res?.setHeader('X-QCMEV-Release', this.cfg.release ?? 'unknown');
    return { status: 'ok', service: 'takatak-mev', environment: this.cfg.mevEnvironment, certified: this.cfg.certified, release: this.cfg.release ?? 'unknown' };
  }

  /** Readiness is distinct from liveness: a running process with an unavailable database must not receive traffic. */
  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async ready(@Res({ passthrough: true }) res?: Response) {
    res?.setHeader('X-QCMEV-Release', this.cfg.release ?? 'unknown');
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({ statusCode: 503, status: 'not_ready', database: 'unavailable' });
    }
    return { ...this.health(), database: 'ready' };
  }
}

@Module({})
export class AppModule {
  static forRoot(cfg: AppConfig): DynamicModule {
    const controllers: DynamicModule['controllers'] = [
      HealthController,
      AuthController,
      StationsController,
      TwoStepsController,
      OperatorRegistrationController,
      OperatorsController,
      FirstStepsController,
      MevStatusController,
      TeamController,
      StaffClosureController,
      AccountClosureController,
      AuditTrailController,
      // Staff setup of the Food Hub locations: always mounted (the signed Food Hub API is not).
      FoodHubLocationsController,
      DevicesController,
      CertificatesController,
      BillsController,
      SplitController,
      GroupController,
      KitchenController,
      CorrectionsController,
      RefusedController,
      MenuHistoryController,
      MenuController,
      ClosingsController,
      SalesController, // before TransactionsController: see sales.ts
      TransactionsController,
      ReportsController,
      SalesReportController,
      SalesBookController,
      // Loi 25: self-service access / portability and rectification of one's own information.
      PrivacyController,
    ];
    const providers: DynamicModule['providers'] = [
      { provide: APP_CONFIG, useValue: cfg },
      { provide: KEY_VAULT, useValue: new KeyVault(cfg.keyEncryptionKey) },
      // SEV device keys: software (SIMULATOR / DEV / ESSAI) or Google Cloud KMS (crypto/key-custody.ts, app-config keyCustody).
      { provide: KEY_CUSTODY, useFactory: (vault: KeyVault) => (cfg.gcpKms ? new GcpKmsKeyCustody(cfg.gcpKms, vault) : new SoftwareKeyCustody(vault)), inject: [KEY_VAULT] },
      { provide: APP_GUARD, useClass: TenantThrottlerGuard },
      { provide: APP_FILTER, useClass: ApiErrorFilter },
      PrismaService,
      AuditLogService,
      AuthService,
      StationsService,
      TwoStepsService,
      JwtStrategy,
      MevWebService,
      CertificatesService,
      CertificateLifecycleService,
      TransactionsService,
      BillsService,
      SplitService,
      GroupService,
      KitchenService,
      CorrectionsService,
      RefusedService,
      MenuService,
      MenuHistoryService,
      ClosingsService,
      SalesService,
      ReceiptService,
      OperatorsService,
      FirstStepsService,
      MevStatusService,
      TeamService,
      AccountClosureService,
      AuditTrailService,
      DevicesService,
      FoodHubLocationsService,
      ReportsService,
      SalesReportService,
      SalesBookService,
      PrivacyService,
      OfflineWatchService,
    ];
    if (cfg.simulatorEnabled) {
      controllers.push(MevSimulatorController);
      providers.push(MevSimulatorService);
    }
    if (cfg.foodhub.enabled) {
      controllers.push(FoodHubController);
      providers.push(FoodHubService, FoodHubSignatureGuard);
    }
    return {
      module: AppModule,
      imports: [
        HttpModule.register({ maxRedirects: 0 }),
        PassportModule,
        ScheduleModule.forRoot(),
        JwtModule.register({ secret: cfg.jwtSecret, signOptions: { expiresIn: cfg.jwtExpiresIn } }),
        ThrottlerModule.forRoot([
          { name: 'short', ttl: 1_000, limit: cfg.rateLimit.perSecond },
          { name: 'medium', ttl: 60_000, limit: cfg.rateLimit.perMinute },
        ]),
      ],
      controllers,
      providers,
    };
  }
}
