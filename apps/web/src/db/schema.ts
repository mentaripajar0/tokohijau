import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// ==========================================
// Better Auth Core Tables (SQLite / D1)
// ==========================================
export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  role: text('role').notNull().default('customer'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('idx_session_user_id').on(table.userId)],
);

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp' }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp' }),
    scope: text('scope'),
    password: text('password'),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [index('idx_account_user_id').on(table.userId)],
);

export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }),
    updatedAt: integer('updated_at', { mode: 'timestamp' }),
  },
  (table) => [index('idx_verification_identifier').on(table.identifier)],
);

// ==========================================
// Aevin Domain Tables
// ==========================================
export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    category: text('category').notNull().default('Digital'),
    price: integer('price').notNull(),
    imageUrl: text('image_url'),
    deliveryType: text('delivery_type').notNull().default('unique_stock'), // 'unique_stock' | 'reusable_link'
    reusableContentEncrypted: text('reusable_content_encrypted'),
    useManualSoldCount: integer('use_manual_sold_count', { mode: 'boolean' }).notNull().default(false),
    manualSoldCount: integer('manual_sold_count').notNull().default(0),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_products_active_cat').on(table.isActive, table.category)],
);

export const productStocks = sqliteTable(
  'product_stocks',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    contentEncrypted: text('content_encrypted').notNull(),
    status: text('status').notNull().default('available'), // 'available' | 'reserved' | 'sold'
    reservedOrderId: text('reserved_order_id'),
    reservedUntil: integer('reserved_until'),
    soldAt: integer('sold_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_stocks_product_status').on(table.productId, table.status),
    index('idx_stocks_reserved_order').on(table.reservedOrderId),
  ],
);

export const coupons = sqliteTable('coupons', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').notNull(), // 'percent' | 'fixed'
  discountValue: integer('discount_value').notNull(),
  minPurchase: integer('min_purchase').notNull().default(0),
  maxDiscount: integer('max_discount'),
  maxUses: integer('max_uses'),
  usedCount: integer('used_count').notNull().default(0),
  expiresAt: integer('expires_at'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at').notNull(),
});

export const orders = sqliteTable(
  'orders',
  {
    id: text('id').primaryKey(),
    invoiceCode: text('invoice_code').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    userEmail: text('user_email').notNull(),
    userName: text('user_name').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'paid' | 'expired' | 'cancelled'
    subtotal: integer('subtotal').notNull(),
    discountAmount: integer('discount_amount').notNull().default(0),
    uniqueCode: integer('unique_code').notNull().default(0),
    totalAmount: integer('total_amount').notNull(),
    couponCode: text('coupon_code'),
    qrisPayload: text('qris_payload'),
    paymentMethod: text('payment_method').notNull().default('qris_dana'),
    paidAt: integer('paid_at'),
    expiresAt: integer('expires_at').notNull(),
    confirmedBy: text('confirmed_by'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_orders_user_created').on(table.userId, table.createdAt),
    index('idx_orders_pending_match').on(table.status, table.totalAmount, table.expiresAt),
  ],
);

export const orderItems = sqliteTable(
  'order_items',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: text('product_id').notNull(),
    productName: text('product_name').notNull(),
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
    deliveryType: text('delivery_type').notNull(),
  },
  (table) => [index('idx_order_items_order_id').on(table.orderId)],
);

export const orderDeliveries = sqliteTable(
  'order_deliveries',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: text('product_id').notNull(),
    productName: text('product_name').notNull(),
    contentEncrypted: text('content_encrypted').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idx_order_deliveries_order_id').on(table.orderId)],
);

export const storeSettings = sqliteTable('store_settings', {
  key: text('key').primaryKey(),
  valueEncrypted: text('value_encrypted').notNull(),
  isSecret: integer('is_secret', { mode: 'boolean' }).notNull().default(true),
  updatedAt: integer('updated_at').notNull(),
});

export const webhookLogs = sqliteTable(
  'webhook_logs',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').unique(),
    eventType: text('event_type').notNull(),
    invoiceCode: text('invoice_code'),
    amount: integer('amount'),
    signatureValid: integer('signature_valid', { mode: 'boolean' }).notNull(),
    httpStatus: integer('http_status').notNull(),
    processingMs: integer('processing_ms').notNull().default(0),
    rawPayload: text('raw_payload').notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idx_webhook_logs_created').on(table.createdAt)],
);

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    actorEmail: text('actor_email').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    meta: text('meta'),
    ipAddress: text('ip_address'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idx_audit_logs_created').on(table.createdAt)],
);

export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  windowStart: integer('window_start').notNull(),
});

export const supportTickets = sqliteTable(
  'support_tickets',
  {
    id: text('id').primaryKey(),
    ticketCode: text('ticket_code').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userEmail: text('user_email').notNull(),
    userName: text('user_name').notNull(),
    subject: text('subject').notNull(),
    category: text('category').notNull().default('lainnya'), // 'pembayaran' | 'produk' | 'lainnya'
    invoiceCode: text('invoice_code'),
    status: text('status').notNull().default('open'), // 'open' | 'closed'
    lastMessagePreview: text('last_message_preview').notNull().default(''),
    lastMessageAt: integer('last_message_at').notNull(),
    unreadByUser: integer('unread_by_user').notNull().default(0),
    unreadByAdmin: integer('unread_by_admin').notNull().default(0),
    closedAt: integer('closed_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_support_tickets_user_updated').on(table.userId, table.lastMessageAt),
    index('idx_support_tickets_status_updated').on(table.status, table.lastMessageAt),
  ],
);

export const supportMessages = sqliteTable(
  'support_messages',
  {
    id: text('id').primaryKey(),
    ticketId: text('ticket_id')
      .notNull()
      .references(() => supportTickets.id, { onDelete: 'cascade' }),
    senderRole: text('sender_role').notNull(), // 'user' | 'admin'
    senderName: text('sender_name').notNull(),
    senderEmail: text('sender_email').notNull(),
    message: text('message').notNull(),
    imageUrl: text('image_url'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idx_support_messages_ticket_created').on(table.ticketId, table.createdAt)],
);

export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    recipientScope: text('recipient_scope').notNull(), // 'buyer' | 'admin'
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // 'order_created' | 'order_paid' | 'order_expired' | 'order_cancelled' | 'payment_check' | 'ticket_created' | 'ticket_reply' | 'ticket_closed' | 'stock_low'
    title: text('title').notNull(),
    message: text('message').notNull(),
    linkUrl: text('link_url'),
    referenceId: text('reference_id'),
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_notifications_buyer').on(table.recipientScope, table.userId, table.createdAt),
    index('idx_notifications_admin').on(table.recipientScope, table.createdAt),
  ],
);
