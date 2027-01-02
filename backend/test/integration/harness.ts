/**
 * The whole API in-process, on a free port, in SIMULATOR mode, over a migrated PostgreSQL (DATABASE_URL). Each suite
 * registers its own businesses (random NEQ, placeholder identity values) and keeps its own simulator state.
 * Runs only with QCMEV_DB_TESTS=1: tools/local-run does it on an embedded PostgreSQL 16.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import { loadConfig } from '../../src/config/app-config';
import { PrismaService } from '../../src/prisma/prisma.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const RUN_DB = process.env.QCMEV_DB_TESTS === '1' && !!process.env.DATABASE_URL;
export const hex = (n: number) => crypto.randomBytes(n).toString('hex');
export const PLACEHOLDER = { noTPS: '000000000RT0001', noTVQ: '0000000000TQ0001', file: 'ER0000', auth: 'XXXX-XXXX' };

export interface Answer {
  status: number;
  body: any;
}
export interface Business {
  operatorId: string;
  name: string;
  admin: { id: string; username: string; password: string; token: string };
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

export class Harness {
  private constructor(readonly app: NestExpressApplication, readonly prisma: PrismaService, private readonly base: string, private readonly stateDir: string) {}
  private calls = 0;

  static async start(env: Record<string, string> = {}): Promise<Harness> {
    const port = await freePort();
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qcmev-db-'));
    const cfg = loadConfig({
      ...process.env,
      PORT: String(port),
      MEV_ENVIRONMENT: 'SIMULATOR',
      SIMULATOR_URL: '',
      MEV_QR_BASE_URL: '',
      MEV_SIMULATOR_STATE_DIR: stateDir,
      MEV_OFFLINE_FLUSH_SECONDS: '0',
      QCMEV_FOODHUB_ENABLED: 'false',
      QCMEV_PUBLIC_REGISTRATION: 'true',
      QCMEV_RATE_LIMIT_PER_SECOND: '1000',
      QCMEV_RATE_LIMIT_PER_MINUTE: '100000',
      JWT_SECRET: hex(32),
      PRIVATE_KEY_ENCRYPTION_KEY: hex(32),
      LOG_LEVEL: 'error',
      ...env,
    });
    const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(cfg), { rawBody: true, logger: false });
    configureApp(app, cfg);
    await app.listen(port, '127.0.0.1');
    return new Harness(app, app.get(PrismaService), `http://127.0.0.1:${port}/api`, stateDir);
  }

  async stop(): Promise<void> {
    await this.app.close();
    fs.rmSync(this.stateDir, { recursive: true, force: true });
  }

  /** Each call comes from its own client address, so that the per-IP limits do not apply (`ip` fixes it). */
  private nextAddress(): string {
    this.calls += 1;
    return `203.0.${(this.calls >> 8) & 255}.${this.calls & 255}`;
  }

  async api(method: string, p: string, body?: unknown, token = '', ip?: string, headers: Record<string, string> = {}): Promise<Answer> {
    const r = await fetch(this.base + p, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip ?? this.nextAddress(), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  }

  /** The answer itself, when it is not JSON (a file). */
  raw(method: string, p: string, token = ''): Promise<Response> {
    return fetch(this.base + p, { method, headers: { 'X-Forwarded-For': this.nextAddress(), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  }

  async ok(method: string, p: string, body?: unknown, token = ''): Promise<any> {
    const r = await this.api(method, p, body, token);
    if (r.status >= 300) throw new Error(`${method} ${p} → ${r.status}: ${JSON.stringify(r.body).slice(0, 400)}`);
    return r.body;
  }

  login(username: string, password: string): Promise<Answer> {
    return this.api('POST', '/auth/login', { username, password });
  }

  async business(name = `Resto ${hex(3)}`, extra: Record<string, string> = {}): Promise<Business> {
    const admin = { username: `adm-${hex(4)}`, password: `Adm-${hex(10)}` };
    const r = await this.ok('POST', '/operators/register', {
      name, neq: String(1_000_000_000 + crypto.randomInt(0, 8_999_999_999)).slice(0, 10), noTPS: PLACEHOLDER.noTPS, noTVQ: PLACEHOLDER.noTVQ,
      adminUsername: admin.username, adminPassword: admin.password, adminFirstName: 'Ada', adminLastName: 'Essai', address: '1 rue Exemple', city: 'Montréal', postalCode: 'H2X 1Y4', ...extra,
    });
    const signedIn = await this.ok('POST', '/auth/login', admin);
    return { operatorId: r.operatorId, name, admin: { ...admin, id: r.adminUserId, token: signedIn.accessToken } };
  }

  /** A staff account whose holder has already chosen their own password, and its open session. */
  async staff(b: Business, role: 'ADMIN' | 'MANAGER' | 'CASHIER' = 'CASHIER', firstName = 'Jean', lastName = `Parti${hex(2)}`) {
    const who = { username: `${role.toLowerCase()}-${hex(4)}`, password: `Pwd-${hex(10)}` };
    const temporary = `Tmp-${hex(10)}`;
    const created = await this.ok('POST', '/operators/users', { username: who.username, password: temporary, firstName, lastName, role }, b.admin.token);
    const first = await this.ok('POST', '/auth/login', { username: who.username, password: temporary });
    const signedIn = await this.ok('PUT', '/auth/password', { currentPassword: temporary, newPassword: who.password }, first.accessToken);
    return { ...who, id: created.id as string, token: signedIn.accessToken as string, fullName: `${firstName} ${lastName}` };
  }

  async certifiedDevice(b: Business): Promise<string> {
    const d = await this.ok('POST', '/devices', { serialNumber: `SN-${hex(4)}`, name: 'Caisse', fileNumber: PLACEHOLDER.file, authorizationCode: PLACEHOLDER.auth }, b.admin.token);
    await this.ok('POST', `/devices/${d.id}/certificate`, {}, b.admin.token);
    return d.id;
  }

  sell(token: string, deviceId: string, cents = 1000): Promise<Answer> {
    return this.api('POST', '/transactions', { deviceId, items: [{ description: 'Poutine', quantity: '1', unitPriceCents: cents, tax: 'FP' }], paymentMode: 'ARG', serviceType: 'CMP' }, token);
  }

  mevDown(down: boolean): Promise<any> {
    return this.ok('POST', '/mev-simulator/_control', { mevDown: down });
  }

  /** Runs `fn` while the SEV certificate of the device has expired, then makes it valid again. */
  async whileExpired<T>(deviceId: string, fn: () => Promise<T>): Promise<T> {
    const cert = await this.prisma.certificate.findFirstOrThrow({ where: { deviceId, type: 'SEV', isActive: true } });
    await this.prisma.certificate.update({ where: { id: cert.id }, data: { validUntil: new Date(Date.now() - 60_000) } });
    try {
      return await fn();
    } finally {
      await this.prisma.certificate.update({ where: { id: cert.id }, data: { validUntil: cert.validUntil } });
    }
  }
}
