import type { CloudflareEnv } from '../types';
import { getSettingValue, upsertSetting } from './settings';

export interface TelegramConfig {
  botToken: string;
  webhookSecret: string;
  chatIds: string[];
  adminUserIds: Set<string>;
}

function parseIdList(raw: string | null | undefined, allowNegative: boolean): string[] {
  if (!raw) return [];
  const regex = allowNegative ? /^-?\d+$/ : /^\d+$/;
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter((s) => regex.test(s)),
    ),
  );
}

export function parseTelegramChatIds(raw: string | null | undefined): string[] {
  return parseIdList(raw, true);
}

export function parseTelegramAdminUserIds(raw: string | null | undefined): Set<string> {
  return new Set(parseIdList(raw, false));
}

export function escapeTelegramHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Constant-time string equality check for X-Telegram-Bot-Api-Secret-Token verification.
 */
export function verifyTelegramSecretToken(
  providedHeader: string | null,
  expectedSecret: string,
): boolean {
  if (!providedHeader || !expectedSecret) return false;
  const a = new TextEncoder().encode(providedHeader.trim());
  const b = new TextEncoder().encode(expectedSecret.trim());
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function getTelegramConfig(env: CloudflareEnv): Promise<TelegramConfig> {
  const [dbToken, dbSecret, dbChats, dbAdmins] = await Promise.all([
    getSettingValue(env, 'telegram_bot_token'),
    getSettingValue(env, 'telegram_webhook_secret'),
    getSettingValue(env, 'telegram_chat_ids'),
    getSettingValue(env, 'telegram_admin_user_ids'),
  ]);

  const botToken = (dbToken?.trim() || env.TELEGRAM_BOT_TOKEN?.trim() || '');
  const webhookSecret = (dbSecret?.trim() || env.TELEGRAM_WEBHOOK_SECRET?.trim() || '');
  const chatIds = parseTelegramChatIds(dbChats || env.TELEGRAM_CHAT_IDS);
  const adminUserIds = parseTelegramAdminUserIds(dbAdmins || env.TELEGRAM_ADMIN_USER_IDS);

  return { botToken, webhookSecret, chatIds, adminUserIds };
}

async function telegramApiCall<T = unknown>(
  botToken: string,
  method: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json()) as { ok: boolean; result?: T; description?: string };
}

export async function registerTelegramWebhook(
  env: CloudflareEnv,
  appUrl: string,
): Promise<{ ok: boolean; webhookUrl: string; error?: string }> {
  const cfg = await getTelegramConfig(env);
  if (!cfg.botToken) {
    return { ok: false, webhookUrl: '', error: 'Bot Token Telegram belum disimpan.' };
  }

  let secret = cfg.webhookSecret;
  if (!secret || secret.length < 24) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    secret = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    await upsertSetting(env, 'telegram_webhook_secret', secret);
  }

  const webhookUrl = `${appUrl.replace(/\/+$/, '')}/api/webhooks/telegram`;
  const resp = await telegramApiCall(cfg.botToken, 'setWebhook', {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ['callback_query', 'message'],
  });

  if (!resp.ok) {
    return {
      ok: false,
      webhookUrl,
      error: resp.description ?? 'Telegram menolak pendaftaran webhook.',
    };
  }

  await upsertSetting(env, 'telegram_webhook_active', 'true');
  return { ok: true, webhookUrl };
}

export async function sendTelegramTestMessage(
  env: CloudflareEnv,
): Promise<{ ok: boolean; sentCount: number; error?: string }> {
  const cfg = await getTelegramConfig(env);
  if (!cfg.botToken) {
    return { ok: false, sentCount: 0, error: 'Bot Token Telegram belum diisi.' };
  }
  if (cfg.chatIds.length === 0) {
    return { ok: false, sentCount: 0, error: 'Chat ID / Group ID tujuan belum diisi.' };
  }

  let sentCount = 0;
  let lastError = '';
  for (const chatId of cfg.chatIds) {
    const resp = await telegramApiCall(cfg.botToken, 'sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text:
        '✅ <b>Tes Koneksi Bot TokoHijau Berhasil!</b>\n' +
        'Bot ini siap menerima alert <i>"Sudah Bayar? Minta Cek Admin"</i> dan konfirmasi 1-klik.',
    });
    if (resp.ok) sentCount += 1;
    else lastError = resp.description ?? 'Gagal mengirim pesan.';
  }

  return sentCount > 0
    ? { ok: true, sentCount }
    : { ok: false, sentCount: 0, error: lastError || 'Gagal mengirim pesan tes.' };
}

