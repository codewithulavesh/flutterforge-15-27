import { lstat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import type { Principal } from '../gateway/index.js';
import { ForbiddenError, PlatformError } from '../kernel/errors.js';

type PaidPlan = 'pro' | 'team';

export interface TeamAdmission {
  plan: PaidPlan;
  subscriptionId: string;
  expiresAt: string;
  maxWorkers: 2 | 4;
}

interface PaidTeamAccessOptions {
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  now?: () => number;
}

const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function unavailable(): PlatformError {
  return new PlatformError({
    code: 'TEAM_SUBSCRIPTIONS_UNAVAILABLE',
    message: 'Subscription verification is temporarily unavailable. Try again or use the single engineer.',
    statusCode: 503,
    retryable: true,
    expose: true,
  });
}

function betaUnavailable(): ForbiddenError {
  return new ForbiddenError('Agent team builds are unavailable for this workspace.', 'TEAM_BETA_UNAVAILABLE');
}

export async function assertPaidTeamRollout(tenantId: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const cohort = (env.FLUTTERFORGE_PAID_TEAMS_BETA_TENANTS ?? '').split(',').map(id => id.trim());
  if (env.FLUTTERFORGE_PAID_TEAMS_ENABLED !== 'true' || !tenantId || !cohort.includes(tenantId)) throw betaUnavailable();
  const pauseFile = env.FLUTTERFORGE_PAID_TEAMS_PAUSE_FILE?.trim();
  if (!pauseFile) return;
  if (!isAbsolute(pauseFile)) throw betaUnavailable();
  try {
    await lstat(pauseFile);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
  }
  throw betaUnavailable();
}

function subscriptionUrl(env: NodeJS.ProcessEnv, userId: string): URL {
  const base = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
  let url: URL;
  try {
    url = new URL('/rest/v1/subscriptions', base);
  } catch {
    throw unavailable();
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) throw unavailable();
  url.searchParams.set('select', 'id,user_id,plan,status,period_start,period_end');
  url.searchParams.set('user_id', `eq.${userId}`);
  url.searchParams.set('status', 'eq.active');
  url.searchParams.set('limit', '2');
  return url;
}

function activeSubscription(value: unknown, userId: string, now: number): Omit<TeamAdmission, 'maxWorkers'> | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || !uuidPattern.test(row.id) || row.user_id !== userId || row.status !== 'active') return null;
  if (row.plan !== 'pro' && row.plan !== 'team') return null;
  if (typeof row.period_start !== 'string' || typeof row.period_end !== 'string') return null;
  const starts = Date.parse(row.period_start);
  const ends = Date.parse(row.period_end);
  if (!(starts <= now && now < ends)) return null;
  return { plan: row.plan, subscriptionId: row.id, expiresAt: new Date(ends).toISOString() };
}

/** Re-check billing and rollout policy for every fresh dispatch. Persist the
 * resulting admission with the run. Existing runs use their committed
 * admission when settling so a disabled rollout cannot strand usage. */
export async function admitPaidTeamBuild(
  principal: Pick<Principal, 'userId' | 'tenantId'>,
  authMode: 'local' | 'jwt',
  options: PaidTeamAccessOptions = {},
): Promise<TeamAdmission> {
  const env = options.env ?? process.env;
  await assertPaidTeamRollout(principal.tenantId, env);
  if (authMode !== 'jwt' || !uuidPattern.test(principal.userId)) {
    throw new ForbiddenError('Agent team builds require an authenticated billing account.', 'TEAM_BILLING_IDENTITY_REQUIRED');
  }
  const userId = principal.userId.toLowerCase();
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceKey) throw unavailable();

  let rows: unknown;
  try {
    const response = await (options.fetch ?? fetch)(subscriptionUrl(env, userId), {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw unavailable();
    rows = await response.json();
  } catch {
    throw unavailable();
  }
  if (!Array.isArray(rows) || rows.length > 1) throw unavailable();

  const subscription = activeSubscription(rows[0], userId, (options.now ?? Date.now)());
  if (!subscription) {
    throw new ForbiddenError('Agent team builds require a current Pro or Team subscription.', 'TEAM_SUBSCRIPTION_REQUIRED');
  }
  await assertPaidTeamRollout(principal.tenantId, env);
  const maxWorkers = subscription.plan === 'team' && env.FLUTTERFORGE_PAID_TEAMS_MAX_WORKERS === '4' ? 4 : 2;
  return { ...subscription, maxWorkers };
}
