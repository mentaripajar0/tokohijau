import { and, asc, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { createDb } from '../db';
import {
  auditLogs,
  coupons,
  notifications,
  orderItems,
  orders,
  products,
  productStocks,
  supportMessages,
  supportTickets,
  webhookLogs,
} from '../db/schema';
import type { CloudflareEnv, PublicProduct, SessionUser } from '../types';
import { getAdminEmailSet } from './auth';
import { decryptSecret, encryptSecret, signHmacSha256Hex } from './crypto';
import {
  createAdminNotification,
  createBuyerNotification,
  listAdminNotifications,
  listBuyerNotifications,
} from './notifications';
import {
  cancelPendingOrder,
  confirmOrderPaid,
  createCheckoutOrder,
  evaluateCoupon,
  getUserOrdersWithDeliveries,
  releaseExpiredOrders,
} from './orders';
import {
  extractWebhookTimestamp,
  parsePayhookPayload,
  validateWebhookTimestamp,
  verifyPayhookSignature,
} from './payhook';
import { validateStaticQris } from './qris';
import {
  checkRateLimit,
  getClientIp,
  pruneExpiredOperationalData,
  recordAuditLog,
} from './rate-limit';
import {
  getAdminStoreSettings,
  getEffectivePayhookSecret,
  getProductCategories,
  getPublicStoreConfig,
  saveProductCategories,
  upsertSetting,
} from './settings';
import {
  answerTelegramCallback,
  editTelegramMessageStatus,
  escapeTelegramHtml,
  getTelegramConfig,
  registerTelegramWebhook,
  replyTelegramIdInfo,
  sendTelegramAutoPaidNotice,
  sendTelegramOrderCheckAlert,
  sendTelegramSupportTicketAlert,
  sendTelegramTestMessage,
  verifyTelegramSecretToken,
} from './telegram';
import {
  addStocksSchema,
  checkoutSchema,
  createCouponSchema,
  createProductSchema,
  createTicketMessageSchema,
  createTicketSchema,
  slugify,
  toggleCouponSchema,
  updateCategoriesSchema,
  updateProductSchema,
  updateSettingsSchema,
  updateStockItemSchema,
  updateTicketStatusSchema,
  validateCouponRequestSchema,
} from './validation';

export interface ApiBindings {
  env: CloudflareEnv;
  user: SessionUser | null;
  isAdmin: boolean;
}

export function createApiApp() {
  const app = new Hono<{ Bindings: ApiBindings }>().basePath('/api');

  // ==========================================
  // Public Endpoints
  // ==========================================
  app.get('/health', (c) => {
    return c.json({
      ok: true,
      service: 'aevin-api',
      timestamp: Math.floor(Date.now() / 1000),
    });
  });

  app.get('/config', async (c) => {
    const config = await getPublicStoreConfig(c.env?.env);
    return c.json({ ok: true, config });
  });

  app.get('/me', (c) => {
    return c.json({
      ok: true,
      user: c.env?.user ?? null,
      isAdmin: Boolean(c.env?.isAdmin),
    });
  });

  app.get('/products', async (c) => {
    const env = c.env?.env;
    if (!env?.DB) {
      return c.json({ ok: true, products: [] });
    }
    await releaseExpiredOrders(env);
    const db = createDb(env.DB);
    const rows = await db
      .select()
      .from(products)
      .where(eq(products.isActive, true))
      .orderBy(desc(products.createdAt));

    const [stockCounts, paidSales] = await Promise.all([
      db
        .select({
          productId: productStocks.productId,
          count: sql<number>`count(*)`,
        })
        .from(productStocks)
        .where(eq(productStocks.status, 'available'))
        .groupBy(productStocks.productId),
      db
        .select({
          productId: orderItems.productId,
          sold: sql<number>`coalesce(sum(${orderItems.quantity}), 0)`,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(eq(orders.status, 'paid'))
        .groupBy(orderItems.productId),
    ]);

    const stockMap = new Map(stockCounts.map((s) => [s.productId, Number(s.count)]));
    const realSoldMap = new Map(paidSales.map((s) => [s.productId, Number(s.sold)]));

    const list: PublicProduct[] = rows.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      category: p.category,
      price: p.price,
      imageUrl: p.imageUrl ?? null,
      deliveryType: p.deliveryType as 'unique_stock' | 'reusable_link',
      availableStock: p.deliveryType === 'reusable_link' ? -1 : (stockMap.get(p.id) ?? 0),
      soldCount: p.useManualSoldCount ? p.manualSoldCount : (realSoldMap.get(p.id) ?? 0),
      isActive: p.isActive,
    }));

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, products: list });
  });

  app.get('/products/:slug', async (c) => {
    const env = c.env?.env;
    if (!env?.DB) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Produk tidak ditemukan.' } }, 404);
    }
    const slug = c.req.param('slug').trim();
    await releaseExpiredOrders(env);
    const db = createDb(env.DB);
    const rows = await db
      .select()
      .from(products)
      .where(and(eq(products.slug, slug), eq(products.isActive, true)))
      .limit(1);
    const p = rows[0];
    if (!p) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Produk tidak ditemukan.' } }, 404);
    }

    let availableStock = -1;
    if (p.deliveryType === 'unique_stock') {
      const [cnt] = await db
        .select({ count: sql<number>`count(*)` })
        .from(productStocks)
        .where(and(eq(productStocks.productId, p.id), eq(productStocks.status, 'available')));
      availableStock = Number(cnt?.count ?? 0);
    }

    let soldCount = p.manualSoldCount;
    if (!p.useManualSoldCount) {
      const [soldRow] = await db
        .select({ sold: sql<number>`coalesce(sum(${orderItems.quantity}), 0)` })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(and(eq(orderItems.productId, p.id), eq(orders.status, 'paid')));
      soldCount = Number(soldRow?.sold ?? 0);
    }

    const item: PublicProduct = {
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      category: p.category,
      price: p.price,
      imageUrl: p.imageUrl ?? null,
      deliveryType: p.deliveryType as 'unique_stock' | 'reusable_link',
      availableStock,
      soldCount,
      isActive: p.isActive,
    };

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, product: item });
  });

  // ==========================================
  // Payhook QRIS Webhook (HMAC-SHA256 Verified)
  // ==========================================
  app.post('/webhooks/payhook', async (c) => {
    const started = Date.now();
    const env = c.env?.env;
    if (!env?.DB) {
      return c.json({ error: { code: 'DB_UNAVAILABLE', message: 'Database belum siap.' } }, 503);
    }

    const ip = getClientIp(c.req.raw);
    const rl = await checkRateLimit(env, `webhook:${ip}`, 60, 60);
    if (!rl.allowed) {
      return c.json(
        { error: { code: 'RATE_LIMITED', message: 'Terlalu banyak permintaan webhook.' } },
        429,
      );
    }

    const rawBody = await c.req.text();
    if (!rawBody || rawBody.length > 64_000) {
      return c.json({ error: { code: 'INVALID_BODY', message: 'Payload webhook tidak valid.' } }, 400);
    }

    const secret = await getEffectivePayhookSecret(env);
    const db = createDb(env.DB);
    const now = Math.floor(Date.now() / 1000);

    // Verify timestamp & HMAC-SHA256 BEFORE parsing/trusting any payload fields
    const tsHeader = extractWebhookTimestamp(c.req.raw.headers);
    const tsValid = validateWebhookTimestamp(tsHeader, now);
    const sigValid =
      Boolean(secret) && tsValid && (await verifyPayhookSignature(rawBody, c.req.raw.headers, secret));

    if (!sigValid) {
      // Cap invalid-signature DB log writes per IP to prevent D1 log-flooding DoS
      const logRl = await checkRateLimit(env, `webhook_invalid_log:${ip}`, 10, 300);
      if (logRl.allowed) {
        await db.insert(webhookLogs).values({
          id: crypto.randomUUID(),
          eventId: null,
          eventType: 'unauthorized',
          invoiceCode: null,
          amount: null,
          signatureValid: false,
          httpStatus: 401,
          processingMs: Date.now() - started,
          rawPayload: rawBody.slice(0, 300),
          note: tsValid ? 'Signature HMAC-SHA256 tidak valid' : 'Timestamp webhook kedaluwarsa',
          createdAt: now,
        });
      }
      return c.json(
        { error: { code: 'INVALID_SIGNATURE', message: 'Signature webhook tidak valid.' } },
        401,
      );
    }

    const parsed = await parsePayhookPayload(rawBody);

    // Idempotency check
    const existingLog = await db
      .select({ id: webhookLogs.id })
      .from(webhookLogs)
      .where(eq(webhookLogs.eventId, parsed.eventId))
      .limit(1);
    if (existingLog.length > 0) {
      return c.json({ ok: true, duplicate: true, eventId: parsed.eventId });
    }

    const isTestEvent = parsed.eventType.toLowerCase().includes('test');
    if (parsed.isOutgoing || isTestEvent) {
      const skipNote = parsed.isOutgoing
        ? 'Event uang keluar (payment.outgoing) diabaikan demi keamanan.'
        : 'Webhook uji diterima & signature HMAC-SHA256 valid.';
      await db.insert(webhookLogs).values({
        id: crypto.randomUUID(),
        eventId: parsed.eventId,
        eventType: parsed.eventType,
        invoiceCode: parsed.invoiceCode,
        amount: parsed.amount,
        signatureValid: true,
        httpStatus: 200,
        processingMs: Date.now() - started,
        rawPayload: parsed.rawSummary,
        note: skipNote,
        createdAt: now,
      });
      return c.json({ ok: true, matched: false, note: skipNote });
    }

    await releaseExpiredOrders(env);

    // Match pending order by invoiceCode first, or exact unique totalAmount
    let matchedOrder: typeof orders.$inferSelect | null = null;
    if (parsed.invoiceCode) {
      const byInv = await db
        .select()
        .from(orders)
        .where(and(eq(orders.invoiceCode, parsed.invoiceCode), eq(orders.status, 'pending')))
        .limit(1);
      matchedOrder = byInv[0] ?? null;
      // If amount also supplied, verify it matches to prevent partial-payment spoof
      if (matchedOrder && parsed.amount !== null && matchedOrder.totalAmount !== parsed.amount) {
        matchedOrder = null;
      }
    } else if (parsed.amount !== null) {
      const byAmount = await db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.status, 'pending'),
            eq(orders.totalAmount, parsed.amount),
            gt(orders.expiresAt, now),
          ),
        )
        .limit(2);
      if (byAmount.length === 1) {
        matchedOrder = byAmount[0];
      }
    }

    let note = 'Webhook diterima tanpa pesanan pending yang cocok.';
    let matchedInvoice: string | null = parsed.invoiceCode;

    if (matchedOrder) {
      const res = await confirmOrderPaid(env, matchedOrder.id, `payhook:${parsed.provider}`);
      matchedInvoice = res.invoiceCode;
      note = res.alreadyPaid
        ? 'Pesanan sudah berstatus lunas sebelumnya.'
        : 'Pembayaran terkonfirmasi dan produk digital dikirim otomatis.';
      if (!res.alreadyPaid) {
        await sendTelegramAutoPaidNotice(
          env,
          res.invoiceCode,
          matchedOrder.totalAmount,
          matchedOrder.userEmail,
        );
      }
    }

    await db.insert(webhookLogs).values({
      id: crypto.randomUUID(),
      eventId: parsed.eventId,
      eventType: parsed.eventType,
      invoiceCode: matchedInvoice,
      amount: parsed.amount,
      signatureValid: true,
      httpStatus: 200,
      processingMs: Date.now() - started,
      rawPayload: parsed.rawSummary,
      note,
      createdAt: now,
    });

    return c.json({
      ok: true,
      matched: Boolean(matchedOrder),
      invoiceCode: matchedInvoice,
      note,
    });
  });

  // ==========================================
  // Telegram Bot Webhook (Secret Token + Admin User Whitelist)
  // ==========================================
  app.post('/webhooks/telegram', async (c) => {
    const env = c.env?.env;
    if (!env?.DB) {
      return c.json({ error: { code: 'DB_UNAVAILABLE', message: 'Database belum siap.' } }, 503);
    }

    const ip = getClientIp(c.req.raw);
    const rl = await checkRateLimit(env, `tg_webhook:${ip}`, 60, 60);
    if (!rl.allowed) {
      return c.json(
        { error: { code: 'RATE_LIMITED', message: 'Terlalu banyak permintaan webhook Telegram.' } },
        429,
      );
    }

    const cfg = await getTelegramConfig(env);
    const providedToken = c.req.header('x-telegram-bot-api-secret-token') ?? null;
    if (!cfg.botToken || !cfg.webhookSecret || !verifyTelegramSecretToken(providedToken, cfg.webhookSecret)) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Secret token Telegram tidak valid.' } }, 401);
    }

    const update = (await c.req.json().catch(() => null)) as {
      message?: {
        text?: string;
        chat?: { id: number };
        from?: { id: number; username?: string };
      };
      callback_query?: {
        id: string;
        data?: string;
        from?: { id: number; username?: string; first_name?: string };
        message?: { message_id: number; chat?: { id: number }; text?: string };
      };
    } | null;

    if (!update) return c.json({ ok: true });

    // Helper command /id or /start: open during initial setup (when no adminUserIds configured yet),
    // then strictly limited to whitelisted admin User IDs once configured
    if (update.message?.chat?.id && update.message.text) {
      const cmd = update.message.text.trim().split(/\s+/)[0].toLowerCase();
      if (cmd === '/id' || cmd === '/start' || cmd.startsWith('/id@')) {
        const msgSenderId =
          update.message.from?.id !== undefined ? String(update.message.from.id) : '';
        const allowed =
          cfg.adminUserIds.size === 0 || (Boolean(msgSenderId) && cfg.adminUserIds.has(msgSenderId));
        if (allowed) {
          await replyTelegramIdInfo(cfg.botToken, update.message.chat.id, update.message.from?.id);
        }
      }
      return c.json({ ok: true });
    }

    // Inline button callback_query: confirm:<orderId> or cancel:<orderId>
    const cb = update.callback_query;
    if (!cb?.id || !cb.data) return c.json({ ok: true });

    const senderId = cb.from?.id !== undefined ? String(cb.from.id) : '';
    const senderLabel = cb.from?.username
      ? `@${cb.from.username}`
      : cb.from?.first_name || `ID:${senderId}`;
    const safeSenderLabel = escapeTelegramHtml(senderLabel);

    if (!senderId || !cfg.adminUserIds.has(senderId)) {
      await recordAuditLog(env, {
        actorEmail: `telegram_unauthorized:${senderId || 'unknown'}`,
        action: 'telegram.callback_rejected',
        targetType: 'order',
        meta: { data: cb.data },
        ipAddress: ip,
      });
      await answerTelegramCallback(
        cfg.botToken,
        cb.id,
        '⛔ Akses ditolak. User ID Telegram Anda belum terdaftar sebagai admin.',
        true,
      );
      return c.json({ ok: true });
    }

    const [action, orderId] = cb.data.split(':');
    if (!orderId || (action !== 'confirm' && action !== 'cancel')) {
      await answerTelegramCallback(cfg.botToken, cb.id, 'Aksi tidak dikenal.');
      return c.json({ ok: true });
    }

    await releaseExpiredOrders(env);

    if (action === 'confirm') {
      try {
        const res = await confirmOrderPaid(env, orderId, `telegram:${senderLabel}`);
        await recordAuditLog(env, {
          actorEmail: `telegram:${senderId}`,
          action: 'order.telegram_confirm',
          targetType: 'order',
          targetId: orderId,
          meta: { invoiceCode: res.invoiceCode, actor: senderLabel, alreadyPaid: res.alreadyPaid },
          ipAddress: ip,
        });
        await answerTelegramCallback(
          cfg.botToken,
          cb.id,
          res.alreadyPaid
            ? `Pesanan ${res.invoiceCode} sudah lunas sebelumnya.`
            : `✅ Pesanan ${res.invoiceCode} LUNAS & produk terkirim!`,
        );
        if (cb.message?.chat?.id && cb.message.message_id) {
          await editTelegramMessageStatus(
            cfg.botToken,
            cb.message.chat.id,
            cb.message.message_id,
            cb.message.text ?? `Invoice ${res.invoiceCode}`,
            `✅ <b>LUNAS</b> — Dikonfirmasi via Telegram oleh <b>${safeSenderLabel}</b>`,
          );
        }
      } catch (err) {
        await answerTelegramCallback(
          cfg.botToken,
          cb.id,
          err instanceof Error ? err.message : 'Gagal mengonfirmasi pesanan.',
          true,
        );
      }
      return c.json({ ok: true });
    }

    // Atomically cancel pending order & release stock
    const cancelRes = await cancelPendingOrder(env, orderId);
    if (!cancelRes.cancelled) {
      const msg =
        cancelRes.reason === 'not_found'
          ? 'Pesanan tidak ditemukan.'
          : `Pesanan ${cancelRes.invoiceCode ?? ''} sudah berstatus "${cancelRes.currentStatus ?? 'berubah'}".`;
      await answerTelegramCallback(cfg.botToken, cb.id, msg, true);
      return c.json({ ok: true });
    }

    await recordAuditLog(env, {
      actorEmail: `telegram:${senderId}`,
      action: 'order.telegram_cancel',
      targetType: 'order',
      targetId: orderId,
      meta: { invoiceCode: cancelRes.invoiceCode, actor: senderLabel },
      ipAddress: ip,
    });

    await answerTelegramCallback(cfg.botToken, cb.id, `❌ Pesanan ${cancelRes.invoiceCode} dibatalkan.`);
    if (cb.message?.chat?.id && cb.message.message_id) {
      await editTelegramMessageStatus(
        cfg.botToken,
        cb.message.chat.id,
        cb.message.message_id,
        cb.message.text ?? `Invoice ${cancelRes.invoiceCode}`,
        `❌ <b>DIBATALKAN</b> oleh <b>${safeSenderLabel}</b> (stok dilepas)`,
      );
    }

    return c.json({ ok: true });
  });

  // ==========================================
  // Authenticated Buyer Endpoints
  // ==========================================
  app.post('/coupons/validate', async (c) => {
    const user = c.env?.user;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan masuk terlebih dahulu.' } }, 401);
    }
    const env = c.env.env;
    const rl = await checkRateLimit(env, `coupon:${user.id}`, 20, 60);
    if (!rl.allowed) {
      return c.json({ error: { code: 'RATE_LIMITED', message: 'Terlalu banyak percobaan kupon.' } }, 429);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = validateCouponRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Input tidak valid.' } },
        400,
      );
    }

    const result = await evaluateCoupon(env, parsed.data.code, parsed.data.subtotal);
    if (!result.valid) {
      return c.json({ error: { code: 'INVALID_COUPON', message: result.message } }, 400);
    }
    return c.json({ ok: true, code: result.code, discountAmount: result.discountAmount });
  });

  app.post('/checkout', async (c) => {
    const user = c.env?.user;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Masuk dengan Google terlebih dahulu untuk membeli.' } }, 401);
    }
    const env = c.env.env;
    const rl = await checkRateLimit(env, `checkout:${user.id}`, 10, 60);
    if (!rl.allowed) {
      return c.json({ error: { code: 'RATE_LIMITED', message: 'Terlalu banyak checkout dalam 1 menit. Tunggu sebentar.' } }, 429);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Data keranjang tidak valid.' } },
        400,
      );
    }

    try {
      const order = await createCheckoutOrder(env, user, parsed.data.items, parsed.data.couponCode);
      return c.json({ ok: true, order }, 201);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'CHECKOUT_FAILED',
            message: err instanceof Error ? err.message : 'Gagal membuat pesanan.',
          },
        },
        400,
      );
    }
  });

  app.get('/orders', async (c) => {
    const user = c.env?.user;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan masuk terlebih dahulu.' } }, 401);
    }
    const list = await getUserOrdersWithDeliveries(c.env.env, user.id);
    return c.json({ ok: true, orders: list });
  });

  app.get('/orders/:id', async (c) => {
    const user = c.env?.user;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan masuk terlebih dahulu.' } }, 401);
    }
    const orderId = c.req.param('id');
    const list = await getUserOrdersWithDeliveries(c.env.env, user.id);
    const found = list.find((o) => o.id === orderId);
    if (!found) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Pesanan tidak ditemukan.' } }, 404);
    }
    return c.json({ ok: true, order: found });
  });

  app.post('/orders/:id/cancel', async (c) => {
    const user = c.env?.user;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan masuk terlebih dahulu.' } }, 401);
    }
    const env = c.env.env;
    const rl = await checkRateLimit(env, `cancel:${user.id}`, 15, 60);
    if (!rl.allowed) {
      return c.json({ error: { code: 'RATE_LIMITED', message: 'Terlalu banyak permintaan pembatalan.' } }, 429);
    }
    const orderId = c.req.param('id');
    const res = await cancelPendingOrder(env, orderId, user.id);
    if (!res.cancelled) {
      if (res.reason === 'not_found') {
        return c.json({ error: { code: 'NOT_FOUND', message: 'Pesanan tidak ditemukan.' } }, 404);
      }
      return c.json(
        { error: { code: 'INVALID_STATE', message: 'Hanya pesanan menunggu bayar yang dapat dibatalkan.' } },
        400,
      );
    }

    return c.json({ ok: true });
  });

  app.post('/orders/:id/notify-paid', async (c) => {
    const user = c.env?.user;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan masuk terlebih dahulu.' } }, 401);
    }
    const env = c.env.env;
    await releaseExpiredOrders(env);
    const db = createDb(env.DB);
    const orderId = c.req.param('id');

    const rows = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
      .limit(1);
    const ord = rows[0];
    if (!ord) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Pesanan tidak ditemukan.' } }, 404);
    }
    if (ord.status === 'paid') {
      return c.json({ ok: true, alreadyPaid: true, message: 'Pesanan Anda sudah lunas!' });
    }
    if (ord.status !== 'pending') {
      return c.json(
        { error: { code: 'INVALID_STATE', message: 'Pesanan tidak lagi menunggu pembayaran.' } },
        400,
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const waitLeft = 30 - (now - ord.createdAt);
    if (waitLeft > 0) {
      return c.json(
        {
          error: {
            code: 'COOLDOWN',
            message: `Tunggu ${waitLeft} detik sebelum mengirim permintaan cek ke admin.`,
          },
        },
        429,
      );
    }

    const rl = await checkRateLimit(env, `notify-paid:${ord.id}`, 1, 120);
    if (!rl.allowed) {
      return c.json(
        {
          error: {
            code: 'RATE_LIMITED',
            message: `Permintaan cek sudah dikirim. Anda dapat mengirim ulang dalam ${rl.retryAfterSeconds} detik.`,
          },
        },
        429,
      );
    }

    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, ord.id));
    const itemsSummary =
      items.map((it) => `${it.productName} (x${it.quantity})`).join(', ') || 'Produk Digital';

    const sent = await sendTelegramOrderCheckAlert(env, {
      id: ord.id,
      invoiceCode: ord.invoiceCode,
      userName: ord.userName,
      userEmail: ord.userEmail,
      totalAmount: ord.totalAmount,
      uniqueCode: ord.uniqueCode,
      itemsSummary,
    });

    await createAdminNotification(env, {
      type: 'payment_check',
      title: `Permintaan cek bayar ${ord.invoiceCode}`,
      message: `${ord.userName} meminta konfirmasi pembayaran Rp ${ord.totalAmount.toLocaleString('id-ID')}.`,
      linkUrl: '/admin/pesanan',
      referenceId: ord.invoiceCode,
    });

    if (!sent.ok) {
      return c.json({
        ok: true,
        message: 'Permintaan cek pembayaran sudah dikirim ke notifikasi admin. Mohon tunggu sebentar.',
      });
    }

    return c.json({
      ok: true,
      message: 'Permintaan cek pembayaran sudah dikirim ke Telegram admin. Mohon tunggu sebentar.',
    });
  });

  // ==========================================
  // Buyer Support Tickets & Chat (Auth Required)
  // ==========================================
  const generateTicketCode = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const suffix = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    return `TKT-${suffix}`;
  };

  app.get('/tickets', async (c) => {
    const user = c.env?.user ?? null;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan login terlebih dahulu.' } }, 401);
    }

    const db = createDb(c.env.env.DB);
    const rows = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.userId, user.id))
      .orderBy(desc(supportTickets.lastMessageAt))
      .limit(50);

    const totalUnread = rows.reduce((sum, r) => sum + (r.unreadByUser ?? 0), 0);
    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, tickets: rows, totalUnread });
  });

  app.post('/tickets', async (c) => {
    const user = c.env?.user ?? null;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan login terlebih dahulu.' } }, 401);
    }

    const env = c.env.env;
    const rl = await checkRateLimit(env, `ticket_create:${user.id}`, 5, 600);
    if (!rl.allowed) {
      return c.json(
        { error: { code: 'RATE_LIMITED', message: 'Terlalu banyak tiket baru. Coba lagi beberapa menit lagi.' } },
        429,
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = createTicketSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Data tiket tidak valid.' } },
        400,
      );
    }

    const db = createDb(env.DB);
    const openRows = await db
      .select({ id: supportTickets.id })
      .from(supportTickets)
      .where(and(eq(supportTickets.userId, user.id), eq(supportTickets.status, 'open')))
      .limit(5);
    if (openRows.length >= 5) {
      return c.json(
        {
          error: {
            code: 'OPEN_TICKET_LIMIT',
            message: 'Anda sudah memiliki 5 tiket terbuka. Tutup tiket lama terlebih dahulu sebelum membuat baru.',
          },
        },
        429,
      );
    }

    // Verify optional invoiceCode belongs to this buyer
    let verifiedInvoice: string | null = null;
    const rawInvoice = parsed.data.invoiceCode?.trim();
    if (rawInvoice) {
      const owned = await db
        .select({ invoiceCode: orders.invoiceCode })
        .from(orders)
        .where(and(eq(orders.userId, user.id), eq(orders.invoiceCode, rawInvoice)))
        .limit(1);
      if (!owned[0]) {
        return c.json(
          { error: { code: 'INVALID_INVOICE', message: 'Nomor invoice tidak ditemukan pada akun Anda.' } },
          400,
        );
      }
      verifiedInvoice = owned[0].invoiceCode;
    }

    const now = Math.floor(Date.now() / 1000);
    const ticketId = crypto.randomUUID();
    const ticketCode = generateTicketCode();
    const cleanText = parsed.data.message.replace(/\s+/g, ' ').trim();
    const preview = parsed.data.imageUrl
      ? (cleanText ? `[Gambar] ${cleanText}` : '[Gambar]').slice(0, 120)
      : cleanText.slice(0, 120);

    const newTicket = {
      id: ticketId,
      ticketCode,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      subject: parsed.data.subject,
      category: parsed.data.category,
      invoiceCode: verifiedInvoice,
      status: 'open' as const,
      lastMessagePreview: preview,
      lastMessageAt: now,
      unreadByUser: 0,
      unreadByAdmin: 1,
      closedAt: null,
      createdAt: now,
    };

    const initialMsg = {
      id: crypto.randomUUID(),
      ticketId,
      senderRole: 'user' as const,
      senderName: user.name,
      senderEmail: user.email,
      message: parsed.data.message,
      imageUrl: parsed.data.imageUrl ?? null,
      createdAt: now,
    };

    await db.insert(supportTickets).values(newTicket);
    await db.insert(supportMessages).values(initialMsg);

    const adminUrl = `${(env.APP_URL || new URL(c.req.url).origin).replace(/\/+$/, '')}/admin/tiket`;
    await Promise.all([
      sendTelegramSupportTicketAlert(env, {
        type: 'new',
        ticketCode,
        subject: parsed.data.subject,
        category: parsed.data.category,
        userName: user.name,
        userEmail: user.email,
        invoiceCode: verifiedInvoice,
        message: parsed.data.message || '[Mengirim lampiran gambar]',
        adminUrl,
      }),
      createAdminNotification(env, {
        type: 'ticket_created',
        title: `Tiket baru ${ticketCode}`,
        message: `${user.name}: ${parsed.data.subject}`,
        linkUrl: '/admin/tiket',
        referenceId: ticketId,
      }),
    ]);

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, ticket: newTicket, message: initialMsg }, 201);
  });

  app.get('/tickets/:id/messages', async (c) => {
    const user = c.env?.user ?? null;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan login terlebih dahulu.' } }, 401);
    }

    const ticketId = c.req.param('id');
    const db = createDb(c.env.env.DB);
    const found = await db
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, user.id)))
      .limit(1);
    if (!found[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Tiket tidak ditemukan.' } }, 404);
    }

    if (found[0].unreadByUser > 0) {
      await db
        .update(supportTickets)
        .set({ unreadByUser: 0 })
        .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, user.id)));
      found[0].unreadByUser = 0;
    }

    const messages = await db
      .select()
      .from(supportMessages)
      .where(eq(supportMessages.ticketId, ticketId))
      .orderBy(asc(supportMessages.createdAt))
      .limit(200);

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, ticket: found[0], messages });
  });

  app.post('/tickets/:id/messages', async (c) => {
    const user = c.env?.user ?? null;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan login terlebih dahulu.' } }, 401);
    }

    const env = c.env.env;
    const rl = await checkRateLimit(env, `ticket_msg:${user.id}`, 30, 300);
    if (!rl.allowed) {
      return c.json(
        { error: { code: 'RATE_LIMITED', message: 'Pengiriman pesan terlalu cepat. Tunggu sebentar.' } },
        429,
      );
    }

    const ticketId = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = createTicketMessageSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Pesan tidak valid.' } },
        400,
      );
    }

    const db = createDb(env.DB);
    const found = await db
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, user.id)))
      .limit(1);
    if (!found[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Tiket tidak ditemukan.' } }, 404);
    }
    if (found[0].status !== 'open') {
      return c.json(
        { error: { code: 'TICKET_CLOSED', message: 'Tiket sudah selesai. Buat tiket baru jika masih perlu bantuan.' } },
        409,
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const msg = {
      id: crypto.randomUUID(),
      ticketId,
      senderRole: 'user' as const,
      senderName: user.name,
      senderEmail: user.email,
      message: parsed.data.message,
      imageUrl: parsed.data.imageUrl ?? null,
      createdAt: now,
    };

    const cleanText = parsed.data.message.replace(/\s+/g, ' ').trim();
    const preview = parsed.data.imageUrl
      ? (cleanText ? `[Gambar] ${cleanText}` : '[Gambar]').slice(0, 120)
      : cleanText.slice(0, 120);
    await db.insert(supportMessages).values(msg);
    await db
      .update(supportTickets)
      .set({
        lastMessagePreview: preview,
        lastMessageAt: now,
        unreadByUser: 0,
        unreadByAdmin: sql`${supportTickets.unreadByAdmin} + 1`,
      })
      .where(eq(supportTickets.id, ticketId));

    const adminUrl = `${(env.APP_URL || new URL(c.req.url).origin).replace(/\/+$/, '')}/admin/tiket`;
    await Promise.all([
      sendTelegramSupportTicketAlert(env, {
        type: 'reply',
        ticketCode: found[0].ticketCode,
        subject: found[0].subject,
        category: found[0].category,
        userName: user.name,
        userEmail: user.email,
        invoiceCode: found[0].invoiceCode,
        message: parsed.data.message || '[Mengirim lampiran gambar]',
        adminUrl,
      }),
      createAdminNotification(env, {
        type: 'ticket_reply',
        title: `Balasan tiket ${found[0].ticketCode}`,
        message: `${user.name}: ${preview}`,
        linkUrl: '/admin/tiket',
        referenceId: ticketId,
      }),
    ]);

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, message: msg }, 201);
  });

  app.patch('/tickets/:id/close', async (c) => {
    const user = c.env?.user ?? null;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan login terlebih dahulu.' } }, 401);
    }

    const ticketId = c.req.param('id');
    const db = createDb(c.env.env.DB);
    const now = Math.floor(Date.now() / 1000);

    const updated = await db
      .update(supportTickets)
      .set({ status: 'closed', closedAt: now, unreadByUser: 0 })
      .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, user.id)))
      .returning();

    if (!updated[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Tiket tidak ditemukan.' } }, 404);
    }

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, ticket: updated[0] });
  });

  // ==========================================
  // Buyer In-App Notifications & Active Counters (Auth Required)
  // ==========================================
  app.get('/notifications', async (c) => {
    const user = c.env?.user ?? null;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan login terlebih dahulu.' } }, 401);
    }

    const env = c.env.env;
    if (!env?.DB) {
      return c.json({
        ok: true,
        notifications: [],
        unreadCount: 0,
        activeOrderCount: 0,
        openTicketCount: 0,
      });
    }

    await releaseExpiredOrders(env);
    const db = createDb(env.DB);

    const [{ notifications: list, unreadCount }, activeOrderRows, openTicketRows] =
      await Promise.all([
        listBuyerNotifications(env, user.id),
        db
          .select({ count: sql<number>`count(*)` })
          .from(orders)
          .where(and(eq(orders.userId, user.id), eq(orders.status, 'pending'))),
        db
          .select({ count: sql<number>`count(*)` })
          .from(supportTickets)
          .where(and(eq(supportTickets.userId, user.id), eq(supportTickets.status, 'open'))),
      ]);

    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      notifications: list,
      unreadCount,
      activeOrderCount: Number(activeOrderRows[0]?.count ?? 0),
      openTicketCount: Number(openTicketRows[0]?.count ?? 0),
    });
  });

  app.patch('/notifications/:id/read', async (c) => {
    const user = c.env?.user ?? null;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan login terlebih dahulu.' } }, 401);
    }

    const id = c.req.param('id');
    const db = createDb(c.env.env.DB);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.recipientScope, 'buyer'),
          eq(notifications.userId, user.id),
        ),
      );

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true });
  });

  app.post('/notifications/read-all', async (c) => {
    const user = c.env?.user ?? null;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan login terlebih dahulu.' } }, 401);
    }

    const db = createDb(c.env.env.DB);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.recipientScope, 'buyer'),
          eq(notifications.userId, user.id),
          eq(notifications.isRead, false),
        ),
      );

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true });
  });

  app.delete('/notifications/clear-read', async (c) => {
    const user = c.env?.user ?? null;
    if (!user) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Silakan login terlebih dahulu.' } }, 401);
    }

    const db = createDb(c.env.env.DB);
    await db
      .delete(notifications)
      .where(
        and(
          eq(notifications.recipientScope, 'buyer'),
          eq(notifications.userId, user.id),
          eq(notifications.isRead, true),
        ),
      );

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true });
  });

  // ==========================================
  // Lapis 2: Zero-Trust Admin Guard inside Hono
  // ==========================================
  app.use('/admin/*', async (c, next) => {
    const user = c.env?.user ?? null;
    const isAdmin = Boolean(c.env?.isAdmin && user?.role === 'admin' && user.emailVerified);

    if (!user) {
      return c.json(
        { error: { code: 'UNAUTHORIZED', message: 'Silakan masuk terlebih dahulu.' } },
        401,
      );
    }
    if (!isAdmin) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'Akses ditolak. Khusus admin.' } },
        403,
      );
    }

    await next();
  });

  app.get('/admin/ping', (c) => {
    return c.json({ ok: true, role: 'admin', email: c.env.user?.email });
  });

  app.get('/admin/dashboard', async (c) => {
    const env = c.env.env;
    await releaseExpiredOrders(env);
    const db = createDb(env.DB);

    const [paidStats] = await db
      .select({
        count: sql<number>`count(*)`,
        revenue: sql<number>`coalesce(sum(${orders.totalAmount}), 0)`,
      })
      .from(orders)
      .where(eq(orders.status, 'paid'));

    const [pendingStats] = await db
      .select({ count: sql<number>`count(*)` })
      .from(orders)
      .where(eq(orders.status, 'pending'));

    const allProducts = await db.select().from(products).orderBy(desc(products.createdAt));
    const stockCounts = await db
      .select({
        productId: productStocks.productId,
        count: sql<number>`count(*)`,
      })
      .from(productStocks)
      .where(eq(productStocks.status, 'available'))
      .groupBy(productStocks.productId);
    const stockMap = new Map(stockCounts.map((s) => [s.productId, Number(s.count)]));

    const lowStockProducts = allProducts
      .filter((p) => p.deliveryType === 'unique_stock' && (stockMap.get(p.id) ?? 0) <= 5)
      .map((p) => ({
        id: p.id,
        name: p.name,
        availableStock: stockMap.get(p.id) ?? 0,
      }));

    const recentOrders = await db
      .select({
        id: orders.id,
        invoiceCode: orders.invoiceCode,
        userEmail: orders.userEmail,
        totalAmount: orders.totalAmount,
        status: orders.status,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .orderBy(desc(orders.createdAt))
      .limit(10);

    const settings = await getAdminStoreSettings(env);

    return c.json({
      ok: true,
      stats: {
        totalRevenue: Number(paidStats?.revenue ?? 0),
        paidOrders: Number(paidStats?.count ?? 0),
        pendingOrders: Number(pendingStats?.count ?? 0),
        activeProducts: allProducts.filter((p) => p.isActive).length,
        totalProducts: allProducts.length,
      },
      lowStockProducts,
      recentOrders,
      readiness: {
        qrisConfigured: settings.qrisConfigured,
        payhookSecretConfigured: settings.payhookSecretConfigured,
        adminEmails: Array.from(getAdminEmailSet(env)),
      },
    });
  });

  // ---- Admin Audit Logs ----
  app.get('/admin/audit-logs', async (c) => {
    const env = c.env.env;
    const db = createDb(env.DB);
    const targetType = c.req.query('targetType')?.trim() ?? '';
    const allowedTargetTypes = ['product', 'product_stock', 'order', 'coupon', 'ticket', 'settings'];

    const rows =
      targetType && allowedTargetTypes.includes(targetType)
        ? await db
            .select()
            .from(auditLogs)
            .where(eq(auditLogs.targetType, targetType))
            .orderBy(desc(auditLogs.createdAt))
            .limit(200)
        : await db
            .select()
            .from(auditLogs)
            .orderBy(desc(auditLogs.createdAt))
            .limit(200);

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, logs: rows });
  });

  // ---- Admin Product Categories ----
  app.get('/admin/categories', async (c) => {
    const categories = await getProductCategories(c.env.env);
    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, categories });
  });

  app.put('/admin/categories', async (c) => {
    const env = c.env.env;
    const body = await c.req.json().catch(() => null);
    const parsed = updateCategoriesSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: parsed.error.issues[0]?.message ?? 'Daftar kategori tidak valid.',
          },
        },
        400,
      );
    }

    const categories = await saveProductCategories(env, parsed.data.categories);
    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'categories.update',
      targetType: 'settings',
      targetId: 'product_categories',
      meta: { count: categories.length, categories },
      ipAddress: getClientIp(c.req.raw),
    });

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, categories });
  });

  // ---- Admin Products ----
  app.get('/admin/products', async (c) => {
    const env = c.env.env;
    await releaseExpiredOrders(env);
    const db = createDb(env.DB);
    const rows = await db.select().from(products).orderBy(desc(products.createdAt));

    const [stats, paidSales] = await Promise.all([
      db
        .select({
          productId: productStocks.productId,
          status: productStocks.status,
          count: sql<number>`count(*)`,
        })
        .from(productStocks)
        .groupBy(productStocks.productId, productStocks.status),
      db
        .select({
          productId: orderItems.productId,
          sold: sql<number>`coalesce(sum(${orderItems.quantity}), 0)`,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(eq(orders.status, 'paid'))
        .groupBy(orderItems.productId),
    ]);

    const countMap = new Map<string, { available: number; reserved: number; sold: number }>();
    for (const s of stats) {
      const entry = countMap.get(s.productId) ?? { available: 0, reserved: 0, sold: 0 };
      if (s.status === 'available') entry.available = Number(s.count);
      if (s.status === 'reserved') entry.reserved = Number(s.count);
      if (s.status === 'sold') entry.sold = Number(s.count);
      countMap.set(s.productId, entry);
    }
    const realSoldMap = new Map(paidSales.map((s) => [s.productId, Number(s.sold)]));

    return c.json({
      ok: true,
      products: rows.map((p) => {
        const realSoldCount = realSoldMap.get(p.id) ?? 0;
        return {
          id: p.id,
          slug: p.slug,
          name: p.name,
          description: p.description,
          category: p.category,
          price: p.price,
          imageUrl: p.imageUrl,
          deliveryType: p.deliveryType,
          hasReusableContent: Boolean(p.reusableContentEncrypted),
          useManualSoldCount: p.useManualSoldCount,
          manualSoldCount: p.manualSoldCount,
          realSoldCount,
          soldCount: p.useManualSoldCount ? p.manualSoldCount : realSoldCount,
          isActive: p.isActive,
          stocks: countMap.get(p.id) ?? { available: 0, reserved: 0, sold: 0 },
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        };
      }),
    });
  });

  app.post('/admin/products', async (c) => {
    const env = c.env.env;
    const body = await c.req.json().catch(() => null);
    const parsed = createProductSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Input tidak valid.' } },
        400,
      );
    }

    const db = createDb(env.DB);
    const id = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const baseSlug = slugify(parsed.data.slug || parsed.data.name);
    const existingSlug = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.slug, baseSlug))
      .limit(1);
    const finalSlug = existingSlug.length > 0 ? `${baseSlug}-${id.slice(0, 6)}` : baseSlug;

    let encryptedReusable: string | null = null;
    if (parsed.data.deliveryType === 'reusable_link' && parsed.data.reusableContent) {
      encryptedReusable = await encryptSecret(parsed.data.reusableContent, env.ENCRYPTION_KEY);
    }

    await db.insert(products).values({
      id,
      slug: finalSlug,
      name: parsed.data.name,
      description: parsed.data.description,
      category: parsed.data.category,
      price: parsed.data.price,
      imageUrl: parsed.data.imageUrl || null,
      deliveryType: parsed.data.deliveryType,
      reusableContentEncrypted: encryptedReusable,
      useManualSoldCount: parsed.data.useManualSoldCount,
      manualSoldCount: parsed.data.manualSoldCount,
      isActive: parsed.data.isActive,
      createdAt: now,
      updatedAt: now,
    });

    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'product.create',
      targetType: 'product',
      targetId: id,
      meta: { name: parsed.data.name, price: parsed.data.price },
      ipAddress: getClientIp(c.req.raw),
    });

    return c.json({ ok: true, id, slug: finalSlug }, 201);
  });

  app.patch('/admin/products/:id', async (c) => {
    const env = c.env.env;
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = updateProductSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Input tidak valid.' } },
        400,
      );
    }

    const db = createDb(env.DB);
    const existing = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (!existing[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Produk tidak ditemukan.' } }, 404);
    }

    const updates: Partial<typeof products.$inferInsert> = {
      updatedAt: Math.floor(Date.now() / 1000),
    };
    if (parsed.data.name !== undefined) updates.name = parsed.data.name;
    if (parsed.data.slug !== undefined || parsed.data.name !== undefined) {
      const candidateSource = parsed.data.slug?.trim() || parsed.data.name || existing[0].name;
      const baseSlug = slugify(candidateSource);
      if (baseSlug && baseSlug !== existing[0].slug) {
        const conflict = await db
          .select({ id: products.id })
          .from(products)
          .where(and(eq(products.slug, baseSlug), ne(products.id, id)))
          .limit(1);
        updates.slug = conflict.length > 0 ? `${baseSlug}-${id.slice(0, 6)}` : baseSlug;
      }
    }
    if (parsed.data.description !== undefined) updates.description = parsed.data.description;
    if (parsed.data.category !== undefined) updates.category = parsed.data.category;
    if (parsed.data.price !== undefined) updates.price = parsed.data.price;
    if (parsed.data.imageUrl !== undefined) updates.imageUrl = parsed.data.imageUrl || null;
    if (parsed.data.deliveryType !== undefined) updates.deliveryType = parsed.data.deliveryType;
    if (parsed.data.useManualSoldCount !== undefined) {
      updates.useManualSoldCount = parsed.data.useManualSoldCount;
    }
    if (parsed.data.manualSoldCount !== undefined) {
      updates.manualSoldCount = parsed.data.manualSoldCount;
    }
    if (parsed.data.isActive !== undefined) updates.isActive = parsed.data.isActive;
    if (parsed.data.reusableContent !== undefined && parsed.data.reusableContent.length > 0) {
      updates.reusableContentEncrypted = await encryptSecret(
        parsed.data.reusableContent,
        env.ENCRYPTION_KEY,
      );
    }

    await db.update(products).set(updates).where(eq(products.id, id));

    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'product.update',
      targetType: 'product',
      targetId: id,
      meta: { fields: Object.keys(updates) },
      ipAddress: getClientIp(c.req.raw),
    });

    return c.json({ ok: true, slug: updates.slug ?? existing[0].slug });
  });

  app.delete('/admin/products/:id', async (c) => {
    const env = c.env.env;
    const id = c.req.param('id');
    const db = createDb(env.DB);

    const reserved = await db
      .select({ id: productStocks.id })
      .from(productStocks)
      .where(and(eq(productStocks.productId, id), eq(productStocks.status, 'reserved')))
      .limit(1);
    if (reserved.length > 0) {
      return c.json(
        { error: { code: 'CONFLICT', message: 'Produk sedang memiliki pesanan aktif (reserved). Nonaktifkan saja dulu.' } },
        409,
      );
    }

    await db.delete(products).where(eq(products.id, id));
    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'product.delete',
      targetType: 'product',
      targetId: id,
      ipAddress: getClientIp(c.req.raw),
    });

    return c.json({ ok: true });
  });

  app.get('/admin/products/:id/stocks', async (c) => {
    const env = c.env.env;
    const productId = c.req.param('id');
    await releaseExpiredOrders(env);
    const db = createDb(env.DB);

    const prod = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);
    if (!prod[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Produk tidak ditemukan.' } }, 404);
    }

    const rows = await db
      .select()
      .from(productStocks)
      .where(eq(productStocks.productId, productId))
      .orderBy(asc(productStocks.createdAt))
      .limit(500);

    const stocks = await Promise.all(
      rows.map(async (row) => {
        let content = '';
        let decryptionError = false;
        try {
          content = await decryptSecret(row.contentEncrypted, env.ENCRYPTION_KEY);
        } catch {
          content = '[Gagal dekripsi data stok]';
          decryptionError = true;
        }
        return {
          id: row.id,
          content,
          decryptionError,
          status: row.status as 'available' | 'reserved' | 'sold',
          reservedOrderId: row.reservedOrderId,
          reservedUntil: row.reservedUntil,
          soldAt: row.soldAt,
          createdAt: row.createdAt,
        };
      }),
    );

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, stocks });
  });

  app.post('/admin/products/:id/stocks', async (c) => {
    const env = c.env.env;
    const productId = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = addStocksSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Stok tidak valid.' } },
        400,
      );
    }

    const db = createDb(env.DB);
    const prod = await db.select().from(products).where(eq(products.id, productId)).limit(1);
    if (!prod[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Produk tidak ditemukan.' } }, 404);
    }

    const now = Math.floor(Date.now() / 1000);
    const rowsToInsert = await Promise.all(
      parsed.data.items.map(async (rawItem) => ({
        id: crypto.randomUUID(),
        productId,
        contentEncrypted: await encryptSecret(rawItem, env.ENCRYPTION_KEY),
        status: 'available' as const,
        reservedOrderId: null,
        reservedUntil: null,
        soldAt: null,
        createdAt: now,
      })),
    );

    const BATCH_SIZE = 50;
    for (let i = 0; i < rowsToInsert.length; i += BATCH_SIZE) {
      await db.insert(productStocks).values(rowsToInsert.slice(i, i + BATCH_SIZE));
    }

    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'stock.bulk_add',
      targetType: 'product',
      targetId: productId,
      meta: { count: parsed.data.items.length },
      ipAddress: getClientIp(c.req.raw),
    });

    return c.json({ ok: true, added: parsed.data.items.length }, 201);
  });

  app.patch('/admin/products/:id/stocks/:stockId', async (c) => {
    const env = c.env.env;
    const productId = c.req.param('id');
    const stockId = c.req.param('stockId');
    const body = await c.req.json().catch(() => null);
    const parsed = updateStockItemSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: parsed.error.issues[0]?.message ?? 'Isi stok tidak valid.',
          },
        },
        400,
      );
    }

    const db = createDb(env.DB);
    const existing = await db
      .select()
      .from(productStocks)
      .where(and(eq(productStocks.id, stockId), eq(productStocks.productId, productId)))
      .limit(1);

    if (!existing[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Item stok tidak ditemukan.' } }, 404);
    }

    const encrypted = await encryptSecret(parsed.data.content, env.ENCRYPTION_KEY);
    await db
      .update(productStocks)
      .set({ contentEncrypted: encrypted })
      .where(and(eq(productStocks.id, stockId), eq(productStocks.productId, productId)));

    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'stock.update',
      targetType: 'product_stock',
      targetId: stockId,
      meta: { productId, status: existing[0].status },
      ipAddress: getClientIp(c.req.raw),
    });

    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      stock: {
        id: existing[0].id,
        content: parsed.data.content,
        decryptionError: false,
        status: existing[0].status as 'available' | 'reserved' | 'sold',
        reservedOrderId: existing[0].reservedOrderId,
        reservedUntil: existing[0].reservedUntil,
        soldAt: existing[0].soldAt,
        createdAt: existing[0].createdAt,
      },
    });
  });

  app.delete('/admin/products/:id/stocks/:stockId', async (c) => {
    const env = c.env.env;
    const productId = c.req.param('id');
    const stockId = c.req.param('stockId');
    const db = createDb(env.DB);

    const existing = await db
      .select({ id: productStocks.id, status: productStocks.status })
      .from(productStocks)
      .where(and(eq(productStocks.id, stockId), eq(productStocks.productId, productId)))
      .limit(1);

    if (!existing[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Item stok tidak ditemukan.' } }, 404);
    }

    if (existing[0].status !== 'available') {
      return c.json(
        {
          error: {
            code: 'CONFLICT',
            message: 'Hanya item berstatus Tersedia yang dapat dihapus.',
          },
        },
        409,
      );
    }

    const deleted = await db
      .delete(productStocks)
      .where(
        and(
          eq(productStocks.id, stockId),
          eq(productStocks.productId, productId),
          eq(productStocks.status, 'available'),
        ),
      )
      .returning({ id: productStocks.id });

    if (deleted.length === 0) {
      return c.json(
        {
          error: {
            code: 'CONFLICT',
            message: 'Status item stok berubah sebelum dihapus. Muat ulang daftar stok.',
          },
        },
        409,
      );
    }

    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'stock.delete',
      targetType: 'product_stock',
      targetId: stockId,
      meta: { productId },
      ipAddress: getClientIp(c.req.raw),
    });

    return c.json({ ok: true });
  });

  // ---- Admin Orders ----
  app.get('/admin/orders', async (c) => {
    const env = c.env.env;
    await releaseExpiredOrders(env);
    const db = createDb(env.DB);
    const statusFilter = c.req.query('status');

    const rows = statusFilter && ['pending', 'paid', 'expired', 'cancelled'].includes(statusFilter)
      ? await db
          .select()
          .from(orders)
          .where(eq(orders.status, statusFilter))
          .orderBy(desc(orders.createdAt))
          .limit(100)
      : await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(100);

    const orderIds = rows.map((o) => o.id);
    const allItems =
      orderIds.length > 0
        ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds))
        : [];
    const itemsByOrder = new Map<string, typeof allItems>();
    for (const it of allItems) {
      const arr = itemsByOrder.get(it.orderId) ?? [];
      arr.push(it);
      itemsByOrder.set(it.orderId, arr);
    }

    return c.json({
      ok: true,
      orders: rows.map((o) => ({
        id: o.id,
        invoiceCode: o.invoiceCode,
        userId: o.userId,
        userEmail: o.userEmail,
        userName: o.userName,
        status: o.status,
        subtotal: o.subtotal,
        discountAmount: o.discountAmount,
        uniqueCode: o.uniqueCode,
        totalAmount: o.totalAmount,
        couponCode: o.couponCode,
        paymentMethod: o.paymentMethod,
        paidAt: o.paidAt,
        expiresAt: o.expiresAt,
        confirmedBy: o.confirmedBy,
        createdAt: o.createdAt,
        items: itemsByOrder.get(o.id) ?? [],
      })),
    });
  });

  app.post('/admin/orders/:id/confirm', async (c) => {
    const env = c.env.env;
    const id = c.req.param('id');
    try {
      const result = await confirmOrderPaid(env, id, `admin:${c.env.user!.email}`);
      await recordAuditLog(env, {
        actorEmail: c.env.user!.email,
        action: 'order.manual_confirm',
        targetType: 'order',
        targetId: id,
        meta: { invoiceCode: result.invoiceCode, alreadyPaid: result.alreadyPaid },
        ipAddress: getClientIp(c.req.raw),
      });
      return c.json({ ok: true, ...result });
    } catch (err) {
      return c.json(
        { error: { code: 'CONFIRM_FAILED', message: err instanceof Error ? err.message : 'Gagal konfirmasi.' } },
        400,
      );
    }
  });

  app.post('/admin/orders/:id/cancel', async (c) => {
    const env = c.env.env;
    const id = c.req.param('id');

    const res = await cancelPendingOrder(env, id);
    if (!res.cancelled) {
      if (res.reason === 'not_found') {
        return c.json({ error: { code: 'NOT_FOUND', message: 'Pesanan tidak ditemukan.' } }, 404);
      }
      return c.json({ error: { code: 'INVALID_STATE', message: 'Hanya pesanan pending yang bisa dibatalkan.' } }, 400);
    }

    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'order.cancel',
      targetType: 'order',
      targetId: id,
      meta: { invoiceCode: res.invoiceCode },
      ipAddress: getClientIp(c.req.raw),
    });

    return c.json({ ok: true });
  });

  // ---- Admin Coupons ----
  app.get('/admin/coupons', async (c) => {
    const db = createDb(c.env.env.DB);
    const rows = await db.select().from(coupons).orderBy(desc(coupons.createdAt));
    return c.json({ ok: true, coupons: rows });
  });

  app.post('/admin/coupons', async (c) => {
    const env = c.env.env;
    const body = await c.req.json().catch(() => null);
    const parsed = createCouponSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Kupon tidak valid.' } },
        400,
      );
    }
    if (parsed.data.discountType === 'percent' && parsed.data.discountValue > 99) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Diskon persen maksimal 99%.' } }, 400);
    }

    const db = createDb(env.DB);
    const id = crypto.randomUUID();
    try {
      await db.insert(coupons).values({
        id,
        code: parsed.data.code,
        discountType: parsed.data.discountType,
        discountValue: parsed.data.discountValue,
        minPurchase: parsed.data.minPurchase,
        maxDiscount: parsed.data.maxDiscount ?? null,
        maxUses: parsed.data.maxUses ?? null,
        usedCount: 0,
        expiresAt: parsed.data.expiresAt ?? null,
        isActive: parsed.data.isActive,
        createdAt: Math.floor(Date.now() / 1000),
      });
    } catch {
      return c.json({ error: { code: 'DUPLICATE', message: 'Kode kupon sudah digunakan.' } }, 409);
    }

    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'coupon.create',
      targetType: 'coupon',
      targetId: id,
      meta: { code: parsed.data.code },
      ipAddress: getClientIp(c.req.raw),
    });

    return c.json({ ok: true, id }, 201);
  });

  app.patch('/admin/coupons/:id', async (c) => {
    const env = c.env.env;
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = toggleCouponSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Status isActive wajib boolean.' } },
        400,
      );
    }
    const db = createDb(env.DB);
    const updated = await db
      .update(coupons)
      .set({ isActive: parsed.data.isActive })
      .where(eq(coupons.id, id))
      .returning({ id: coupons.id });
    if (updated.length === 0) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Kupon tidak ditemukan.' } }, 404);
    }
    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'coupon.toggle',
      targetType: 'coupon',
      targetId: id,
      meta: { isActive: parsed.data.isActive },
      ipAddress: getClientIp(c.req.raw),
    });
    return c.json({ ok: true });
  });

  app.delete('/admin/coupons/:id', async (c) => {
    const env = c.env.env;
    const id = c.req.param('id');
    const db = createDb(env.DB);
    const deleted = await db
      .delete(coupons)
      .where(eq(coupons.id, id))
      .returning({ id: coupons.id });
    if (deleted.length === 0) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Kupon tidak ditemukan.' } }, 404);
    }
    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'coupon.delete',
      targetType: 'coupon',
      targetId: id,
      ipAddress: getClientIp(c.req.raw),
    });
    return c.json({ ok: true });
  });

  // ---- Admin Webhooks ----
  app.get('/admin/webhooks', async (c) => {
    const env = c.env.env;
    await pruneExpiredOperationalData(env);
    const db = createDb(env.DB);
    const logs = await db
      .select()
      .from(webhookLogs)
      .orderBy(desc(webhookLogs.createdAt))
      .limit(50);

    const secret = await getEffectivePayhookSecret(env);
    const appUrl = (env.APP_URL || new URL(c.req.url).origin).replace(/\/+$/, '');

    return c.json({
      ok: true,
      webhookUrl: `${appUrl}/api/webhooks/payhook`,
      secretConfigured: secret.length >= 16,
      logs,
    });
  });

  app.post('/admin/webhooks/test', async (c) => {
    const env = c.env.env;
    const secret = await getEffectivePayhookSecret(env);
    if (!secret) {
      return c.json(
        { error: { code: 'NOT_CONFIGURED', message: 'PAYHOOK_WEBHOOK_SECRET belum diatur.' } },
        400,
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const testPayload = JSON.stringify({
      event: 'webhook.test',
      event_id: `test-${crypto.randomUUID()}`,
      app: 'dana_bisnis',
      message: 'Uji koneksi Payhook HMAC-SHA256 dari Panel Admin',
      timestamp: now,
    });
    const sig = await signHmacSha256Hex(`${now}.${testPayload}`, secret);

    const internalReq = new Request(`${env.APP_URL || 'https://aevin.local'}/api/webhooks/payhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Payhook-Timestamp': String(now),
        'X-Payhook-Signature': `sha256=${sig}`,
      },
      body: testPayload,
    });

    const resp = await app.fetch(internalReq, c.env);
    const data = await resp.json();
    return c.json({ ok: resp.ok, status: resp.status, result: data });
  });

  // ---- Admin Settings ----
  app.get('/admin/settings', async (c) => {
    const env = c.env.env;
    const settings = await getAdminStoreSettings(env);
    return c.json({
      ok: true,
      settings,
      adminEmails: Array.from(getAdminEmailSet(env)),
      appUrl: env.APP_URL,
    });
  });

  app.put('/admin/settings', async (c) => {
    const env = c.env.env;
    const body = await c.req.json().catch(() => null);
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Pengaturan tidak valid.' } },
        400,
      );
    }

    const data = parsed.data;
    const updatedKeys: string[] = [];

    if (data.qrisStaticPayload !== undefined && data.qrisStaticPayload.length > 0) {
      const check = validateStaticQris(data.qrisStaticPayload);
      if (!check.valid) {
        return c.json(
          { error: { code: 'INVALID_QRIS', message: check.error ?? 'Payload QRIS statis tidak valid.' } },
          400,
        );
      }
      await upsertSetting(env, 'qris_static_payload', data.qrisStaticPayload);
      updatedKeys.push('qris_static_payload');
    }

    if (data.payhookWebhookSecret && data.payhookWebhookSecret.length >= 16) {
      await upsertSetting(env, 'payhook_webhook_secret', data.payhookWebhookSecret);
      updatedKeys.push('payhook_webhook_secret');
    }

    if (data.storeName !== undefined) {
      await upsertSetting(env, 'store_name', data.storeName);
      updatedKeys.push('store_name');
    }
    if (data.tagline !== undefined) {
      await upsertSetting(env, 'tagline', data.tagline);
      updatedKeys.push('tagline');
    }
    if (data.supportEmail !== undefined) {
      await upsertSetting(env, 'support_email', data.supportEmail);
      updatedKeys.push('support_email');
    }
    if (data.supportWhatsapp !== undefined) {
      await upsertSetting(env, 'support_whatsapp', data.supportWhatsapp);
      updatedKeys.push('support_whatsapp');
    }
    if (data.cloudinaryCloudName !== undefined) {
      await upsertSetting(env, 'cloudinary_cloud_name', data.cloudinaryCloudName);
      updatedKeys.push('cloudinary_cloud_name');
    }
    if (data.cloudinaryUploadPreset !== undefined) {
      await upsertSetting(env, 'cloudinary_upload_preset', data.cloudinaryUploadPreset);
      updatedKeys.push('cloudinary_upload_preset');
    }
    if (data.telegramBotToken && data.telegramBotToken.length >= 20) {
      await upsertSetting(env, 'telegram_bot_token', data.telegramBotToken);
      await upsertSetting(env, 'telegram_webhook_active', 'false');
      updatedKeys.push('telegram_bot_token');
    }
    if (data.telegramChatIds !== undefined) {
      await upsertSetting(env, 'telegram_chat_ids', data.telegramChatIds);
      updatedKeys.push('telegram_chat_ids');
    }
    if (data.telegramAdminUserIds !== undefined) {
      await upsertSetting(env, 'telegram_admin_user_ids', data.telegramAdminUserIds);
      updatedKeys.push('telegram_admin_user_ids');
    }

    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'settings.update',
      targetType: 'settings',
      meta: { updatedKeys },
      ipAddress: getClientIp(c.req.raw),
    });

    const settings = await getAdminStoreSettings(env);
    return c.json({ ok: true, settings });
  });

  app.post('/admin/telegram/connect', async (c) => {
    const env = c.env.env;
    const appUrl = (env.APP_URL || new URL(c.req.url).origin).replace(/\/+$/, '');
    const res = await registerTelegramWebhook(env, appUrl);
    if (!res.ok) {
      return c.json(
        { error: { code: 'TELEGRAM_WEBHOOK_FAILED', message: res.error ?? 'Gagal menghubungkan webhook Telegram.' } },
        400,
      );
    }
    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: 'telegram.webhook_connect',
      targetType: 'settings',
      meta: { webhookUrl: res.webhookUrl },
      ipAddress: getClientIp(c.req.raw),
    });
    const settings = await getAdminStoreSettings(env);
    return c.json({ ok: true, webhookUrl: res.webhookUrl, settings });
  });

  app.post('/admin/telegram/test', async (c) => {
    const env = c.env.env;
    const res = await sendTelegramTestMessage(env);
    if (!res.ok) {
      return c.json(
        { error: { code: 'TELEGRAM_TEST_FAILED', message: res.error ?? 'Gagal mengirim pesan tes Telegram.' } },
        400,
      );
    }
    return c.json({ ok: true, sentCount: res.sentCount });
  });

  // ---- Admin Support Tickets ----
  app.get('/admin/tickets', async (c) => {
    const env = c.env.env;
    const db = createDb(env.DB);
    const statusFilter = c.req.query('status')?.trim() ?? '';

    const rows =
      statusFilter === 'open' || statusFilter === 'closed'
        ? await db
            .select()
            .from(supportTickets)
            .where(eq(supportTickets.status, statusFilter))
            .orderBy(desc(supportTickets.lastMessageAt))
            .limit(100)
        : await db
            .select()
            .from(supportTickets)
            .orderBy(desc(supportTickets.lastMessageAt))
            .limit(100);

    const [openStats] = await db
      .select({
        openCount: sql<number>`count(*)`,
        unreadTotal: sql<number>`coalesce(sum(${supportTickets.unreadByAdmin}), 0)`,
      })
      .from(supportTickets)
      .where(eq(supportTickets.status, 'open'));

    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      tickets: rows,
      openCount: Number(openStats?.openCount ?? 0),
      unreadTotal: Number(openStats?.unreadTotal ?? 0),
    });
  });

  app.get('/admin/tickets/:id/messages', async (c) => {
    const ticketId = c.req.param('id');
    const db = createDb(c.env.env.DB);
    const found = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.id, ticketId))
      .limit(1);
    if (!found[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Tiket tidak ditemukan.' } }, 404);
    }

    if (found[0].unreadByAdmin > 0) {
      await db
        .update(supportTickets)
        .set({ unreadByAdmin: 0 })
        .where(eq(supportTickets.id, ticketId));
      found[0].unreadByAdmin = 0;
    }

    const messages = await db
      .select()
      .from(supportMessages)
      .where(eq(supportMessages.ticketId, ticketId))
      .orderBy(asc(supportMessages.createdAt))
      .limit(200);

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, ticket: found[0], messages });
  });

  app.post('/admin/tickets/:id/messages', async (c) => {
    const ticketId = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = createTicketMessageSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Pesan tidak valid.' } },
        400,
      );
    }

    const db = createDb(c.env.env.DB);
    const found = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.id, ticketId))
      .limit(1);
    if (!found[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Tiket tidak ditemukan.' } }, 404);
    }
    if (found[0].status !== 'open') {
      return c.json(
        { error: { code: 'TICKET_CLOSED', message: 'Buka kembali tiket terlebih dahulu untuk mengirim balasan.' } },
        409,
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const adminUser = c.env.user!;
    const msg = {
      id: crypto.randomUUID(),
      ticketId,
      senderRole: 'admin' as const,
      senderName: adminUser.name || 'Admin',
      senderEmail: adminUser.email,
      message: parsed.data.message,
      imageUrl: parsed.data.imageUrl ?? null,
      createdAt: now,
    };

    const cleanText = parsed.data.message.replace(/\s+/g, ' ').trim();
    const preview = parsed.data.imageUrl
      ? (cleanText ? `[Gambar] ${cleanText}` : '[Gambar]').slice(0, 120)
      : cleanText.slice(0, 120);
    await db.insert(supportMessages).values(msg);
    await db
      .update(supportTickets)
      .set({
        lastMessagePreview: preview,
        lastMessageAt: now,
        unreadByAdmin: 0,
        unreadByUser: sql`${supportTickets.unreadByUser} + 1`,
      })
      .where(eq(supportTickets.id, ticketId));

    await createBuyerNotification(c.env.env, {
      userId: found[0].userId,
      type: 'ticket_reply',
      title: `Balasan admin (${found[0].ticketCode})`,
      message: preview,
      linkUrl: '/pesanan',
      referenceId: ticketId,
    });

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, message: msg }, 201);
  });

  app.patch('/admin/tickets/:id/status', async (c) => {
    const env = c.env.env;
    const ticketId = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = updateTicketStatusSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Status tiket harus open atau closed.' } },
        400,
      );
    }

    const db = createDb(env.DB);
    const now = Math.floor(Date.now() / 1000);
    const updated = await db
      .update(supportTickets)
      .set({
        status: parsed.data.status,
        closedAt: parsed.data.status === 'closed' ? now : null,
        unreadByAdmin: 0,
      })
      .where(eq(supportTickets.id, ticketId))
      .returning();

    if (!updated[0]) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Tiket tidak ditemukan.' } }, 404);
    }

    if (parsed.data.status === 'closed') {
      await createBuyerNotification(env, {
        userId: updated[0].userId,
        type: 'ticket_closed',
        title: `Tiket ${updated[0].ticketCode} selesai`,
        message: `Tiket "${updated[0].subject}" telah ditandai selesai oleh admin.`,
        linkUrl: '/pesanan',
        referenceId: ticketId,
      });
    }

    await recordAuditLog(env, {
      actorEmail: c.env.user!.email,
      action: `ticket.${parsed.data.status === 'closed' ? 'close' : 'reopen'}`,
      targetType: 'ticket',
      targetId: ticketId,
      meta: { ticketCode: updated[0].ticketCode },
      ipAddress: getClientIp(c.req.raw),
    });

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, ticket: updated[0] });
  });

  // ==========================================
  // Admin In-App Notifications & Active Counters
  // ==========================================
  app.get('/admin/notifications', async (c) => {
    const env = c.env.env;
    if (!env?.DB) {
      return c.json({
        ok: true,
        notifications: [],
        unreadCount: 0,
        pendingOrderCount: 0,
        unreadTicketCount: 0,
      });
    }

    await releaseExpiredOrders(env);
    const db = createDb(env.DB);

    const [{ notifications: list, unreadCount }, pendingRows, ticketRows] = await Promise.all([
      listAdminNotifications(env),
      db
        .select({ count: sql<number>`count(*)` })
        .from(orders)
        .where(eq(orders.status, 'pending')),
      db
        .select({
          totalUnread: sql<number>`coalesce(sum(${supportTickets.unreadByAdmin}), 0)`,
        })
        .from(supportTickets)
        .where(eq(supportTickets.status, 'open')),
    ]);

    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      notifications: list,
      unreadCount,
      pendingOrderCount: Number(pendingRows[0]?.count ?? 0),
      unreadTicketCount: Number(ticketRows[0]?.totalUnread ?? 0),
    });
  });

  app.patch('/admin/notifications/:id/read', async (c) => {
    const id = c.req.param('id');
    const db = createDb(c.env.env.DB);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.recipientScope, 'admin')));

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true });
  });

  app.post('/admin/notifications/read-all', async (c) => {
    const db = createDb(c.env.env.DB);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.recipientScope, 'admin'), eq(notifications.isRead, false)));

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true });
  });

  app.delete('/admin/notifications/clear-read', async (c) => {
    const db = createDb(c.env.env.DB);
    await db
      .delete(notifications)
      .where(and(eq(notifications.recipientScope, 'admin'), eq(notifications.isRead, true)));

    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true });
  });

  app.notFound((c) => {
    return c.json(
      { error: { code: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.' } },
      404,
    );
  });

  app.onError((err, c) => {
    console.error('[API Error]', err);
    return c.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan pada server.' } },
      500,
    );
  });

  return app;
}

export const apiApp = createApiApp();
