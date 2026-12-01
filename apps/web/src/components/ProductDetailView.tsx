import {
  IconArrowLeft,
  IconBolt,
  IconCheck,
  IconChevronRight,
  IconLogin2,
  IconMessageCircle,
  IconMinus,
  IconPackage,
  IconPlus,
  IconReceipt,
  IconShare,
  IconShieldLock,
  IconShoppingCart,
  IconShoppingCartPlus,
  IconTag,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addStoredCartItem, readStoredCart } from '../lib/cartStorage';
import type { PublicProduct, SessionUser, StorePublicConfig } from '../types';
import BrandLogo from './BrandLogo';
import CartDrawerModal from './CartDrawerModal';
import NotificationBell from './NotificationBell';
import OrdersPreviewModal from './OrdersPreviewModal';
import SupportChatWidget from './SupportChatWidget';
import ThemeToggle from './ThemeToggle';

interface Props {
  product: PublicProduct;
  relatedProducts: PublicProduct[];
  initialUser: SessionUser | null;
  initialIsAdmin: boolean;
  initialConfig: StorePublicConfig;
}

interface SimpleOrder {
  id: string;
  invoiceCode: string;
  status: string;
  totalAmount: number;
}

function formatRp(n: number) {
  return `Rp ${n.toLocaleString('id-ID')}`;
}

