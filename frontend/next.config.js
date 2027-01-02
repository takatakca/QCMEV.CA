/** @type {import('next').NextConfig} */
const backend = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// Only the staff routes are proxied. The Food Hub integration API (/api/v1/integrations/...) and the
// simulator's write endpoints are never reachable through the dashboard's public port.
const STAFF = ['auth', 'operators', 'devices', 'certificates', 'transactions', 'menu', 'closings', 'reports', 'privacy', 'stations'];

// Security headers on every dashboard response (checked by scripts/verify-live.mjs). No script-src CSP yet: an untested
// policy would break hydration; these directives cannot.
const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  // The camera: for this site only, to read the QR code of an invoice (src/pages/transactions/scan.tsx). The browser still asks.
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  // Ignored by browsers over plain HTTP; applies once the dashboard is served over HTTPS (Coolify).
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // A page waits up to a minute for the answer of MEV-WEB (MEV_WAIT in src/lib/api.ts). Left alone, this relay gives up after 30 seconds.
  experimental: { proxyTimeout: 65_000 },
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
  async rewrites() {
    return [
      ...STAFF.map((p) => ({ source: `/api/${p}/:path*`, destination: `${backend}/api/${p}/:path*` })),
      ...STAFF.map((p) => ({ source: `/api/${p}`, destination: `${backend}/api/${p}` })),
      { source: '/api/health', destination: `${backend}/api/health` },
      { source: '/api/health/ready', destination: `${backend}/api/health/ready` },
      { source: '/api/mev-simulator/health', destination: `${backend}/api/mev-simulator/health` },
    ];
  },
};

module.exports = nextConfig;
