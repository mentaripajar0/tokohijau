import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { createDb } from '../db';
import { notifications } from '../db/schema';
import type { CloudflareEnv } from '../types';

export type NotificationType =
  | 'order_created'
  | 'order_paid'
  | 'order_expired'
  | 'order_cancelled'
  | 'payment_check'
  | 'ticket_created'
  | 'ticket_reply'
  | 'ticket_closed'
  | 'stock_low';

export interface NotificationItem {
  id: string;
  recipientScope: 'buyer' | 'admin';
  type: NotificationType;
  title: string;
  message: string;
  linkUrl: string | null;
  referenceId: string | null;
  isRead: boolean;
  createdAt: number;
}

const MAX_READ_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

function sanitizeInternalLink(linkUrl?: string | null): string | null {
  if (!linkUrl) return null;
  const trimmed = linkUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return null;
  }
  return trimmed.slice(0, 200);
}

export async function createBuyerNotification(
  env: CloudflareEnv,
  input: {
    userId: string;
    type: NotificationType;
    title: string;
    message: string;
    linkUrl?: string | null;
    referenceId?: string | null;
  },
): Promise<void> {
  if (!env?.DB || !input.userId) return;
  try {
    const db = createDb(env.DB);
    const now = Math.floor(Date.now() / 1000);
    await db.insert(notifications).values({
      id: crypto.randomUUID(),
      recipientScope: 'buyer',
      userId: input.userId,
      type: input.type,
      title: input.title.slice(0, 120),
      message: input.message.slice(0, 300),
      linkUrl: sanitizeInternalLink(input.linkUrl),
      referenceId: input.referenceId ? input.referenceId.slice(0, 120) : null,
      isRead: false,
      createdAt: now,
    });
  } catch {
    // Non-blocking: never interrupt checkout, webhook, or support ticket flow
  }
}

export async function createAdminNotification(
  env: CloudflareEnv,
  input: {
    type: NotificationType;
    title: string;
    message: string;
    linkUrl?: string | null;
    referenceId?: string | null;
  },
): Promise<void> {
  if (!env?.DB) return;
  try {
    const db = createDb(env.DB);
    const now = Math.floor(Date.now() / 1000);
    await db.insert(notifications).values({
      id: crypto.randomUUID(),
      recipientScope: 'admin',
      userId: null,
      type: input.type,
      title: input.title.slice(0, 120),
      message: input.message.slice(0, 300),
      linkUrl: sanitizeInternalLink(input.linkUrl),
      referenceId: input.referenceId ? input.referenceId.slice(0, 120) : null,
      isRead: false,
      createdAt: now,
    });
  } catch {
    // Non-blocking
  }
}

export async function listBuyerNotifications(
  env: CloudflareEnv,
  userId: string,
): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
  const db = createDb(env.DB);
  const cutoff = Math.floor(Date.now() / 1000) - MAX_READ_AGE_SECONDS;
  await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.recipientScope, 'buyer'),
        eq(notifications.userId, userId),
        eq(notifications.isRead, true),
        lt(notifications.createdAt, cutoff),
      ),
    );

  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.recipientScope, 'buyer'), eq(notifications.userId, userId)))
    .orderBy(desc(notifications.createdAt))
    .limit(40);

  const [unreadRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(notifications)
    .where(
      and(
        eq(notifications.recipientScope, 'buyer'),
        eq(notifications.userId, userId),
        eq(notifications.isRead, false),
      ),
    );

  return {
    notifications: rows.map((r) => ({
      id: r.id,
      recipientScope: 'buyer',
      type: r.type as NotificationType,
      title: r.title,
      message: r.message,
      linkUrl: r.linkUrl ?? null,
      referenceId: r.referenceId ?? null,
      isRead: r.isRead,
      createdAt: r.createdAt,
    })),
    unreadCount: Number(unreadRow?.count ?? 0),
  };
}

export async function listAdminNotifications(
  env: CloudflareEnv,
): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
  const db = createDb(env.DB);
  const cutoff = Math.floor(Date.now() / 1000) - MAX_READ_AGE_SECONDS;
  await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.recipientScope, 'admin'),
        eq(notifications.isRead, true),
        lt(notifications.createdAt, cutoff),
      ),
    );

  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.recipientScope, 'admin'))
    .orderBy(desc(notifications.createdAt))
    .limit(40);

  const [unreadRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(notifications)
    .where(and(eq(notifications.recipientScope, 'admin'), eq(notifications.isRead, false)));

  return {
    notifications: rows.map((r) => ({
      id: r.id,
      recipientScope: 'admin',
      type: r.type as NotificationType,
      title: r.title,
      message: r.message,
      linkUrl: r.linkUrl ?? null,
      referenceId: r.referenceId ?? null,
      isRead: r.isRead,
      createdAt: r.createdAt,
    })),
    unreadCount: Number(unreadRow?.count ?? 0),
  };
}
