import { and, desc, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import { createDb } from '../db';
import {
  coupons,
  orderDeliveries,
  orderItems,
  orders,
  products,
  productStocks,
} from '../db/schema';
import type { CloudflareEnv, SessionUser } from '../types';
import { decryptSecret } from './crypto';
import { createAdminNotification, createBuyerNotification } from './notifications';
import { buildDynamicQris, renderQrisSvg } from './qris';
import { pruneExpiredOperationalData } from './rate-limit';
import { getStaticQrisPayload } from './settings';

const ORDER_TTL_SECONDS = 10 * 60; // 10 minutes QRIS expiry
const MAX_ACTIVE_PENDING_ORDERS_PER_USER = 3;
const MAX_QTY_PER_PRODUCT = 20;

function generateInvoiceCode(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  const suffix = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `TH-${y}${m}${d}-${suffix}`;
}

/**
 * Release expired pending orders and return their reserved stocks back to 'available'.
 */
export async function releaseExpiredOrders(env: CloudflareEnv): Promise<void> {
  await pruneExpiredOperationalData(env);
  const now = Math.floor(Date.now() / 1000);
  const db = createDb(env.DB);

  const expired = await db
    .select({ id: orders.id, userId: orders.userId, invoiceCode: orders.invoiceCode })
    .from(orders)
    .where(and(eq(orders.status, 'pending'), lte(orders.expiresAt, now)));

  if (expired.length === 0) return;

  const ids = expired.map((o) => o.id);
  await db
    .update(orders)
    .set({ status: 'expired' })
    .where(and(inArray(orders.id, ids), eq(orders.status, 'pending')));

  await db
    .update(productStocks)
    .set({
      status: 'available',
      reservedOrderId: null,
      reservedUntil: null,
    })
    .where(and(inArray(productStocks.reservedOrderId, ids), eq(productStocks.status, 'reserved')));

  for (const ord of expired) {
    await createBuyerNotification(env, {
      userId: ord.userId,
      type: 'order_expired',
      title: `Pesanan ${ord.invoiceCode} kedaluwarsa`,
      message: 'Batas waktu pembayaran QRIS telah habis. Buat pesanan baru jika masih berminat.',
      linkUrl: '/pesanan',
      referenceId: ord.invoiceCode,
    });
  }
}

export async function evaluateCoupon(
  env: CloudflareEnv,
  rawCode: string,
  subtotal: number,
): Promise<{
  valid: boolean;
  code?: string;
  discountAmount: number;
  message?: string;
}> {
  const code = rawCode.trim().toUpperCase();
  if (!code) return { valid: false, discountAmount: 0, message: 'Kode kupon kosong.' };

  const db = createDb(env.DB);
  const rows = await db.select().from(coupons).where(eq(coupons.code, code)).limit(1);
  const coupon = rows[0];
  const now = Math.floor(Date.now() / 1000);

  if (!coupon || !coupon.isActive) {
    return { valid: false, discountAmount: 0, message: 'Kupon tidak ditemukan atau nonaktif.' };
  }
  if (coupon.expiresAt && coupon.expiresAt <= now) {
    return { valid: false, discountAmount: 0, message: 'Kupon sudah kedaluwarsa.' };
  }
  if (coupon.maxUses !== null) {
    const [pendingRow] = await db
      .select({ count: sql<number>`count(*)` })
      .from(orders)
      .where(
        and(
          eq(orders.couponCode, coupon.code),
          eq(orders.status, 'pending'),
          gt(orders.expiresAt, now),
        ),
      );
    const pendingUses = Number(pendingRow?.count ?? 0);
    if (coupon.usedCount + pendingUses >= coupon.maxUses) {
      return { valid: false, discountAmount: 0, message: 'Kuota kupon sudah habis.' };
    }
  }
  if (subtotal < coupon.minPurchase) {
    return {
      valid: false,
      discountAmount: 0,
      message: `Minimal belanja Rp ${coupon.minPurchase.toLocaleString('id-ID')} untuk kupon ini.`,
    };
  }

  let discount = 0;
  if (coupon.discountType === 'percent') {
    discount = Math.floor((subtotal * Math.min(coupon.discountValue, 100)) / 100);
    if (coupon.maxDiscount !== null && discount > coupon.maxDiscount) {
      discount = coupon.maxDiscount;
    }
  } else {
    discount = coupon.discountValue;
  }

  // Keep minimum payable amount >= Rp 1.000 so QRIS payment stays valid
  discount = Math.max(0, Math.min(discount, Math.max(0, subtotal - 1000)));

  return {
    valid: true,
    code: coupon.code,
    discountAmount: discount,
  };
}

/**
 * Pick a random 3-digit unique code (1..999) so that `baseTotal + uniqueCode`
 * does not collide with any currently active pending order (crucial for DANA Bisnis Payhook matching).
 */
async function allocateUniqueAmount(env: CloudflareEnv, baseTotal: number): Promise<{
  uniqueCode: number;
  totalAmount: number;
}> {
  const db = createDb(env.DB);
  const now = Math.floor(Date.now() / 1000);
  const activePending = await db
    .select({ totalAmount: orders.totalAmount })
    .from(orders)
    .where(and(eq(orders.status, 'pending'), gt(orders.expiresAt, now)));

  const usedTotals = new Set(activePending.map((o) => o.totalAmount));
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const rand = crypto.getRandomValues(new Uint16Array(1))[0];
    const code = (rand % 999) + 1;
    const candidate = baseTotal + code;
    if (!usedTotals.has(candidate)) {
      return { uniqueCode: code, totalAmount: candidate };
    }
  }
  for (let code = 1; code <= 999; code += 1) {
    if (!usedTotals.has(baseTotal + code)) {
      return { uniqueCode: code, totalAmount: baseTotal + code };
    }
  }
  throw new Error('Terlalu banyak transaksi aktif bersamaan. Silakan coba lagi sebentar.');
}

