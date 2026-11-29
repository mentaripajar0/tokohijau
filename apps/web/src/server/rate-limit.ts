import { eq } from 'drizzle-orm';
import { createDb } from '../db';
import { auditLogs, rateLimits } from '../db/schema';
import type { CloudflareEnv } from '../types';

export function getClientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown'
  );
}

/**
 * D1-backed fixed-window rate limiter safe across Cloudflare Workers isolates.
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

  const db = createDb(env.DB);
  const now = Math.floor(Date.now() / 1000);
  const rows = await db.select().from(rateLimits).where(eq(rateLimits.key, bucketKey)).limit(1);
  const existing = rows[0];

  if (!existing || now - existing.windowStart >= windowSeconds) {
    await db
      .insert(rateLimits)
      .values({ key: bucketKey, count: 1, windowStart: now })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: { count: 1, windowStart: now },
      });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSeconds: 0 };
  }

  if (existing.count >= limit) {
    const retryAfter = Math.max(1, windowSeconds - (now - existing.windowStart));
    return { allowed: false, remaining: 0, retryAfterSeconds: retryAfter };
  }

  const nextCount = existing.count + 1;
  await db.update(rateLimits).set({ count: nextCount }).where(eq(rateLimits.key, bucketKey));
  return { allowed: true, remaining: Math.max(0, limit - nextCount), retryAfterSeconds: 0 };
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
