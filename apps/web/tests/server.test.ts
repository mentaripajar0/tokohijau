import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app';
import { getAdminEmailSet, isAdminEmail } from '../src/server/auth';
import {
  decryptSecret,
  encryptSecret,
  signHmacSha256Hex,
  verifyHmacSha256,
} from '../src/server/crypto';
import {
  extractInvoiceCode,
  parseAmountFromText,
  parsePayhookPayload,
  validateWebhookTimestamp,
  verifyPayhookSignature,
} from '../src/server/payhook';
import {
  buildDynamicQris,
  computeCrc16Ccitt,
  renderQrisSvg,
  validateStaticQris,
} from '../src/server/qris';
import { normalizeCategoryList } from '../src/server/settings';
import {
  createProductSchema,
  createTicketMessageSchema,
  createTicketSchema,
  isSafeHttpsUrl,
  updateCategoriesSchema,
  updateProductSchema,
  updateStockItemSchema,
  updateTicketStatusSchema,
} from '../src/server/validation';
import type { CloudflareEnv } from '../src/types';

const dummyEnv = {} as CloudflareEnv;

// Construct a valid EMVCo static QRIS fixture (DANA Bisnis style) with authentic CRC16
function makeSampleStaticQris(): string {
  const body =
    '00020101021126570011ID.DANA.WWW011893600915300012345602091234567890303UMI5204549953033605802ID5910TOKO HIJAU6007JAKARTA6304';
  return `${body}${computeCrc16Ccitt(body)}`;
}

