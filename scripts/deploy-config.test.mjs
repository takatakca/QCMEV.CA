// node --test scripts/deploy-config.test.mjs — guards the first Coolify deployment: the variable block printed by
// coolify-env.sh, and the points of docker-compose.yml / the Dockerfiles that docs/MISE-EN-LIGNE.md relies on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const script = path.join(root, 'scripts/coolify-env.sh');

function block(url) {
  const out = execFileSync('bash', [script, url], { encoding: 'utf8' });
  return Object.fromEntries(out.trim().split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
}

test('coolify-env.sh prints every variable the stack needs, in simulator mode, sign-up closed', () => {
  const env = block('https://qcmev.example/');
  assert.deepEqual(Object.keys(env), [
    'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'JWT_SECRET', 'JWT_EXPIRES_IN', 'PRIVATE_KEY_ENCRYPTION_KEY',
    'SEV_KEY_CUSTODY', 'MEV_ENVIRONMENT', 'FRONTEND_URL', 'QCMEV_PUBLIC_REGISTRATION', 'QCMEV_FOODHUB_ENABLED', 'QCMEV_WEB_BIND',
  ]);
  for (const key of ['POSTGRES_PASSWORD', 'JWT_SECRET', 'PRIVATE_KEY_ENCRYPTION_KEY']) assert.match(env[key], /^[0-9a-f]{64}$/, key);
  assert.equal(new Set([env.POSTGRES_PASSWORD, env.JWT_SECRET, env.PRIVATE_KEY_ENCRYPTION_KEY]).size, 3);
  assert.equal(env.MEV_ENVIRONMENT, 'SIMULATOR');
  assert.equal(env.QCMEV_PUBLIC_REGISTRATION, 'false');
  assert.equal(env.QCMEV_FOODHUB_ENABLED, 'false');
  assert.equal(env.FRONTEND_URL, 'https://qcmev.example');
  assert.equal(env.QCMEV_WEB_BIND, '127.0.0.1:13000');
});

test('coolify-env.sh generates new secrets on every run', () => {
  assert.notEqual(block('https://qcmev.example').JWT_SECRET, block('https://qcmev.example').JWT_SECRET);
});

test('coolify-env.sh refuses a public URL that is not https, or no URL', () => {
  assert.equal(spawnSync('bash', [script, 'http://qcmev.example'], { encoding: 'utf8' }).status, 2);
  assert.notEqual(spawnSync('bash', [script], { encoding: 'utf8' }).status, 0);
});

test('docker-compose.yml: only the dashboard is published, on a configurable binding; data volumes are named', () => {
  const compose = read('docker-compose.yml');
  const service = (name) => compose.slice(compose.indexOf(`\n  ${name}:`), compose.indexOf('\n\n', compose.indexOf(`\n  ${name}:`)));
  assert.match(service('frontend'), /ports:\n\s+- '\$\{QCMEV_WEB_BIND:-3000\}:3000'/);
  assert.doesNotMatch(service('qcmev-backend'), /\n\s+ports:/);
  assert.doesNotMatch(service('postgres'), /\n\s+ports:/);
  assert.match(service('qcmev-backend'), /MEV_ENVIRONMENT: \$\{MEV_ENVIRONMENT:-SIMULATOR\}/);
  assert.match(service('qcmev-backend'), /SOURCE_COMMIT: \$\{SOURCE_COMMIT:-\}/);
  assert.match(service('frontend'), /SOURCE_COMMIT: \$\{SOURCE_COMMIT:-\}/);
  assert.match(service('postgres'), /postgres-data:\/var\/lib\/postgresql\/data/);
  assert.match(service('postgres'), /postgres-backups:\/backups/);
  assert.match(service('postgres'), /healthcheck:/);
  assert.match(service('qcmev-backend'), /condition: service_healthy/);
});

test('every variable of the Coolify block is named in docker-compose.yml, so Coolify passes it to a service', () => {
  const compose = read('docker-compose.yml');
  for (const key of Object.keys(block('https://qcmev.example'))) {
    assert.match(compose, new RegExp(`\\$\\{${key}[:}?-]`), `${key} is printed by coolify-env.sh but docker-compose.yml never references it`);
  }
  const backend = compose.slice(compose.indexOf('\n  qcmev-backend:'), compose.indexOf('\n  frontend:'));
  for (const key of ['JWT_SECRET', 'PRIVATE_KEY_ENCRYPTION_KEY']) assert.match(backend, new RegExp(`${key}: \\$\\{${key}:\\?`), `${key} must be required`);
  for (const key of ['JWT_EXPIRES_IN', 'SEV_KEY_CUSTODY', 'FRONTEND_URL', 'QCMEV_PUBLIC_REGISTRATION', 'QCMEV_FOODHUB_ENABLED', 'MEV_ENVIRONMENT']) {
    assert.match(backend, new RegExp(`\\n      ${key}: \\$\\{${key}:-`), `${key} must reach the backend`);
  }
});

test('both images declare a health check, and the backend migrates before it starts', () => {
  assert.match(read('backend/Dockerfile'), /HEALTHCHECK .*\/api\/health\/ready/);
  assert.match(read('frontend/Dockerfile'), /HEALTHCHECK .*127\.0\.0\.1:3000\/api\/release/);
  assert.match(read('backend/Dockerfile'), /check-database\.js && npx prisma migrate deploy && exec node dist\/main\.js/);
});

test('an update loses no sale: the stop signal reaches Node, there is time to finish, the simulator keeps its memory, the logs are bounded', () => {
  const compose = read('docker-compose.yml');
  const service = (name) => compose.slice(compose.indexOf(`\n  ${name}:`), compose.indexOf('\n\n', compose.indexOf(`\n  ${name}:`)));
  assert.match(read('frontend/Dockerfile'), /\nCMD \["node", "--require", "\.\/graceful-stop\.cjs", "node_modules\/next\/dist\/bin\/next", "start"\]\n$/);
  for (const name of ['qcmev-backend', 'frontend']) assert.match(service(name), /\n    stop_grace_period: 60s\n/);
  for (const name of ['postgres', 'qcmev-backend', 'frontend']) assert.match(service(name), /\n    logging: \{ driver: json-file, options: \{ max-size: 10m, max-file: '5' \} \}\n/);
  assert.match(service('qcmev-backend'), /MEV_SIMULATOR_STATE_DIR: \/var\/lib\/qcmev\/simulator\n/);
  assert.match(service('qcmev-backend'), /- simulator-state:\/var\/lib\/qcmev\/simulator\n/);
  assert.match(read('backend/Dockerfile'), /mkdir -p \/var\/lib\/qcmev\/simulator && chown -R app:app \/var\/lib\/qcmev/);
});

test('the site passes an answer on for as long as its pages wait for MEV-WEB', async () => {
  const { experimental } = (await import(path.join(root, 'frontend/next.config.js'))).default;
  const wait = Number(/MEV_WAIT = \{ timeout: ([\d_]+) \}/.exec(read('frontend/src/lib/api.ts'))[1].replaceAll('_', ''));
  assert.ok(wait >= 30_000 && experimental.proxyTimeout > wait, `${experimental.proxyTimeout} ms for ${wait} ms`);
});