export async function createCheckoutOrder(
  env: CloudflareEnv,
  user: SessionUser,
  cartItems: Array<{ productId: string; quantity: number }>,
  couponCode?: string | null,
) {
  await releaseExpiredOrders(env);

  const staticQris = await getStaticQrisPayload(env);
  if (!staticQris) {
    throw new Error('Pembayaran QRIS belum dikonfigurasi oleh admin toko.');
  }

  const db = createDb(env.DB);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + ORDER_TTL_SECONDS;

  // Prevent inventory-hoarding DoS & unique-code exhaustion by capping active pending orders per user
  const [activeUserPending] = await db
    .select({ count: sql<number>`count(*)` })
    .from(orders)
    .where(
      and(
        eq(orders.userId, user.id),
        eq(orders.status, 'pending'),
        gt(orders.expiresAt, now),
      ),
    );
  if (Number(activeUserPending?.count ?? 0) >= MAX_ACTIVE_PENDING_ORDERS_PER_USER) {
    throw new Error(
      `Anda masih memiliki ${MAX_ACTIVE_PENDING_ORDERS_PER_USER} pesanan menunggu pembayaran. Selesaikan atau batalkan terlebih dahulu.`,
    );
  }

  // Deduplicate cart items by productId and enforce per-product quantity ceiling
  const qtyByProduct = new Map<string, number>();
  for (const item of cartItems) {
    const nextQty = (qtyByProduct.get(item.productId) ?? 0) + item.quantity;
    if (nextQty > MAX_QTY_PER_PRODUCT) {
      throw new Error(`Maksimal ${MAX_QTY_PER_PRODUCT} unit per produk dalam satu pesanan.`);
    }
    qtyByProduct.set(item.productId, nextQty);
  }
  const productIds = Array.from(qtyByProduct.keys());
  const dbProducts = await db
    .select()
    .from(products)
    .where(and(inArray(products.id, productIds), eq(products.isActive, true)));

  if (dbProducts.length !== productIds.length) {
    throw new Error('Sebagian produk tidak ditemukan atau sedang nonaktif.');
  }

  let subtotal = 0;
  for (const p of dbProducts) {
    const qty = qtyByProduct.get(p.id) ?? 0;
    if (qty <= 0) throw new Error('Jumlah produk tidak valid.');
    if (p.deliveryType === 'reusable_link' && !p.reusableContentEncrypted) {
      throw new Error(`Konten digital produk "${p.name}" belum diisi admin.`);
    }
    subtotal += p.price * qty;
  }

  let appliedCouponCode: string | null = null;
  let discountAmount = 0;
  if (couponCode && couponCode.trim()) {
    const evalRes = await evaluateCoupon(env, couponCode, subtotal);
    if (!evalRes.valid) {
      throw new Error(evalRes.message ?? 'Kupon tidak valid.');
    }
    appliedCouponCode = evalRes.code ?? null;
    discountAmount = evalRes.discountAmount;
  }

  const baseTotal = Math.max(1000, subtotal - discountAmount);
  const { uniqueCode, totalAmount } = await allocateUniqueAmount(env, baseTotal);
  const dynamicQris = buildDynamicQris(staticQris, totalAmount);

  const orderId = crypto.randomUUID();
  const invoiceCode = generateInvoiceCode();

  // Atomically reserve unique stocks before creating the order
  const reservedStockIds: string[] = [];
  try {
    for (const p of dbProducts) {
      if (p.deliveryType !== 'unique_stock') continue;
      const needed = qtyByProduct.get(p.id) ?? 0;
      const candidates = await db
        .select({ id: productStocks.id })
        .from(productStocks)
        .where(and(eq(productStocks.productId, p.id), eq(productStocks.status, 'available')))
        .limit(needed + 10);

      let claimedForProduct = 0;
      for (const cand of candidates) {
        if (claimedForProduct >= needed) break;
        const res = await env.DB.prepare(
          `UPDATE product_stocks
           SET status = 'reserved', reserved_order_id = ?, reserved_until = ?
           WHERE id = ? AND status = 'available'`,
        )
          .bind(orderId, expiresAt, cand.id)
          .run();

        if ((res.meta?.changes ?? 0) === 1) {
          reservedStockIds.push(cand.id);
          claimedForProduct += 1;
        }
      }

      if (claimedForProduct < needed) {
        throw new Error(`Stok "${p.name}" tidak mencukupi (tersisa ${claimedForProduct}).`);
      }
    }

    await db.insert(orders).values({
      id: orderId,
      invoiceCode,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      status: 'pending',
      subtotal,
      discountAmount,
      uniqueCode,
      totalAmount,
      couponCode: appliedCouponCode,
      qrisPayload: dynamicQris,
      paymentMethod: 'qris_dana',
      paidAt: null,
      expiresAt,
      confirmedBy: null,
      createdAt: now,
    });

    for (const p of dbProducts) {
      await db.insert(orderItems).values({
        id: crypto.randomUUID(),
        orderId,
        productId: p.id,
        productName: p.name,
        unitPrice: p.price,
        quantity: qtyByProduct.get(p.id) ?? 1,
        deliveryType: p.deliveryType,
      });
    }
  } catch (err) {
    // Rollback any reserved stocks if order creation failed
    if (reservedStockIds.length > 0) {
      await db
        .update(productStocks)
        .set({ status: 'available', reservedOrderId: null, reservedUntil: null })
        .where(
          and(
            inArray(productStocks.id, reservedStockIds),
            eq(productStocks.reservedOrderId, orderId),
          ),
        );
    }
    throw err;
  }

  const qrisSvg = await renderQrisSvg(dynamicQris);

  const formattedTotal = `Rp ${totalAmount.toLocaleString('id-ID')}`;
  await Promise.all([
    createBuyerNotification(env, {
      userId: user.id,
      type: 'order_created',
      title: `Pesanan ${invoiceCode} menunggu pembayaran`,
      message: `Total bayar QRIS ${formattedTotal}. Selesaikan sebelum batas waktu 10 menit.`,
      linkUrl: '/pesanan',
      referenceId: invoiceCode,
    }),
    createAdminNotification(env, {
      type: 'order_created',
      title: `Pesanan baru ${invoiceCode}`,
      message: `${user.name} membuat pesanan senilai ${formattedTotal}.`,
      linkUrl: '/admin/pesanan',
      referenceId: invoiceCode,
    }),
  ]);

  return {
    id: orderId,
    invoiceCode,
    status: 'pending' as const,
    subtotal,
    discountAmount,
    uniqueCode,
    totalAmount,
    couponCode: appliedCouponCode,
    qrisPayload: dynamicQris,
    qrisSvg,
    expiresAt,
    createdAt: now,
  };
}

