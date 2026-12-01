import { z } from 'zod';

/**
 * Only permit safe https:// image URLs (prevents javascript:, data:, vbscript:, http: mixed content).
 */
export function isSafeHttpsUrl(value: string | null | undefined): boolean {
  if (!value || value.trim() === '') return true;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || `produk-${Date.now().toString(36)}`;
}

export function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export const createProductSchema = z.object({
  name: z.string().trim().min(2, 'Nama produk minimal 2 karakter').max(120),
  slug: z.string().trim().max(80).optional(),
  description: z.string().trim().max(2000).default(''),
  category: z.string().trim().min(1).max(48).default('Digital'),
  price: z.number().int().min(1000, 'Harga minimal Rp 1.000').max(100_000_000),
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .refine((v) => isSafeHttpsUrl(v), 'URL gambar harus menggunakan https://'),
  deliveryType: z.enum(['unique_stock', 'reusable_link']).default('unique_stock'),
  reusableContent: z.string().trim().max(4000).optional(),
  useManualSoldCount: z.boolean().default(false),
  manualSoldCount: z.number().int().min(0, 'Jumlah terjual minimal 0').max(10_000_000).default(0),
  isActive: z.boolean().default(true),
});

export const updateProductSchema = createProductSchema.partial();

export const addStocksSchema = z.object({
  items: z
    .array(z.string().trim().min(1).max(2000))
    .min(1, 'Masukkan minimal 1 item stok')
    .max(500, 'Maksimal 500 item sekali tambah'),
});

export const updateStockItemSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Isi kode / kupon stok tidak boleh kosong')
    .max(2000, 'Isi kode / kupon stok maksimal 2000 karakter'),
});

export const updateCategoriesSchema = z.object({
  categories: z
    .array(
      z
        .string()
        .trim()
        .min(1, 'Nama kategori tidak boleh kosong')
        .max(48, 'Nama kategori maksimal 48 karakter'),
    )
    .min(1, 'Minimal harus ada 1 pilihan kategori')
    .max(50, 'Maksimal 50 pilihan kategori'),
});

export const createCouponSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, 'Kode kupon minimal 3 karakter')
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, 'Kode kupon hanya boleh huruf, angka, - atau _')
    .transform((s) => s.toUpperCase()),
  discountType: z.enum(['percent', 'fixed']),
  discountValue: z.number().int().min(1),
  minPurchase: z.number().int().min(0).default(0),
  maxDiscount: z.number().int().min(1).nullable().optional(),
  maxUses: z.number().int().min(1).nullable().optional(),
  expiresAt: z.number().int().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const toggleCouponSchema = z.object({
  isActive: z.boolean({ message: 'Status isActive wajib boolean.' }),
});

export const checkoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(64),
        quantity: z.number().int().min(1).max(20),
      }),
    )
    .min(1, 'Keranjang belanja kosong')
    .max(10),
  couponCode: z.string().trim().max(32).optional().nullable(),
});

export const validateCouponRequestSchema = z.object({
  code: z.string().trim().min(1).max(32),
  subtotal: z.number().int().min(1),
});

export const updateSettingsSchema = z.object({
  storeName: z.string().trim().min(2).max(80).optional(),
  tagline: z.string().trim().max(160).optional(),
  supportEmail: z.email().trim().max(120).optional().or(z.literal('')),
  supportWhatsapp: z.string().trim().max(32).optional(),
  qrisStaticPayload: z.string().trim().max(1024).optional(),
  payhookWebhookSecret: z.string().trim().min(16).max(256).optional().or(z.literal('')),
  cloudinaryCloudName: z.string().trim().max(80).optional(),
  cloudinaryUploadPreset: z.string().trim().max(80).optional(),
  telegramBotToken: z
    .string()
    .trim()
    .regex(/^\d+:[A-Za-z0-9_-]{20,}$/, 'Format Bot Token Telegram tidak valid')
    .max(120)
    .optional()
    .or(z.literal('')),
  telegramChatIds: z.string().trim().max(240).optional(),
  telegramAdminUserIds: z.string().trim().max(240).optional(),
});

const RASTER_DATA_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export const ticketImageUrlSchema = z
  .string()
  .trim()
  .max(500_000, 'Ukuran gambar terlalu besar (maksimal ~375 KB setelah kompresi)')
  .refine(
    (val) => {
      if (!val) return true;
      if (RASTER_DATA_IMAGE_RE.test(val)) return true;
      if (val.length <= 1000) {
        try {
          const parsed = new URL(val);
          return parsed.protocol === 'https:';
        } catch {
          return false;
        }
      }
      return false;
    },
    { message: 'Format gambar tidak didukung (gunakan JPG, PNG, WEBP, atau GIF)' },
  )
  .nullable()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

export const createTicketSchema = z
  .object({
    subject: z
      .string()
      .trim()
      .min(3, 'Subjek minimal 3 karakter')
      .max(120, 'Subjek maksimal 120 karakter'),
    category: z.enum(['pembayaran', 'produk', 'lainnya']).default('lainnya'),
    invoiceCode: z.string().trim().max(40).nullable().optional(),
    message: z.string().trim().max(2000, 'Pesan maksimal 2000 karakter').default(''),
    imageUrl: ticketImageUrlSchema,
  })
  .refine((data) => data.message.length > 0 || Boolean(data.imageUrl), {
    message: 'Tulis pesan atau lampirkan gambar terlebih dahulu',
    path: ['message'],
  });

export const createTicketMessageSchema = z
  .object({
    message: z.string().trim().max(2000, 'Pesan maksimal 2000 karakter').default(''),
    imageUrl: ticketImageUrlSchema,
  })
  .refine((data) => data.message.length > 0 || Boolean(data.imageUrl), {
    message: 'Tulis pesan atau lampirkan gambar terlebih dahulu',
    path: ['message'],
  });

export const updateTicketStatusSchema = z.object({
  status: z.enum(['open', 'closed']),
});