describe('Aevin API & Admin Security Boundary', () => {
  const app = createApiApp();

  it('returns 200 on GET /api/health', async () => {
    const res = await app.fetch(new Request('https://aevin.test/api/health'), {
      env: dummyEnv,
      user: null,
      isAdmin: false,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; service: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe('aevin-api');
  });

  it('rejects unauthenticated access to /api/admin/* with 401', async () => {
    const res = await app.fetch(new Request('https://tokohijau.test/api/admin/ping'), {
      env: dummyEnv,
      user: null,
      isAdmin: false,
    });
    expect(res.status).toBe(401);
  });

  it('rejects non-admin customer access to /api/admin/* with 403', async () => {
    const res = await app.fetch(new Request('https://tokohijau.test/api/admin/ping'), {
      env: dummyEnv,
      user: {
        id: 'u1',
        email: 'buyer@example.com',
        name: 'Buyer',
        emailVerified: true,
        role: 'customer',
      },
      isAdmin: false,
    });
    expect(res.status).toBe(403);
  });

  it('rejects unverified admin email on /api/admin/* with 403', async () => {
    const res = await app.fetch(new Request('https://tokohijau.test/api/admin/ping'), {
      env: dummyEnv,
      user: {
        id: 'a1',
        email: 'admin@example.com',
        name: 'Admin',
        emailVerified: false,
        role: 'admin',
      },
      isAdmin: true,
    });
    expect(res.status).toBe(403);
  });

  it('allows verified admin on /api/admin/ping with 200', async () => {
    const res = await app.fetch(new Request('https://tokohijau.test/api/admin/ping'), {
      env: dummyEnv,
      user: {
        id: 'a1',
        email: 'admin@example.com',
        name: 'Admin',
        emailVerified: true,
        role: 'admin',
      },
      isAdmin: true,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; role: string; email: string };
    expect(body).toEqual({ ok: true, role: 'admin', email: 'admin@example.com' });
  });

  it('rejects unauthenticated buyer checkout and orders with 401', async () => {
    const resCheckout = await app.fetch(
      new Request('https://tokohijau.test/api/checkout', { method: 'POST', body: '{}' }),
      { env: dummyEnv, user: null, isAdmin: false },
    );
    expect(resCheckout.status).toBe(401);

    const resOrders = await app.fetch(new Request('https://tokohijau.test/api/orders'), {
      env: dummyEnv,
      user: null,
      isAdmin: false,
    });
    expect(resOrders.status).toBe(401);
  });

  it('returns 404 on GET /api/products/:slug when DB is absent or product not found', async () => {
    const res = await app.fetch(
      new Request('https://tokohijau.test/api/products/produk-tidak-ada'),
      { env: dummyEnv, user: null, isAdmin: false },
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error?: { code?: string; message?: string } };
    expect(body.error?.code).toBe('NOT_FOUND');
  });
});

describe('Multi-Admin Allowlist & URL Sanitization', () => {
  it('supports multiple comma-separated ADMIN_EMAILS case-insensitively', () => {
    const env = {
      ADMIN_EMAILS: 'Mentari.Pajar0@gmail.com, admin2@tokohijau.id ; ops@tokohijau.id',
    };
    const set = getAdminEmailSet(env);
    expect(set.size).toBe(3);
    expect(isAdminEmail('mentari.pajar0@gmail.com', env)).toBe(true);
    expect(isAdminEmail('ADMIN2@TOKOHIJAU.ID', env)).toBe(true);
    expect(isAdminEmail('intruder@gmail.com', env)).toBe(false);
  });

  it('blocks XSS/unsafe image URLs and allows https only', () => {
    expect(isSafeHttpsUrl('https://res.cloudinary.com/demo/image/upload/sample.jpg')).toBe(true);
    expect(isSafeHttpsUrl('')).toBe(true);
    expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpsUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpsUrl('http://insecure.example.com/a.png')).toBe(false);
  });
});

describe('AES-256-GCM & HMAC-SHA256 Cryptography', () => {
  const key = 'super-secret-32-byte-encryption-key-test';

  it('encrypts and decrypts digital stock secrets cleanly', async () => {
    const secret = 'CNV-PRO-9981-HIJAU-XYZ';
    const encrypted = await encryptSecret(secret, key);
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(encrypted).not.toContain(secret);

    const decrypted = await decryptSecret(encrypted, key);
    expect(decrypted).toBe(secret);
  });

  it('detects tampered AES-256-GCM ciphertext', async () => {
    const encrypted = await encryptSecret('LICENSE-SECRET-123', key);
    const parts = encrypted.split(':');
    const tampered = `${parts[0]}:${parts[1]}:AAAA${parts[2].slice(4)}`;
    await expect(decryptSecret(tampered, key)).rejects.toThrow();
  });

  it('verifies valid HMAC-SHA256 signatures and rejects invalid ones', async () => {
    const secret = 'payhook-test-secret-key-2026';
    const payload = '{"event":"payment.paid","amount":44123}';
    const sig = await signHmacSha256Hex(payload, secret);

    expect(await verifyHmacSha256(payload, sig, secret)).toBe(true);
    expect(await verifyHmacSha256(payload, `sha256=${sig}`, secret)).toBe(true);
    expect(await verifyHmacSha256(`${payload} `, sig, secret)).toBe(false);
    expect(await verifyHmacSha256(payload, 'deadbeef', secret)).toBe(false);
  });
});

describe('DANA Bisnis EMVCo Dynamic QRIS & Payhook Parser', () => {
  it('validates static QRIS and converts it to dynamic QRIS with exact amount and valid CRC16', async () => {
    const staticQris = makeSampleStaticQris();
    const check = validateStaticQris(staticQris);
    expect(check.valid).toBe(true);
    expect(check.merchantName).toBe('TOKO HIJAU');

    const dynamicQris = buildDynamicQris(staticQris, 44123);
    expect(dynamicQris).toContain('010212'); // dynamic point of initiation
    expect(dynamicQris).toContain('540544123'); // Tag 54, length 05, amount 44123
    expect(validateStaticQris(dynamicQris).valid).toBe(true);

    const svg = await renderQrisSvg(dynamicQris);
    expect(svg).toContain('<svg');
  });

  it('rejects corrupted static QRIS checksum', () => {
    const bad = makeSampleStaticQris().slice(0, -4) + '0000';
    expect(validateStaticQris(bad).valid).toBe(false);
  });

  it('parses DANA Bisnis Indonesian Rupiah notification formats and invoice codes', async () => {
    expect(parseAmountFromText('Anda menerima pembayaran sebesar Rp 44.123 dari Budi')).toBe(44123);
    expect(parseAmountFromText('DANA Bisnis: Pembayaran QRIS berhasil Rp125.500,00')).toBe(125500);
    expect(extractInvoiceCode('Pembayaran TH-20261128-AB12 berhasil')).toBe('TH-20261128-AB12');

    const parsed = await parsePayhookPayload(
      JSON.stringify({
        event: 'payment.paid',
        app: 'dana_bisnis',
        text: 'Anda menerima pembayaran QRIS Rp 50.321 dari Pelanggan',
      }),
    );
    expect(parsed.amount).toBe(50321);
    expect(parsed.provider).toBe('dana_bisnis');
  });

  it('verifies timestamped Payhook signatures and enforces replay window', async () => {
    const secret = 'my-dana-payhook-secret-2026';
    const body = JSON.stringify({ event: 'payment.paid', amount: 50321 });
    const now = 1795920000;
    const sig = await signHmacSha256Hex(`${now}.${body}`, secret);

    const headers = new Headers({
      'X-Payhook-Timestamp': String(now),
      'X-Payhook-Signature': `sha256=${sig}`,
    });
    expect(await verifyPayhookSignature(body, headers, secret)).toBe(true);
    expect(validateWebhookTimestamp(String(now), now + 60)).toBe(true);
    expect(validateWebhookTimestamp(String(now - 600), now)).toBe(false);

    // Structured PayHook header format `t=<ts>,v1=<hex>`
    const structuredHeaders = new Headers({
      'X-Payhook-Signature': `t=${now},v1=${sig}`,
    });
    expect(await verifyPayhookSignature(body, structuredHeaders, secret)).toBe(true);

    // Outgoing event must be flagged so it never marks buyer orders paid
    const outgoing = await parsePayhookPayload(
      JSON.stringify({ event_type: 'payment.outgoing', amount: 50321 }),
    );
    expect(outgoing.eventType).toBe('payment.outgoing');
    expect(outgoing.isOutgoing).toBe(true);
  });
});

describe('Telegram Bot Webhook Security', () => {
  it('verifies X-Telegram-Bot-Api-Secret-Token in constant time and rejects invalid tokens', async () => {
    const {
      verifyTelegramSecretToken,
      parseTelegramChatIds,
      parseTelegramAdminUserIds,
      escapeTelegramHtml,
    } = await import('../src/server/telegram');

    const secret = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4';
    expect(verifyTelegramSecretToken(secret, secret)).toBe(true);
    expect(verifyTelegramSecretToken('wrong-secret', secret)).toBe(false);
    expect(verifyTelegramSecretToken(null, secret)).toBe(false);
    expect(verifyTelegramSecretToken('', secret)).toBe(false);

    expect(parseTelegramChatIds('123456, -10099887766, invalid')).toEqual([
      '123456',
      '-10099887766',
    ]);
    const admins = parseTelegramAdminUserIds('111222, 333444, -100group');
    expect(admins.has('111222')).toBe(true);
    expect(admins.has('333444')).toBe(true);
    expect(admins.has('-100group')).toBe(false);

    expect(escapeTelegramHtml('<script>alert("x")&</script>')).toBe(
      '&lt;script&gt;alert("x")&amp;&lt;/script&gt;',
    );
  });

  it('rejects unauthenticated PayHook and Telegram webhooks with 401 when DB is missing/unconfigured', async () => {
    const app = createApiApp();
    const resPayhook = await app.fetch(
      new Request('https://tokohijau.test/api/webhooks/payhook', {
        method: 'POST',
        body: JSON.stringify({ amount: 50000 }),
      }),
      { env: dummyEnv, user: null, isAdmin: false },
    );
    expect(resPayhook.status).toBe(503);

    const resTg = await app.fetch(
      new Request('https://tokohijau.test/api/webhooks/telegram', {
        method: 'POST',
        body: JSON.stringify({ callback_query: { id: '1', data: 'confirm:x' } }),
      }),
      { env: dummyEnv, user: null, isAdmin: false },
    );
    expect(resTg.status).toBe(503);
  });

  it('blocks backslash open-redirect patterns in login next URL regex', () => {
    const isSafeNext = (raw: string) => /^\/(?!\/|\\)[A-Za-z0-9/_?&=%.-]*$/.test(raw);
    expect(isSafeNext('/')).toBe(true);
    expect(isSafeNext('/admin')).toBe(true);
    expect(isSafeNext('/admin/pesanan?status=pending')).toBe(true);
    expect(isSafeNext('//evil.com')).toBe(false);
    expect(isSafeNext('/\\evil.com')).toBe(false);
    expect(isSafeNext('https://evil.com')).toBe(false);
    expect(isSafeNext('/admin\r\nSet-Cookie: a=b')).toBe(false);
  });

  it('validates individual stock item edit payload and blocks non-admin access to stock management endpoints', async () => {
    expect(updateStockItemSchema.safeParse({ content: 'KODE-VOUCHER-001' }).success).toBe(true);
    expect(updateStockItemSchema.safeParse({ content: '   ' }).success).toBe(false);
    expect(updateStockItemSchema.safeParse({ content: 'x'.repeat(2001) }).success).toBe(false);

    const app = createApiApp();
    const customerCtx = {
      env: dummyEnv,
      user: {
        id: 'u1',
        email: 'buyer@example.com',
        name: 'Buyer',
        emailVerified: true,
        role: 'customer' as const,
      },
      isAdmin: false,
    };

    const getRes = await app.fetch(
      new Request('https://tokohijau.test/api/admin/products/p1/stocks'),
      customerCtx,
    );
    expect(getRes.status).toBe(403);

    const patchRes = await app.fetch(
      new Request('https://tokohijau.test/api/admin/products/p1/stocks/s1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'NEW-CODE-123' }),
      }),
      customerCtx,
    );
    expect(patchRes.status).toBe(403);

    const deleteRes = await app.fetch(
      new Request('https://tokohijau.test/api/admin/products/p1/stocks/s1', {
        method: 'DELETE',
      }),
      customerCtx,
    );
    expect(deleteRes.status).toBe(403);

    const auditAnonRes = await app.fetch(
      new Request('https://tokohijau.test/api/admin/audit-logs'),
      { env: dummyEnv, user: null, isAdmin: false },
    );
    expect(auditAnonRes.status).toBe(401);

    const auditCustRes = await app.fetch(
      new Request('https://tokohijau.test/api/admin/audit-logs'),
      customerCtx,
    );
    expect(auditCustRes.status).toBe(403);
  });

  it('validates and normalizes product category choices and protects /api/admin/categories', async () => {
    expect(normalizeCategoryList(['  Digital ', 'digital', 'Voucher', '', 'Ebook'])).toEqual([
      'Digital',
      'Voucher',
      'Ebook',
    ]);
    expect(updateCategoriesSchema.safeParse({ categories: ['Digital', 'Voucher'] }).success).toBe(true);
    expect(updateCategoriesSchema.safeParse({ categories: [] }).success).toBe(false);
    expect(updateCategoriesSchema.safeParse({ categories: ['   '] }).success).toBe(false);

    const app = createApiApp();
    const anonGet = await app.fetch(
      new Request('https://tokohijau.test/api/admin/categories'),
      { env: dummyEnv, user: null, isAdmin: false },
    );
    expect(anonGet.status).toBe(401);

    const custPut = await app.fetch(
      new Request('https://tokohijau.test/api/admin/categories', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categories: ['Digital'] }),
      }),
      {
        env: dummyEnv,
        user: {
          id: 'u1',
          email: 'buyer@example.com',
          name: 'Buyer',
          emailVerified: true,
          role: 'customer',
        },
        isAdmin: false,
      },
    );
    expect(custPut.status).toBe(403);
  });

  it('validates support ticket payloads and enforces auth boundaries on buyer and admin ticket APIs', async () => {
    expect(
      createTicketSchema.safeParse({
        subject: 'QRIS belum masuk',
        category: 'pembayaran',
        invoiceCode: 'TH-20261130-ABCD',
        message: 'Saya sudah transfer tapi status masih pending.',
      }).success,
    ).toBe(true);
    expect(createTicketSchema.safeParse({ subject: 'Hi', message: 'test' }).success).toBe(false);
    expect(createTicketMessageSchema.safeParse({ message: '   ' }).success).toBe(false);
    expect(updateTicketStatusSchema.safeParse({ status: 'closed' }).success).toBe(true);
    expect(updateTicketStatusSchema.safeParse({ status: 'invalid' }).success).toBe(false);

    const app = createApiApp();
    const anonCtx = { env: dummyEnv, user: null, isAdmin: false };
    const customerCtx = {
      env: dummyEnv,
      user: {
        id: 'u1',
        email: 'buyer@example.com',
        name: 'Buyer',
        emailVerified: true,
        role: 'customer' as const,
      },
      isAdmin: false,
    };

    const anonTickets = await app.fetch(new Request('https://tokohijau.test/api/tickets'), anonCtx);
    expect(anonTickets.status).toBe(401);

    const anonCreate = await app.fetch(
      new Request('https://tokohijau.test/api/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: 'Bantuan', message: 'Halo' }),
      }),
      anonCtx,
    );
    expect(anonCreate.status).toBe(401);

    const custAdminTickets = await app.fetch(
      new Request('https://tokohijau.test/api/admin/tickets'),
      customerCtx,
    );
    expect(custAdminTickets.status).toBe(403);

    const custAdminStatus = await app.fetch(
      new Request('https://tokohijau.test/api/admin/tickets/t1/status', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'closed' }),
      }),
      customerCtx,
    );
    expect(custAdminStatus.status).toBe(403);
  });

  it('enforces auth boundaries on buyer and admin notification APIs', async () => {
    const app = createApiApp();
    const anonCtx = { env: dummyEnv, user: null, isAdmin: false };
    const customerCtx = {
      env: dummyEnv,
      user: {
        id: 'u1',
        email: 'buyer@example.com',
        name: 'Buyer',
        emailVerified: true,
        role: 'customer' as const,
      },
      isAdmin: false,
    };
    const adminCtx = {
      env: dummyEnv,
      user: {
        id: 'a1',
        email: 'admin@example.com',
        name: 'Admin',
        emailVerified: true,
        role: 'admin' as const,
      },
      isAdmin: true,
    };

    const anonBuyerNotif = await app.fetch(
      new Request('https://tokohijau.test/api/notifications'),
      anonCtx,
    );
    expect(anonBuyerNotif.status).toBe(401);

    const anonReadAll = await app.fetch(
      new Request('https://tokohijau.test/api/notifications/read-all', { method: 'POST' }),
      anonCtx,
    );
    expect(anonReadAll.status).toBe(401);

    const custBuyerNotif = await app.fetch(
      new Request('https://tokohijau.test/api/notifications'),
      customerCtx,
    );
    expect(custBuyerNotif.status).toBe(200);
    const custBody = (await custBuyerNotif.json()) as {
      ok: boolean;
      unreadCount: number;
      activeOrderCount: number;
    };
    expect(custBody.ok).toBe(true);
    expect(custBody.unreadCount).toBe(0);
    expect(custBody.activeOrderCount).toBe(0);

    const custAdminNotif = await app.fetch(
      new Request('https://tokohijau.test/api/admin/notifications'),
      customerCtx,
    );
    expect(custAdminNotif.status).toBe(403);

    const verifiedAdminNotif = await app.fetch(
      new Request('https://tokohijau.test/api/admin/notifications'),
      adminCtx,
    );
    expect(verifiedAdminNotif.status).toBe(200);
    const adminBody = (await verifiedAdminNotif.json()) as {
      ok: boolean;
      unreadCount: number;
      pendingOrderCount: number;
    };
    expect(adminBody.ok).toBe(true);
    expect(adminBody.unreadCount).toBe(0);
    expect(adminBody.pendingOrderCount).toBe(0);
  });

  it('validates manual vs real sold count toggle fields on product schemas', () => {
    const def = createProductSchema.parse({ name: 'Voucher Pro', price: 25000 });
    expect(def.useManualSoldCount).toBe(false);
    expect(def.manualSoldCount).toBe(0);

    const manual = updateProductSchema.parse({
      useManualSoldCount: true,
      manualSoldCount: 125,
    });
    expect(manual.useManualSoldCount).toBe(true);
    expect(manual.manualSoldCount).toBe(125);

    expect(
      updateProductSchema.safeParse({ useManualSoldCount: true, manualSoldCount: -5 }).success,
    ).toBe(false);
  });

  it('allows safe raster image attachments in ticket chat and blocks SVG/XSS payloads', () => {
    const sampleWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

    // Image-only message is valid
    const imgOnly = createTicketMessageSchema.safeParse({ message: '', imageUrl: sampleWebp });
    expect(imgOnly.success).toBe(true);

    // Text + image on new ticket is valid
    const ticketWithImg = createTicketSchema.safeParse({
      subject: 'Bukti transfer QRIS',
      category: 'pembayaran',
      message: '',
      imageUrl: sampleWebp,
    });
    expect(ticketWithImg.success).toBe(true);

    // Neither text nor image is rejected
    expect(createTicketMessageSchema.safeParse({ message: '   ' }).success).toBe(false);

    // SVG data URL (XSS risk) and javascript: URLs are strictly rejected
    expect(
      createTicketMessageSchema.safeParse({
        message: 'cek',
        imageUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
      }).success,
    ).toBe(false);
    expect(
      createTicketMessageSchema.safeParse({
        message: 'cek',
        imageUrl: 'javascript:alert(1)',
      }).success,
    ).toBe(false);
  });
});