/**
 * Atomically cancel a 'pending' order and release its reserved stock.
 * Safe against race conditions with concurrent Payhook / Admin confirmation.
 */
export async function cancelPendingOrder(
  env: CloudflareEnv,
  orderId: string,
  ownerUserId?: string,
): Promise<
  | { cancelled: true; invoiceCode: string }
  | { cancelled: false; reason: 'not_found' | 'invalid_state'; invoiceCode?: string; currentStatus?: string }
> {
  const db = createDb(env.DB);
  const existingRows = await db
    .select({
      id: orders.id,
      invoiceCode: orders.invoiceCode,
      status: orders.status,
      userId: orders.userId,
    })
    .from(orders)
    .where(ownerUserId ? and(eq(orders.id, orderId), eq(orders.userId, ownerUserId)) : eq(orders.id, orderId))
    .limit(1);

  const ord = existingRows[0];
  if (!ord) {
    return { cancelled: false, reason: 'not_found' };
  }
  if (ord.status !== 'pending') {
    return {
      cancelled: false,
      reason: 'invalid_state',
      invoiceCode: ord.invoiceCode,
      currentStatus: ord.status,
    };
  }

  const transition = ownerUserId
    ? await env.DB.prepare(
        `UPDATE orders SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'pending'`,
      )
        .bind(ord.id, ownerUserId)
        .run()
    : await env.DB.prepare(
        `UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'`,
      )
        .bind(ord.id)
        .run();

  if ((transition.meta?.changes ?? 0) !== 1) {
    return {
      cancelled: false,
      reason: 'invalid_state',
      invoiceCode: ord.invoiceCode,
      currentStatus: 'changed',
    };
  }

  await db
    .update(productStocks)
    .set({ status: 'available', reservedOrderId: null, reservedUntil: null })
    .where(and(eq(productStocks.reservedOrderId, ord.id), eq(productStocks.status, 'reserved')));

  await createBuyerNotification(env, {
    userId: ord.userId,
    type: 'order_cancelled',
    title: `Pesanan ${ord.invoiceCode} dibatalkan`,
    message: ownerUserId
      ? 'Anda telah membatalkan pesanan ini.'
      : 'Pesanan dibatalkan oleh admin toko.',
    linkUrl: '/pesanan',
    referenceId: ord.invoiceCode,
  });

  return { cancelled: true, invoiceCode: ord.invoiceCode };
}

