/**
 * The two global rate-limit tiers (ThrottlerModule in app.module.ts): 'short' (per second) and 'medium' (per minute), on each
 * route, for each person who is signed in, per client IP for anyone else, per tenant on the Food Hub routes. All the tablets
 * of a restaurant leave by the same IP. Limits: QCMEV_RATE_LIMIT_PER_SECOND / QCMEV_RATE_LIMIT_PER_MINUTE.
 */
export const SKIP_ALL_THROTTLES = { short: true, medium: true };

/** Food Hub integration, per tenant: bursts of 20 requests a second, 1200 a minute. */
export const FOODHUB_THROTTLE = { short: { limit: 20, ttl: 1_000 }, medium: { limit: 1_200, ttl: 60_000 } };

interface Attempt { ip?: string; body?: { username?: unknown } }
/** Login: 10 attempts a minute for a username from an IP, and 60 from an IP for all of them: a whole team starts at the same hour. */
export const LOGIN_THROTTLE = {
  short: { limit: 60, ttl: 60_000, getTracker: (req: Attempt) => `login:${req.ip}` },
  medium: { limit: 10, ttl: 60_000, getTracker: (req: Attempt) => `login:${req.ip}:${String(req.body?.username ?? '').trim().toLowerCase().slice(0, 60)}` },
};

/** The second step of a sign-in: as the login, without a username to tell people apart. Who guesses is stopped by the count of each person (auth/two-steps.ts). */
export const LOGIN_CODE_THROTTLE = { medium: { limit: 60, ttl: 60_000 } };

/** The password asked again, by someone who is signed in: 10 attempts a minute for each person. */
export const PASSWORD_THROTTLE = { medium: { limit: 10, ttl: 60_000 } };

/** « Qui sert ? » and the PIN: 120 changes of person a minute per IP. What stops someone who guesses is the count of each person (auth/stations.ts). */
export const PIN_THROTTLE = { medium: { limit: 120, ttl: 60_000 } };

/** Public operator registration: 5 a minute per IP. */
export const REGISTER_THROTTLE = { medium: { limit: 5, ttl: 60_000 } };
