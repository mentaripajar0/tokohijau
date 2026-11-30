import { createDb } from '../db';
import { auditLogs } from '../db/schema';
import type { CloudflareEnv } from '../types';

export function getClientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown'
  );
}

/**
 * Atomic D1-backed fixed-window rate limiter safe across concurrent Cloudflare Workers isolates.
 */
export async function checkRateLimit(
  env: CloudflareEnv | undefined,
  bucketKey: string,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  if (!env?.DB) {
    return { allowed: true, remaining: limit, retryAfterSeconds: 0 };
  }

  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start)
     VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE
         WHEN (? - rate_limits.window_start) >= ? THEN 1
         ELSE rate_limits.count + 1
       END,
       window_start = CASE
         WHEN (? - rate_limits.window_start) >= ? THEN ?
         ELSE rate_limits.window_start
       END
     RETURNING count, window_start`,
  )
    .bind(bucketKey, now, now, windowSeconds, now, windowSeconds, now)
    .first<{ count: number; window_start: number }>();

  const count = Number(row?.count ?? 1);
  const windowStart = Number(row?.window_start ?? now);

  if (count > limit) {
    const retryAfter = Math.max(1, windowSeconds - (now - windowStart));
    return { allowed: false, remaining: 0, retryAfterSeconds: retryAfter };
  }

  return { allowed: true, remaining: Math.max(0, limit - count), retryAfterSeconds: 0 };
}

export async function recordAuditLog(
  env: CloudflareEnv,
  params: {
    actorEmail: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    meta?: Record<string, unknown>;
    ipAddress?: string;
  },
): Promise<void> {
  if (!env?.DB) return;
  try {
    const db = createDb(env.DB);
    await db.insert(auditLogs).values({
      id: crypto.randomUUID(),
      actorEmail: params.actorEmail,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ?? null,
      meta: params.meta ? JSON.stringify(params.meta).slice(0, 1000) : null,
      ipAddress: params.ipAddress ?? null,
      createdAt: Math.floor(Date.now() / 1000),
    });
  } catch (err) {
    console.error('[AuditLog] Failed to write:', err);
  }
}

const PRUNE_INTERVAL_SECONDS = 6 * 60 * 60; // run at most once every 6 hours per isolate
const RATE_LIMIT_RETENTION_SECONDS = 24 * 60 * 60; // 24 hours
const WEBHOOK_LOG_RETENTION_SECONDS = 30 * 24 * 60 * 60; // 30 days
let lastPruneEpochSec = 0;

/**
 * Opportunistically prune stale rate_limits (>24h) and old webhook_logs (>30d)
 * to keep D1 storage lean without requiring external cron setup.
 */
export async function pruneExpiredOperationalData(env: CloudflareEnv | undefined): Promise<void> {
  if (!env?.DB) return;
  const now = Math.floor(Date.now() / 1000);
  if (now - lastPruneEpochSec < PRUNE_INTERVAL_SECONDS) return;
  lastPruneEpochSec = now;

  try {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(
        now - RATE_LIMIT_RETENTION_SECONDS,
      ),
      env.DB.prepare('DELETE FROM webhook_logs WHERE created_at < ?').bind(
        now - WEBHOOK_LOG_RETENTION_SECONDS,
      ),
    ]);
  } catch (err) {
    console.error('[Prune] Operational data cleanup failed:', err);
  }
}