/**
 * Atomically mark a pending order as 'paid' and fulfill all digital deliveries.
 * Safe against concurrent webhook / manual confirm / cancel race conditions.
 */
export async function confirmOrderPaid(
  env: CloudflareEnv,
  orderId: string,
  confirmedBy: string,
): Promise<{ alreadyPaid: boolean; orderId: string; invoiceCode: string }> {
  const db = createDb(env.DB);
  const now = Math.floor(Date.now() / 1000);

  const existingRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  const order = existingRows[0];
  if (!order) {
    throw new Error('Pesanan tidak ditemukan.');
  }
  if (order.status === 'paid') {
    return { alreadyPaid: true, orderId: order.id, invoiceCode: order.invoiceCode };
  }
  if (order.status !== 'pending') {
    throw new Error(`Pesanan berstatus "${order.status}" dan tidak dapat dikonfirmasi.`);
  }

  // Atomic status transition: only one concurrent caller can win this UPDATE
  const transition = await env.DB.prepare(
    `UPDATE orders SET status = 'paid', paid_at = ?, confirmed_by = ? WHERE id = ? AND status = 'pending'`,
  )
    .bind(now, confirmedBy, order.id)
    .run();

  if ((transition.meta?.changes ?? 0) === 0) {
    return { alreadyPaid: true, orderId: order.id, invoiceCode: order.invoiceCode };
  }

  // Load items and fulfill deliveries
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));

  for (const item of items) {
    if (item.deliveryType === 'unique_stock') {
      const reserved = await db
        .select()
        .from(productStocks)
        .where(
          and(
            eq(productStocks.reservedOrderId, order.id),
            eq(productStocks.productId, item.productId),
            eq(productStocks.status, 'reserved'),
          ),
        );

      for (const stock of reserved) {
        const soldRes = await env.DB.prepare(
          `UPDATE product_stocks
           SET status = 'sold', sold_at = ?
           WHERE id = ? AND reserved_order_id = ? AND status = 'reserved'`,
        )
          .bind(now, stock.id, order.id)
          .run();

        if ((soldRes.meta?.changes ?? 0) === 1) {
          await db.insert(orderDeliveries).values({
            id: crypto.randomUUID(),
            orderId: order.id,
            productId: item.productId,
            productName: item.productName,
            contentEncrypted: stock.contentEncrypted,
            createdAt: now,
          });
        }
      }
    } else {
      const prodRows = await db
        .select()
        .from(products)
        .where(eq(products.id, item.productId))
        .limit(1);
      const prod = prodRows[0];
      if (prod?.reusableContentEncrypted) {
        await db.insert(orderDeliveries).values({
          id: crypto.randomUUID(),
          orderId: order.id,
          productId: item.productId,
          productName: item.productName,
          contentEncrypted: prod.reusableContentEncrypted,
          createdAt: now,
        });
      }
    }
  }

  // Increment coupon usage atomically within max_uses bound if coupon was used
  if (order.couponCode) {
    await env.DB.prepare(
      `UPDATE coupons
       SET used_count = used_count + 1
       WHERE code = ? AND (max_uses IS NULL OR used_count < max_uses)`,
    )
      .bind(order.couponCode)
      .run();
  }

  // Keep custom manual sold counts progressing live whenever new paid purchases complete
  for (const item of items) {
    await env.DB.prepare(
      `UPDATE products
       SET manual_sold_count = manual_sold_count + ?, updated_at = ?
       WHERE id = ? AND use_manual_sold_count = 1`,
    )
      .bind(item.quantity, now, item.productId)
      .run();
  }

  const formattedTotal = `Rp ${order.totalAmount.toLocaleString('id-ID')}`;
  await Promise.all([
    createBuyerNotification(env, {
      userId: order.userId,
      type: 'order_paid',
      title: `Pembayaran ${order.invoiceCode} lunas`,
      message: 'Produk digital dan invoice Anda sudah siap di halaman Pesanan.',
      linkUrl: '/pesanan',
      referenceId: order.invoiceCode,
    }),
    createAdminNotification(env, {
      type: 'order_paid',
      title: `Pembayaran diterima ${order.invoiceCode}`,
      message: `${order.userName} menyelesaikan pembayaran ${formattedTotal}.`,
      linkUrl: '/admin/pesanan',
      referenceId: order.invoiceCode,
    }),
  ]);

  // Alert admin if any fulfilled unique_stock product now has 0 remaining available stock
  const uniqueItems = items.filter((it) => it.deliveryType === 'unique_stock');
  for (const item of uniqueItems) {
    const [remRow] = await db
      .select({ count: sql<number>`count(*)` })
      .from(productStocks)
      .where(and(eq(productStocks.productId, item.productId), eq(productStocks.status, 'available')));
    if (Number(remRow?.count ?? 0) === 0) {
      await createAdminNotification(env, {
        type: 'stock_low',
        title: `Stok habis: ${item.productName}`,
        message: 'Stok produk ini telah habis setelah transaksi terakhir. Tambahkan stok baru di Panel Admin.',
        linkUrl: '/admin/produk',
        referenceId: item.productId,
      });
    }
  }

  return { alreadyPaid: false, orderId: order.id, invoiceCode: order.invoiceCode };
}