export async function sendTelegramOrderCheckAlert(
  env: CloudflareEnv,
  order: {
    id: string;
    invoiceCode: string;
    userName: string;
    userEmail: string;
    totalAmount: number;
    uniqueCode: number;
    itemsSummary: string;
  },
): Promise<{ ok: boolean; sentCount: number; error?: string }> {
  const cfg = await getTelegramConfig(env);
  if (!cfg.botToken || cfg.chatIds.length === 0) {
    return {
      ok: false,
      sentCount: 0,
      error: 'Bot Telegram admin belum dikonfigurasi.',
    };
  }

  const text = [
    '🔔 <b>PERMINTAAN CEK PEMBAYARAN QRIS</b>',
    '',
    `<b>Invoice:</b> <code>${escapeTelegramHtml(order.invoiceCode)}</code>`,
    `<b>Pembeli:</b> ${escapeTelegramHtml(order.userName)} (${escapeTelegramHtml(order.userEmail)})`,
    `<b>Produk:</b> ${escapeTelegramHtml(order.itemsSummary)}`,
    `<b>Total Tepat:</b> <b>Rp ${order.totalAmount.toLocaleString('id-ID')}</b> (kode unik +${order.uniqueCode})`,
    '',
    'Cek mutasi masuk di <b>DANA Bisnis</b> sesuai nominal di atas, lalu tekan tombol:',
  ].join('\n');

  const replyMarkup = {
    inline_keyboard: [
      [
        { text: '✅ Konfirmasi Lunas', callback_data: `confirm:${order.id}` },
        { text: '❌ Batalkan', callback_data: `cancel:${order.id}` },
      ],
    ],
  };

  let sentCount = 0;
  for (const chatId of cfg.chatIds) {
    const resp = await telegramApiCall(cfg.botToken, 'sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text,
      reply_markup: replyMarkup,
    });
    if (resp.ok) sentCount += 1;
  }

  return sentCount > 0
    ? { ok: true, sentCount }
    : { ok: false, sentCount: 0, error: 'Gagal mengirim notifikasi ke Telegram admin.' };
}

export async function sendTelegramAutoPaidNotice(
  env: CloudflareEnv,
  invoiceCode: string,
  totalAmount: number,
  buyerEmail: string,
): Promise<void> {
  try {
    const cfg = await getTelegramConfig(env);
    if (!cfg.botToken || cfg.chatIds.length === 0) return;
    const text =
      `💚 <b>Pembayaran Otomatis Lunas (Payhook)</b>\n` +
      `Invoice: <code>${escapeTelegramHtml(invoiceCode)}</code>\n` +
      `Nominal: <b>Rp ${totalAmount.toLocaleString('id-ID')}</b>\n` +
      `Pembeli: ${escapeTelegramHtml(buyerEmail)}\n` +
      `Status: Produk digital sudah terkirim otomatis.`;
    for (const chatId of cfg.chatIds) {
      await telegramApiCall(cfg.botToken, 'sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text,
      });
    }
  } catch (err) {
    console.error('[Telegram] Auto-paid notice failed:', err);
  }
}

export async function answerTelegramCallback(
  botToken: string,
  callbackQueryId: string,
  text: string,
  showAlert = false,
): Promise<void> {
  await telegramApiCall(botToken, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    text: text.slice(0, 190),
    show_alert: showAlert,
  });
}

export async function editTelegramMessageStatus(
  botToken: string,
  chatId: number | string,
  messageId: number,
  originalText: string,
  statusLine: string,
): Promise<void> {
  await telegramApiCall(botToken, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    parse_mode: 'HTML',
    text: `${escapeTelegramHtml(originalText)}\n\n${statusLine}`,
    reply_markup: { inline_keyboard: [] },
  });
}

export async function replyTelegramIdInfo(
  botToken: string,
  chatId: number | string,
  userId: number | string | undefined,
): Promise<void> {
  await telegramApiCall(botToken, 'sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    text:
      `🆔 <b>Info ID Telegram Anda</b>\n` +
      `• <b>Chat ID:</b> <code>${escapeTelegramHtml(String(chatId))}</code>\n` +
      (userId !== undefined
        ? `• <b>User ID Anda:</b> <code>${escapeTelegramHtml(String(userId))}</code>\n`
        : '') +
      `\nMasukkan angka ini di <b>Panel Admin TokoHijau → Pengaturan → Bot Telegram</b>.`,
  });
}

export async function sendTelegramSupportTicketAlert(
  env: CloudflareEnv,
  info: {
    type: 'new' | 'reply';
    ticketCode: string;
    subject: string;
    category: string;
    userName: string;
    userEmail: string;
    invoiceCode?: string | null;
    message: string;
    adminUrl?: string;
  },
): Promise<void> {
  try {
    const cfg = await getTelegramConfig(env);
    if (!cfg.botToken || cfg.chatIds.length === 0) return;

    const preview =
      info.message.length > 260 ? `${info.message.slice(0, 260)}...` : info.message;
    const header =
      info.type === 'new'
        ? `💬 <b>Tiket Bantuan Baru</b> (<code>${escapeTelegramHtml(info.ticketCode)}</code>)`
        : `💬 <b>Balasan Tiket</b> (<code>${escapeTelegramHtml(info.ticketCode)}</code>)`;

    const lines = [
      header,
      `Subjek: <b>${escapeTelegramHtml(info.subject)}</b>`,
      `Kategori: ${escapeTelegramHtml(info.category)}`,
      `Pembeli: ${escapeTelegramHtml(info.userName)} (${escapeTelegramHtml(info.userEmail)})`,
    ];
    if (info.invoiceCode) {
      lines.push(`Invoice: <code>${escapeTelegramHtml(info.invoiceCode)}</code>`);
    }
    lines.push('', `Pesan:\n${escapeTelegramHtml(preview)}`);
    if (info.adminUrl) {
      lines.push('', `Balas di Admin: ${escapeTelegramHtml(info.adminUrl)}`);
    }

    const text = lines.join('\n');
    await Promise.allSettled(
      cfg.chatIds.map((chatId) =>
        telegramApiCall(cfg.botToken, 'sendMessage', {
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      ),
    );
  } catch {
    // Non-fatal: never block customer chat if Telegram API is temporarily unreachable
  }
}
