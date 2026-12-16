/**
 * GET /api/release — the Git commit this dashboard image was built from (QCMEV_RELEASE at run time, else
 * QCMEV_BUILD_RELEASE baked at build; docker-compose.yml fills both from Coolify's SOURCE_COMMIT). Read by
 * scripts/verify-live.mjs with the backend's /api/health to prove which commit is served. No data, no identity.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

export function dashboardRelease(env: Record<string, string | undefined> = process.env): string {
  const value = ((env.QCMEV_RELEASE ?? '').trim() || (env.QCMEV_BUILD_RELEASE ?? '')).trim().toLowerCase();
  return /^[0-9a-f]{7,40}$/.test(value) ? value : 'unknown';
}

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).end();
    return;
  }
  const release = dashboardRelease();
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-QCMEV-Release', release);
  res.status(200).json({ service: 'takatak-mev-dashboard', release });
}