export default function ProductDetailView({
  product: initialProduct,
  relatedProducts,
  initialUser,
  initialIsAdmin,
  initialConfig,
}: Props) {
  const [product, setProduct] = useState<PublicProduct>(initialProduct);
  const [productUnavailable, setProductUnavailable] = useState(false);
  const [stockPulsed, setStockPulsed] = useState(false);
  const [qty, setQty] = useState(1);
  const [cartCount, setCartCount] = useState(0);
  const [activeOrderCount, setActiveOrderCount] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [orders, setOrders] = useState<SimpleOrder[]>([]);
  const [chatPrefill, setChatPrefill] = useState<{
    key: number;
    subject: string;
    category?: 'pembayaran' | 'produk' | 'lainnya';
  } | null>(null);
  const syncInFlightRef = useRef(false);

  const outOfStock =
    productUnavailable || (product.deliveryType === 'unique_stock' && product.availableStock <= 0);
  const maxQty =
    product.deliveryType === 'reusable_link'
      ? 1
      : Math.min(20, Math.max(1, product.availableStock));

  const syncCartCount = useCallback(() => {
    const items = readStoredCart();
    setCartCount(items.reduce((sum, item) => sum + item.quantity, 0));
  }, []);

  useEffect(() => {
    syncCartCount();
    const onStorage = () => syncCartCount();
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [syncCartCount]);

  // Live silent sync every 5s while tab is visible + immediate sync on focus/online
  useEffect(() => {
    const syncProduct = async () => {
      if (syncInFlightRef.current) return;
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      syncInFlightRef.current = true;
      try {
        const res = await fetch(`/api/products/${encodeURIComponent(initialProduct.slug)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (res.status === 404) {
          setProductUnavailable(true);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; product?: PublicProduct };
        if (data.ok && data.product) {
          const fresh = data.product;
          setProductUnavailable(false);
          setProduct((prev) => {
            if (prev.availableStock !== fresh.availableStock || prev.soldCount !== fresh.soldCount) {
              setStockPulsed(true);
              window.setTimeout(() => setStockPulsed(false), 800);
            }
            return fresh;
          });
          const nextMax =
            fresh.deliveryType === 'reusable_link'
              ? 1
              : Math.min(20, Math.max(1, fresh.availableStock));
          setQty((cur) => Math.min(nextMax, Math.max(1, cur)));
        }
      } catch {
        // ignore transient poll errors
      } finally {
        syncInFlightRef.current = false;
      }
    };

    const interval = window.setInterval(() => {
      void syncProduct();
    }, 5000);

    const onWake = () => {
      void syncProduct();
    };

    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [initialProduct.slug]);

  const loadOrders = useCallback(async () => {
    if (!initialUser) return;
    try {
      const res = await fetch('/api/orders', { credentials: 'same-origin' });
      const data = (await res.json()) as { ok?: boolean; orders?: SimpleOrder[] };
      if (data.ok && Array.isArray(data.orders)) {
        setOrders(data.orders);
      }
    } catch {
      // ignore
    }
  }, [initialUser]);

  const handleAddToCart = () => {
    if (outOfStock) return;
    const next = addStoredCartItem(product.id, qty, maxQty);
    setCartCount(next.reduce((sum, item) => sum + item.quantity, 0));
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1400);
  };

  const handleBuyNow = () => {
    if (outOfStock) return;
    addStoredCartItem(product.id, qty, maxQty);
    window.location.href = '/checkout';
  };

  const handleShareLink = async () => {
    try {
      const url = window.location.href;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleAskAdmin = () => {
    if (!initialUser) {
      window.location.href = `/login?next=${encodeURIComponent(`/produk/${product.slug}`)}`;
      return;
    }
    setChatPrefill({
      key: Date.now(),
      subject: `Tanya produk: ${product.name}`,
      category: 'produk',
    });
  };

  const totalPrice = product.price * qty;

  return (
    <div className="flex min-h-screen flex-col">
      {/* Synchronized Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-base-300/80 bg-base-100/90 backdrop-blur-md">
        <div className="mx-auto flex h-15 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <a href="/" className="flex items-center gap-2.5">
            <BrandLogo size={26} />
            <span className="text-base font-bold tracking-tight">{initialConfig.storeName}</span>
          </a>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <ThemeToggle />

            {initialUser && (
              <NotificationBell
                scope="buyer"
                enabled={Boolean(initialUser)}
                onCountsChange={({ activeOrderCount: count }) => setActiveOrderCount(count)}
              />
            )}

            {initialUser && (
              <span className="tooltip tooltip-bottom th-tip-mobile-only" data-tip="Pesanan Saya">
                <button
                  type="button"
                  onClick={() => setOrdersOpen(true)}
                  aria-label={
                    activeOrderCount > 0 ? `Pesanan Saya (${activeOrderCount} aktif)` : 'Pesanan Saya'
                  }
                  className="btn btn-ghost btn-sm btn-square relative sm:w-auto sm:gap-1.5 sm:px-3 sm:text-xs sm:font-medium"
                >
                  <IconReceipt size={18} stroke={1.75} aria-hidden="true" />
                  <span className="hidden sm:inline">Pesanan</span>
                  {activeOrderCount > 0 && (
                    <span
                      key={activeOrderCount}
                      className="th-pop badge badge-warning badge-xs absolute -right-0.5 -top-0.5 min-w-4 px-1 font-bold tabular-nums sm:static"
                    >
                      {activeOrderCount > 99 ? '99+' : activeOrderCount}
                    </span>
                  )}
                </button>
              </span>
            )}

            {initialIsAdmin && (
              <span className="tooltip tooltip-bottom" data-tip="Panel Admin">
                <a
                  href="/admin"
                  aria-label="Panel Admin"
                  className="btn btn-ghost btn-sm btn-square text-base-content/75"
                >
                  <IconShieldLock size={19} stroke={1.75} aria-hidden="true" />
                </a>
              </span>
            )}

            <span className="tooltip tooltip-bottom" data-tip="Keranjang">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={cartCount > 0 ? `Keranjang (${cartCount} item)` : 'Buka keranjang'}
                className="btn btn-ghost btn-sm btn-square relative text-base-content/80"
              >
                <IconShoppingCart size={19} stroke={1.75} aria-hidden="true" />
                {cartCount > 0 && (
                  <span
                    key={cartCount}
                    className="th-pop badge badge-primary badge-xs absolute -right-0.5 -top-0.5 min-w-4 px-1 font-bold tabular-nums"
                  >
                    {cartCount > 99 ? '99+' : cartCount}
                  </span>
                )}
              </button>
            </span>

            {initialUser ? (
              <a
                href="/"
                className="btn btn-ghost btn-sm gap-2 px-1.5 sm:px-2"
                aria-label={initialUser.name}
              >
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                  {initialUser.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden max-w-24 truncate text-xs font-medium sm:inline">
                  {initialUser.name}
                </span>
              </a>
            ) : (
              <a
                href={`/login?next=${encodeURIComponent(`/produk/${product.slug}`)}`}
                className="btn btn-primary btn-sm gap-1.5 px-3 text-xs"
              >
                <IconLogin2 size={17} stroke={1.75} aria-hidden="true" />
                <span>Login</span>
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-28 sm:px-6 sm:py-9 sm:pb-12">
        {/* Back + Breadcrumb */}
        <div className="mb-5 flex flex-wrap items-center gap-1.5 text-xs text-base-content/60">
          <a href="/" className="inline-flex items-center gap-1 font-medium hover:text-primary">
            <IconArrowLeft size={14} stroke={1.75} aria-hidden="true" />
            <span>Katalog</span>
          </a>
          <IconChevronRight size={13} stroke={1.75} className="opacity-50" aria-hidden="true" />
          <span className="font-medium text-base-content/75">{product.category}</span>
          <IconChevronRight size={13} stroke={1.75} className="opacity-50" aria-hidden="true" />
          <span className="truncate font-semibold text-base-content">{product.name}</span>
        </div>

        {/* 2-Column Product Hero */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-8">
          {/* Left: Product Visual & Specs */}
          <div className="space-y-4 lg:col-span-7">
            <div className="overflow-hidden rounded-2xl border border-base-300 bg-base-100 shadow-xs">
              {product.imageUrl ? (
                <div className="aspect-square max-h-[440px] w-full overflow-hidden bg-base-200">
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    className={`h-full w-full object-cover ${
                      outOfStock ? 'opacity-65 grayscale-[30%]' : ''
                    }`}
                  />
                </div>
              ) : (
                <div className="flex aspect-square max-h-[440px] w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-primary/10 via-base-200 to-base-200/80 p-8 text-center">
                  <span className="flex size-16 items-center justify-center rounded-2xl bg-primary/15 text-xl font-extrabold text-primary shadow-xs">
                    {product.name.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="badge badge-outline border-base-300 bg-base-100/80 text-xs font-medium">
                    {product.category}
                  </span>
                </div>
              )}
            </div>

            {/* Key Product Attributes */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              <div className="rounded-box border border-base-300 bg-base-100 p-3 sm:p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] text-base-content/55">
                  <IconTag size={13} stroke={1.75} aria-hidden="true" />
                  <span>Kategori</span>
                </div>
                <div className="mt-1 truncate text-xs font-bold sm:text-sm">{product.category}</div>
              </div>
              <div className="rounded-box border border-base-300 bg-base-100 p-3 sm:p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] text-base-content/55">
                  <IconPackage size={13} stroke={1.75} aria-hidden="true" />
                  <span>Pengiriman</span>
                </div>
                <div className="mt-1 truncate text-xs font-bold sm:text-sm">
                  {product.deliveryType === 'reusable_link' ? 'Link Instan' : 'Kode / Akun'}
                </div>
              </div>
              <div className="rounded-box border border-base-300 bg-base-100 p-3 sm:p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] text-base-content/55">
                  <IconCheck size={13} stroke={1.75} aria-hidden="true" />
                  <span>Stok</span>
                </div>
                <div className="mt-1 truncate text-xs font-bold sm:text-sm">
                  {product.deliveryType === 'reusable_link'
                    ? 'Tersedia'
                    : outOfStock
                      ? 'Habis'
                      : `${product.availableStock} item`}
                </div>
              </div>
            </div>

            {/* Full Description (shown nicely in left column on desktop & mobile) */}
            {product.description && (
              <div className="rounded-box border border-base-300 bg-base-100 p-5">
                <h2 className="text-sm font-bold tracking-tight">Deskripsi Produk</h2>
                <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-base-content/75">
                  {product.description}
                </p>
              </div>
            )}
          </div>

          {/* Right: Sticky Purchase Card */}
          <aside className="rounded-2xl border border-base-300 bg-base-100 p-5 shadow-xs sm:p-6 lg:sticky lg:top-22 lg:col-span-5">
            {productUnavailable && (
              <div className="alert alert-warning mb-4 py-2.5 text-xs">
                <span>Produk ini sedang tidak tersedia.</span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="badge badge-primary badge-soft badge-sm font-medium">
                {product.category}
              </span>
              {product.deliveryType === 'reusable_link' ? (
                <span className="badge badge-success badge-soft badge-sm">Instan</span>
              ) : outOfStock ? (
                <span
                  className={`badge badge-error badge-soft badge-sm ${stockPulsed ? 'th-pop' : ''}`}
                >
                  Stok Habis
                </span>
              ) : (
                <span
                  className={`badge badge-success badge-soft badge-sm tabular-nums ${stockPulsed ? 'th-pop' : ''}`}
                >
                  Stok {product.availableStock}
                </span>
              )}
              <span
                className={`badge badge-ghost badge-sm tabular-nums ${stockPulsed ? 'th-pop' : ''}`}
              >
                {product.soldCount.toLocaleString('id-ID')} terjual
              </span>
            </div>

            <h1 className="mt-3 text-xl font-extrabold tracking-tight sm:text-2xl">
              {product.name}
            </h1>

            <div className="mt-3 text-2xl font-extrabold tracking-tight text-primary tabular-nums sm:text-3xl">
              {formatRp(product.price)}
            </div>

            <div className="divider my-4" />

            {/* Quantity Picker */}
            {!outOfStock && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-base-content/70">Jumlah</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={qty <= 1}
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    aria-label="Kurangi jumlah"
                    className="btn btn-outline btn-xs btn-square border-base-300"
                  >
                    <IconMinus size={14} stroke={1.75} aria-hidden="true" />
                  </button>
                  <span className="min-w-8 text-center text-sm font-bold tabular-nums">{qty}</span>
                  <button
                    type="button"
                    disabled={qty >= maxQty}
                    onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
                    aria-label="Tambah jumlah"
                    className="btn btn-outline btn-xs btn-square border-base-300"
                  >
                    <IconPlus size={14} stroke={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {qty > 1 && !outOfStock && (
              <div className="mt-3 flex items-center justify-between rounded-xl bg-base-200/70 px-3.5 py-2 text-xs">
                <span className="text-base-content/65">Subtotal ({qty} item)</span>
                <span className="font-bold text-primary tabular-nums">{formatRp(totalPrice)}</span>
              </div>
            )}

            {/* Desktop Primary CTA Buttons */}
            <div className="mt-5 hidden flex-col gap-2.5 sm:flex">
              <button
                type="button"
                disabled={outOfStock}
                onClick={handleBuyNow}
                className="btn btn-primary w-full gap-1.5"
              >
                <IconBolt size={17} stroke={1.75} aria-hidden="true" />
                <span>{outOfStock ? 'Stok Habis' : 'Beli Sekarang'}</span>
              </button>

              <button
                type="button"
                disabled={outOfStock}
                onClick={handleAddToCart}
                className={`btn w-full gap-1.5 ${
                  justAdded
                    ? 'btn-success text-success-content'
                    : 'btn-outline border-base-300'
                }`}
              >
                {justAdded ? (
                  <>
                    <IconCheck size={17} stroke={2} className="th-pop" aria-hidden="true" />
                    <span>Ditambahkan ke Keranjang</span>
                  </>
                ) : (
                  <>
                    <IconShoppingCartPlus size={17} stroke={1.75} aria-hidden="true" />
                    <span>Tambah ke Keranjang</span>
                  </>
                )}
              </button>
            </div>

            {/* Utility Actions: Tanya Admin & Salin Link */}
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-base-300/70 pt-4">
              <button
                type="button"
                onClick={handleAskAdmin}
                className="btn btn-ghost btn-sm gap-1.5 border border-base-300 text-xs"
              >
                <IconMessageCircle size={15} stroke={1.75} aria-hidden="true" />
                <span>Tanya Admin</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShareLink()}
                className="btn btn-ghost btn-sm gap-1.5 border border-base-300 text-xs"
              >
                {copiedLink ? (
                  <>
                    <IconCheck size={15} stroke={1.75} className="text-success" aria-hidden="true" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <IconShare size={15} stroke={1.75} aria-hidden="true" />
                    <span>Salin Link</span>
                  </>
                )}
              </button>
            </div>
          </aside>
        </div>

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <section className="mt-10 border-t border-base-300/80 pt-8">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold tracking-tight sm:text-lg">Produk Lainnya</h2>
              <a href="/" className="link link-primary text-xs font-medium">
                Lihat semua
              </a>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
              {relatedProducts.map((item) => {
                const itemOut = item.deliveryType === 'unique_stock' && item.availableStock <= 0;
                return (
                  <a
                    key={item.id}
                    href={`/produk/${item.slug}`}
                    className="group th-card card overflow-hidden border border-base-300 bg-base-100 hover:border-primary/40 hover:shadow-sm"
                  >
                    <div className="relative aspect-square w-full overflow-hidden bg-base-200">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          loading="lazy"
                          className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04] ${
                            itemOut ? 'opacity-60 grayscale-[35%]' : ''
                          }`}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary/10 via-base-200 to-base-200">
                          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/15 text-xs font-extrabold text-primary sm:size-12 sm:text-sm">
                            {item.name.slice(0, 2).toUpperCase()}
                          </span>
                        </div>
                      )}
                      <span
                        className={`badge badge-xs absolute right-2 top-2 border-0 shadow-xs backdrop-blur-sm ${
                          itemOut
                            ? 'bg-error/90 text-error-content'
                            : 'bg-base-100/90 text-base-content'
                        }`}
                      >
                        {item.deliveryType === 'reusable_link'
                          ? 'Instan'
                          : itemOut
                            ? 'Habis'
                            : `Stok ${item.availableStock}`}
                      </span>
                    </div>
                    <div className="card-body gap-1.5 p-3 sm:p-4">
                      <div className="flex items-center justify-between gap-2 text-[10.5px] text-base-content/55 sm:text-[11px]">
                        <span className="truncate font-medium">{item.category}</span>
                        <span className="shrink-0 tabular-nums">
                          {item.soldCount.toLocaleString('id-ID')} terjual
                        </span>
                      </div>
                      <h3 className="line-clamp-2 text-xs font-bold leading-snug group-hover:text-primary sm:text-sm">
                        {item.name}
                      </h3>
                      <div className="mt-auto pt-1 text-sm font-extrabold text-primary tabular-nums sm:text-base">
                        {formatRp(item.price)}
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* Mobile Sticky Bottom Buy Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-base-300 bg-base-100/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lg backdrop-blur-md sm:hidden">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-base-content/60">Total ({qty})</div>
            <div className="truncate text-sm font-extrabold text-primary tabular-nums">
              {formatRp(totalPrice)}
            </div>
          </div>
          <button
            type="button"
            disabled={outOfStock}
            onClick={handleAddToCart}
            aria-label="Tambah ke keranjang"
            className={`btn btn-sm btn-square border-base-300 ${
              justAdded ? 'btn-success text-success-content' : 'btn-outline'
            }`}
          >
            {justAdded ? (
              <IconCheck size={17} stroke={2} className="th-pop" aria-hidden="true" />
            ) : (
              <IconShoppingCartPlus size={17} stroke={1.75} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            disabled={outOfStock}
            onClick={handleBuyNow}
            className="btn btn-primary btn-sm gap-1.5 px-4"
          >
            <IconBolt size={15} stroke={1.75} aria-hidden="true" />
            <span>{outOfStock ? 'Habis' : 'Beli Sekarang'}</span>
          </button>
        </div>
      </div>

      <CartDrawerModal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        onCartChange={(totalQty) => setCartCount(totalQty)}
      />

      {initialUser && (
        <OrdersPreviewModal
          open={ordersOpen}
          onClose={() => setOrdersOpen(false)}
          onPendingCountChange={(count) => setActiveOrderCount(count)}
        />
      )}

      {/* Floating Support Chat Widget */}
      <SupportChatWidget
        user={initialUser}
        cartCount={cartCount}
        orders={orders}
        onEnsureOrders={() => {
          if (initialUser && orders.length === 0) void loadOrders();
        }}
        onRequireLogin={() => {
          window.location.href = `/login?next=${encodeURIComponent(`/produk/${product.slug}`)}`;
        }}
        prefillRequest={chatPrefill}
        bottomOffsetClass="bottom-20 sm:bottom-5"
      />
    </div>
  );
}