export async function getUserOrdersWithDeliveries(env: CloudflareEnv, userId: string) {
  await releaseExpiredOrders(env);
  const db = createDb(env.DB);
  const userOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.createdAt))
    .limit(50);

  if (userOrders.length === 0) return [];

  const orderIds = userOrders.map((o) => o.id);
  const allItems = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds));
  const allDeliveries = await db
    .select()
    .from(orderDeliveries)
    .where(inArray(orderDeliveries.orderId, orderIds));

  const results = [];
  for (const ord of userOrders) {
    const items = allItems.filter((i) => i.orderId === ord.id);
    const deliveries: Array<{ id: string; productName: string; content: string }> = [];

    if (ord.status === 'paid') {
      for (const del of allDeliveries.filter((d) => d.orderId === ord.id)) {
        try {
          const decrypted = await decryptSecret(del.contentEncrypted, env.ENCRYPTION_KEY);
          deliveries.push({
            id: del.id,
            productName: del.productName,
            content: decrypted,
          });
        } catch {
          deliveries.push({
            id: del.id,
            productName: del.productName,
            content: '[Konten gagal didekripsi — hubungi bantuan]',
          });
        }
      }
    }

    let qrisSvg: string | null = null;
    if (ord.status === 'pending' && ord.qrisPayload) {
      qrisSvg = await renderQrisSvg(ord.qrisPayload);
    }

    results.push({
      id: ord.id,
      invoiceCode: ord.invoiceCode,
      status: ord.status,
      userName: ord.userName,
      userEmail: ord.userEmail,
      subtotal: ord.subtotal,
      discountAmount: ord.discountAmount,
      uniqueCode: ord.uniqueCode,
      totalAmount: ord.totalAmount,
      couponCode: ord.couponCode,
      expiresAt: ord.expiresAt,
      paidAt: ord.paidAt,
      createdAt: ord.createdAt,
      qrisSvg,
      items: items.map((i) => ({
        productId: i.productId,
        productName: i.productName,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
      })),
      deliveries,
    });
  }

  return results;
}
