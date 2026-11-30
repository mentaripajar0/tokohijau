import { eq } from 'drizzle-orm';
import { createDb } from '../db';
import { storeSettings } from '../db/schema';
import type { CloudflareEnv, StorePublicConfig } from '../types';
import { isGoogleAuthConfigured } from './auth';
import { decryptSecret, encryptSecret } from './crypto';
import { validateStaticQris } from './qris';

export interface StoreAdminSettings {
  storeName: string;
  tagline: string;
  supportEmail: string;
  supportWhatsapp: string;
  qrisConfigured: boolean;
  qrisMerchantName: string | null;
  payhookSecretConfigured: boolean;
  cloudinaryCloudName: string;
  cloudinaryUploadPreset: string;
  telegramBotConfigured: boolean;
  telegramWebhookActive: boolean;
  telegramChatIds: string;
  telegramAdminUserIds: string;
}

const DEFAULTS = {
  storeName: 'TokoHijau',
  tagline: 'Produk digital siap pakai, bayar QRIS, langsung masuk akun.',
  supportEmail: 'mentari.pajar0@gmail.com',
  supportWhatsapp: '',
  cloudinaryCloudName: '',
  cloudinaryUploadPreset: '',
};

const SECRET_KEYS = new Set([
  'qris_static_payload',
  'payhook_webhook_secret',
  'telegram_bot_token',
  'telegram_webhook_secret',
]);

async function loadRawMap(env: CloudflareEnv): Promise<Map<string, { value: string; isSecret: boolean }>> {
  const db = createDb(env.DB);
  const rows = await db.select().from(storeSettings);
  const map = new Map<string, { value: string; isSecret: boolean }>();
  for (const row of rows) {
    let decoded = row.valueEncrypted;
    if (row.isSecret && decoded.startsWith('v1:')) {
      if (!env.ENCRYPTION_KEY) {
        decoded = '';
      } else {
        try {
          decoded = await decryptSecret(decoded, env.ENCRYPTION_KEY);
        } catch {
          decoded = '';
        }
      }
    }
    map.set(row.key, { value: decoded, isSecret: row.isSecret });
  }
  return map;
}

export async function getSettingValue(env: CloudflareEnv, key: string): Promise<string | null> {
  if (!env?.DB) return null;
  const db = createDb(env.DB);
  const rows = await db.select().from(storeSettings).where(eq(storeSettings.key, key)).limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.isSecret && row.valueEncrypted.startsWith('v1:')) {
    if (!env.ENCRYPTION_KEY) return null;
    try {
      return await decryptSecret(row.valueEncrypted, env.ENCRYPTION_KEY);
    } catch {
      return null;
    }
  }
  return row.valueEncrypted;
}

export async function upsertSetting(
  env: CloudflareEnv,
  key: string,
  plainValue: string,
): Promise<void> {
  const db = createDb(env.DB);
  const isSecret = SECRET_KEYS.has(key);
  const storedValue = isSecret
    ? await encryptSecret(plainValue, env.ENCRYPTION_KEY)
    : plainValue;
  const now = Math.floor(Date.now() / 1000);

  await db
    .insert(storeSettings)
    .values({
      key,
      valueEncrypted: storedValue,
      isSecret,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: storeSettings.key,
      set: {
        valueEncrypted: storedValue,
        isSecret,
        updatedAt: now,
      },
    });
}

export async function getPublicStoreConfig(env?: CloudflareEnv): Promise<StorePublicConfig> {
  if (!env?.DB) {
    return {
      storeName: DEFAULTS.storeName,
      tagline: DEFAULTS.tagline,
      supportEmail: DEFAULTS.supportEmail,
      supportWhatsapp: DEFAULTS.supportWhatsapp,
      qrisConfigured: false,
      googleAuthConfigured: isGoogleAuthConfigured(env),
    };
  }
  const map = await loadRawMap(env);
  const qrisPayload = map.get('qris_static_payload')?.value ?? '';
  return {
    storeName: map.get('store_name')?.value || DEFAULTS.storeName,
    tagline: map.get('tagline')?.value || DEFAULTS.tagline,
    supportEmail: map.get('support_email')?.value || DEFAULTS.supportEmail,
    supportWhatsapp: map.get('support_whatsapp')?.value || DEFAULTS.supportWhatsapp,
    qrisConfigured: validateStaticQris(qrisPayload).valid,
    googleAuthConfigured: isGoogleAuthConfigured(env),
  };
}

