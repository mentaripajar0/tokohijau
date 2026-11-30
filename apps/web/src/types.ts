export interface CloudflareEnv {
  DB: D1Database;
  APP_URL: string;
  ADMIN_EMAIL?: string;
  ADMIN_EMAILS?: string;
  BETTER_AUTH_SECRET: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  ENCRYPTION_KEY: string;
  PAYHOOK_WEBHOOK_SECRET?: string;
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_CHAT_IDS?: string;
  TELEGRAM_ADMIN_USER_IDS?: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  emailVerified: boolean;
  role: 'customer' | 'admin';
}

export type DeliveryType = 'unique_stock' | 'reusable_link';
export type OrderStatus = 'pending' | 'paid' | 'expired' | 'cancelled';

export interface PublicProduct {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  price: number;
  imageUrl: string | null;
  deliveryType: DeliveryType;
  availableStock: number; // -1 for unlimited reusable_link
  soldCount: number;
  isActive: boolean;
}

export interface StorePublicConfig {
  storeName: string;
  tagline: string;
  supportEmail: string;
  supportWhatsapp: string;
  qrisConfigured: boolean;
  googleAuthConfigured: boolean;
}