export async function getAdminStoreSettings(env: CloudflareEnv): Promise<StoreAdminSettings> {
  const map = await loadRawMap(env);
  const qrisPayload = map.get('qris_static_payload')?.value ?? '';
  const qrisCheck = qrisPayload ? validateStaticQris(qrisPayload) : { valid: false };
  const payhookSecret = map.get('payhook_webhook_secret')?.value || env.PAYHOOK_WEBHOOK_SECRET || '';
  const telegramBotToken = map.get('telegram_bot_token')?.value || env.TELEGRAM_BOT_TOKEN || '';

  return {
    storeName: map.get('store_name')?.value || DEFAULTS.storeName,
    tagline: map.get('tagline')?.value || DEFAULTS.tagline,
    supportEmail: map.get('support_email')?.value || DEFAULTS.supportEmail,
    supportWhatsapp: map.get('support_whatsapp')?.value || DEFAULTS.supportWhatsapp,
    qrisConfigured: qrisCheck.valid,
    qrisMerchantName: qrisCheck.merchantName ?? null,
    payhookSecretConfigured: payhookSecret.length >= 16,
    cloudinaryCloudName:
      map.get('cloudinary_cloud_name')?.value || env.CLOUDINARY_CLOUD_NAME || '',
    cloudinaryUploadPreset: map.get('cloudinary_upload_preset')?.value || '',
    telegramBotConfigured: telegramBotToken.length >= 20,
    telegramWebhookActive: map.get('telegram_webhook_active')?.value === 'true',
    telegramChatIds: map.get('telegram_chat_ids')?.value || env.TELEGRAM_CHAT_IDS || '',
    telegramAdminUserIds:
      map.get('telegram_admin_user_ids')?.value || env.TELEGRAM_ADMIN_USER_IDS || '',
  };
}

export async function getEffectivePayhookSecret(env: CloudflareEnv): Promise<string> {
  const dbSecret = await getSettingValue(env, 'payhook_webhook_secret');
  return (dbSecret && dbSecret.trim()) || env.PAYHOOK_WEBHOOK_SECRET || '';
}

export const DEFAULT_PRODUCT_CATEGORIES = [
  'Digital',
  'Ebook',
  'Voucher',
  'Template',
  'Akun & Lisensi',
] as const;

export function normalizeCategoryList(input: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of input) {
    const clean = raw.trim().slice(0, 48);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

export async function getProductCategories(env?: CloudflareEnv): Promise<string[]> {
  if (!env?.DB) return [...DEFAULT_PRODUCT_CATEGORIES];
  const raw = await getSettingValue(env, 'product_categories');
  if (!raw) return [...DEFAULT_PRODUCT_CATEGORIES];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const normalized = normalizeCategoryList(
        parsed.filter((item): item is string => typeof item === 'string'),
      );
      if (normalized.length > 0) return normalized;
    }
  } catch {
    // fallback to defaults
  }
  return [...DEFAULT_PRODUCT_CATEGORIES];
}

export async function saveProductCategories(
  env: CloudflareEnv,
  categories: string[],
): Promise<string[]> {
  const normalized = normalizeCategoryList(categories);
  const finalList = normalized.length > 0 ? normalized : [...DEFAULT_PRODUCT_CATEGORIES];
  await upsertSetting(env, 'product_categories', JSON.stringify(finalList));
  return finalList;
}

export async function getStaticQrisPayload(env: CloudflareEnv): Promise<string> {
  const payload = await getSettingValue(env, 'qris_static_payload');
  return payload?.trim() ?? '';
}
