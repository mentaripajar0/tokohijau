import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconLogin2,
  IconLogout,
  IconMinus,
  IconPackage,
  IconPlus,
  IconQrcode,
  IconReceipt,
  IconShieldLock,
  IconShoppingCart,
  IconTag,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readStoredCart, writeStoredCart } from '../lib/cartStorage';
import type { PublicProduct, SessionUser, StorePublicConfig } from '../types';
import BrandLogo from './BrandLogo';
import CartDrawerModal from './CartDrawerModal';
import LogoutConfirmModal from './LogoutConfirmModal';
import NotificationBell from './NotificationBell';
import OrdersPreviewModal from './OrdersPreviewModal';
import SupportChatWidget from './SupportChatWidget';
import ThemeToggle from './ThemeToggle';

interface CartItem {
  product: PublicProduct;
  quantity: number;
}

interface Props {
  initialUser: SessionUser | null;
  initialIsAdmin: boolean;
  initialConfig: StorePublicConfig;
}

function formatRp(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

export default function CheckoutPage({ initialUser, initialIsAdmin, initialConfig }: Props) {
  const [user] = useState<SessionUser | null>(initialUser);
  const [isAdmin] = useState(initialIsAdmin);
  const [config] = useState<StorePublicConfig>(initialConfig);

  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<CartItem[]>([]);
  const cartHydratedRef = useRef(false);
  const [stockNotice, setStockNotice] = useState('');
  const [activeOrderCount, setActiveOrderCount] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);

  const [couponInput, setCouponInput] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(
    null,
  );
  const [couponError, setCouponError] = useState('');

  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);

  const syncProductsAndCart = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/products', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { products?: PublicProduct[] };
      const fresh = data.products ?? [];

      const byId = new Map(fresh.map((p) => [p.id, p]));

      if (!cartHydratedRef.current) {
        cartHydratedRef.current = true;
        const stored = readStoredCart();
        const hydrated: CartItem[] = [];
        let adjusted = false;
        for (const entry of stored) {
          const prod = byId.get(entry.productId);
          if (!prod) {
            adjusted = true;
            continue;
          }
          const maxQty = prod.availableStock < 0 ? 20 : Math.min(20, prod.availableStock);
          if (maxQty <= 0) {
            adjusted = true;
            continue;
          }
          const qty = Math.min(entry.quantity, maxQty);
          if (qty !== entry.quantity) adjusted = true;
          hydrated.push({ product: prod, quantity: qty });
        }
        setCart(hydrated);
        if (adjusted) {
          setStockNotice('Beberapa jumlah produk disesuaikan dengan stok terbaru.');
        }
        return;
      }

      setCart((prev) => {
        if (prev.length === 0) return prev;
        let adjusted = false;
        const next: CartItem[] = [];
        for (const item of prev) {
          const prod = byId.get(item.product.id);
          if (!prod) {
            adjusted = true;
            continue;
          }
          const maxQty = prod.availableStock < 0 ? 20 : Math.min(20, prod.availableStock);
          if (maxQty <= 0) {
            adjusted = true;
            continue;
          }
          const qty = Math.min(item.quantity, maxQty);
          if (qty !== item.quantity) adjusted = true;
          next.push({ product: prod, quantity: qty });
        }
        if (adjusted) {
          setStockNotice('Stok berubah — jumlah di keranjang sudah diperbarui otomatis.');
        }
        return next;
      });
    } catch {
      // keep existing UI state on transient network glitch
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void syncProductsAndCart(false);
  }, [syncProductsAndCart]);

  // Keep stock fresh every 5 seconds while checkout tab is visible
  useEffect(() => {
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void syncProductsAndCart(true);
    };
    const timer = window.setInterval(tick, 5000);
    const onWake = () => {
      if (document.visibilityState === 'visible') void syncProductsAndCart(true);
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [syncProductsAndCart]);

  // Persist cart changes back to localStorage once hydrated
  useEffect(() => {
    if (!cartHydratedRef.current) return;
    writeStoredCart(cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })));
  }, [cart]);

  const cartCount = useMemo(() => cart.reduce((sum, c) => sum + c.quantity, 0), [cart]);
  const subtotal = useMemo(
    () => cart.reduce((sum, c) => sum + c.product.price * c.quantity, 0),
    [cart],
  );
  const discountAmount = appliedCoupon ? Math.min(subtotal, appliedCoupon.discountAmount) : 0;
  const estimatedTotal = Math.max(1000, subtotal - discountAmount);

  // Reset applied coupon when subtotal changes so discount stays accurate
  useEffect(() => {
    if (!appliedCoupon) return;
    if (subtotal <= 0) {
      setAppliedCoupon(null);
      return;
    }
  }, [subtotal, appliedCoupon]);

  const updateCartQty = (productId: string, delta: number) => {
    setCheckoutError('');
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const maxQty =
            item.product.availableStock < 0 ? 20 : Math.min(20, item.product.availableStock);
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          return { ...item, quantity: Math.min(maxQty, nextQty) };
        })
        .filter((x): x is CartItem => x !== null),
    );
    if (appliedCoupon) {
      setAppliedCoupon(null);
      setCouponError('');
    }
  };

  const removeItem = (productId: string) => {
    setCheckoutError('');
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
    if (appliedCoupon) {
      setAppliedCoupon(null);
      setCouponError('');
    }
  };

  const handleApplyCoupon = async () => {
    setCouponError('');
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setAppliedCoupon(null);
      return;
    }
    if (!user) {
      setCouponError('Masuk dengan Google terlebih dahulu untuk memakai kode kupon.');
      return;
    }
    setCouponBusy(true);
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        discountAmount?: number;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        setAppliedCoupon(null);
        setCouponError(data.error?.message ?? 'Kupon tidak valid.');
        return;
      }
      setAppliedCoupon({
        code: data.code ?? code,
        discountAmount: data.discountAmount ?? 0,
      });
    } catch {
      setCouponError('Gagal memeriksa kupon. Coba lagi.');
    } finally {
      setCouponBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoginBusy(true);
    setLoginError('');
    try {
      const res = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'google', callbackURL: '/checkout' }),
      });
      const data = (await res.json().catch(() => null)) as { url?: string; message?: string } | null;
      if (res.ok && data?.url) {
        window.location.href = data.url;
        return;
      }
      setLoginError(data?.message ?? 'Gagal memulai login Google.');
      setLoginBusy(false);
    } catch {
      setLoginError('Koneksi terputus saat login Google.');
      setLoginBusy(false);
    }
  };

  const handleCreateOrder = async () => {
    if (!user) {
      await handleGoogleSignIn();
      return;
    }
    if (cart.length === 0) return;

    setCheckoutBusy(true);
    setCheckoutError('');
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
          couponCode: appliedCoupon?.code,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        order?: { id: string };
        error?: { message?: string };
      };
      if (!res.ok || !data.order?.id) {
        setCheckoutError(data.error?.message ?? 'Checkout gagal diproses.');
        void syncProductsAndCart(true);
        return;
      }

      writeStoredCart([]);
      setCart([]);
      window.location.href = `/bayar/${encodeURIComponent(data.order.id)}`;
    } catch {
      setCheckoutError('Terjadi kesalahan jaringan saat membuat pesanan QRIS.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleSignOut = async () => {
    setLogoutBusy(true);
    try {
      await fetch('/api/auth/sign-out', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      window.location.href = '/';
    } finally {
      setLogoutBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      {/* Sticky Minimal Navbar */}
      <header className="sticky top-0 z-30 border-b border-base-300 bg-base-100/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <a
              href="/"
              className="btn btn-ghost btn-sm gap-1.5 px-2.5 text-base-content/75 hover:text-base-content"
            >
              <IconArrowLeft size={17} stroke={1.9} aria-hidden="true" />
              <span className="hidden sm:inline">Katalog</span>
            </a>
            <span className="h-5 w-px bg-base-300" aria-hidden="true" />
            <a href="/" className="flex items-center gap-2">
              <BrandLogo size={28} />
              <span className="text-base font-bold tracking-tight">{config.storeName}</span>
            </a>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <ThemeToggle />
            {user && (
              <NotificationBell
                scope="buyer"
                onCountsChange={({ activeOrderCount: count }) => setActiveOrderCount(count)}
              />
            )}

            {user && (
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

            {user ? (
              <div className="dropdown dropdown-end">
                <button
                  type="button"
                  tabIndex={0}
                  aria-label={`Menu akun ${user.name}`}
                  className="btn btn-ghost btn-sm gap-2 px-2"
                >
                  {user.image ? (
                    <img
                      src={user.image}
                      alt={user.name}
                      className="size-7 rounded-full border border-base-300 object-cover"
                    />
                  ) : (
                    <span className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                      {user.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden max-w-24 truncate text-xs font-medium sm:inline">
                    {user.name}
                  </span>
                </button>
                <ul
                  tabIndex={0}
                  className="dropdown-content menu z-50 mt-2 w-52 rounded-box border border-base-300 bg-base-100 p-1.5 text-sm shadow-lg"
                >
                  <li className="menu-title px-2.5 py-1 text-[11px]">{user.email}</li>
                  <li>
                    <a href="/pesanan">
                      <IconReceipt size={16} stroke={1.75} aria-hidden="true" />
                      <span>Pesanan Saya</span>
                    </a>
                  </li>
                  {isAdmin && (
                    <li>
                      <a href="/admin">
                        <IconShieldLock size={16} stroke={1.75} aria-hidden="true" />
                        <span>Panel Admin</span>
                      </a>
                    </li>
                  )}
                  <li className="mt-1 border-t border-base-300 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        (document.activeElement as HTMLElement | null)?.blur();
                        setLogoutOpen(true);
                      }}
                      className="text-error"
                    >
                      <IconLogout size={16} stroke={1.75} aria-hidden="true" />
                      <span>Keluar</span>
                    </button>
                  </li>
                </ul>
              </div>
            ) : (
              <a href="/login?next=/checkout" className="btn btn-primary btn-sm gap-1.5 px-3.5">
                <IconLogin2 size={16} stroke={1.8} aria-hidden="true" />
                <span>Masuk</span>
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {/* Progress Steps */}
        <div className="mb-6 rounded-2xl border border-base-300 bg-base-100 px-4 py-4 sm:px-6">
          <ul className="steps steps-horizontal w-full text-xs sm:text-sm">
            <li className="step step-primary font-semibold">Ringkasan</li>
            <li className="step text-base-content/55">Pembayaran QRIS</li>
            <li className="step text-base-content/55">Selesai</li>
          </ul>
        </div>

        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Checkout</h1>
            <p className="mt-0.5 text-sm text-base-content/60">
              {loading
                ? 'Memuat keranjang...'
                : cartCount > 0
                  ? `${cartCount} item siap diproses dengan QRIS otomatis`
                  : 'Keranjang belanja Anda masih kosong'}
            </p>
          </div>
        </div>

        {stockNotice && (
          <div className="th-fade-up alert alert-warning mb-5 flex items-center justify-between text-sm">
            <span>{stockNotice}</span>
            <button
              type="button"
              onClick={() => setStockNotice('')}
              aria-label="Tutup pemberitahuan"
              className="btn btn-ghost btn-sm btn-square"
            >
              <IconX size={16} stroke={1.8} aria-hidden="true" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className="skeleton h-32 w-full rounded-2xl" />
              <div className="skeleton h-28 w-full rounded-2xl" />
            </div>
            <div className="lg:col-span-5">
              <div className="skeleton h-72 w-full rounded-2xl" />
            </div>
          </div>
        ) : cart.length === 0 ? (
          <div className="th-fade-up rounded-2xl border border-base-300 bg-base-100 px-6 py-14 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-base-200 text-base-content/45">
              <IconShoppingCart size={28} stroke={1.6} aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-lg font-bold">Keranjang masih kosong</h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-base-content/60">
              Pilih produk digital dari katalog terlebih dahulu untuk melanjutkan checkout.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <a href="/" className="btn btn-primary h-12 gap-2 px-6 text-sm font-semibold">
                <IconPackage size={18} stroke={1.8} aria-hidden="true" />
                <span>Lihat Katalog Produk</span>
              </a>
              {user && (
                <a
                  href="/pesanan"
                  className="btn btn-outline h-12 gap-2 border-base-300 px-6 text-sm font-semibold"
                >
                  <IconReceipt size={18} stroke={1.8} aria-hidden="true" />
                  <span>Pesanan Saya</span>
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Left Column: Items & Coupon */}
            <div className="space-y-5 lg:col-span-7">
              <section className="rounded-2xl border border-base-300 bg-base-100 p-4 sm:p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-bold tracking-tight">Produk Dipilih ({cartCount})</h2>
                  <a href="/" className="link link-primary text-xs font-medium no-underline hover:underline">
                    + Tambah produk lain
                  </a>
                </div>

                <ul className="divide-y divide-base-300">
                  {cart.map((item) => {
                    const maxQty =
                      item.product.availableStock < 0
                        ? 20
                        : Math.min(20, item.product.availableStock);
                    return (
                      <li key={item.product.id} className="py-4 first:pt-0 last:pb-0">
                        <div className="flex gap-3.5 sm:gap-4">
                          <a
                            href={`/produk/${item.product.slug}`}
                            className="aspect-square size-20 shrink-0 overflow-hidden rounded-xl border border-base-300 bg-base-200 sm:size-22"
                          >
                            {item.product.imageUrl ? (
                              <img
                                src={item.product.imageUrl}
                                alt={item.product.name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-base-content/30">
                                <IconPackage size={24} stroke={1.5} aria-hidden="true" />
                              </div>
                            )}
                          </a>

                          <div className="flex min-w-0 flex-1 flex-col justify-between">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <a
                                  href={`/produk/${item.product.slug}`}
                                  className="line-clamp-2 text-sm font-semibold leading-snug hover:text-primary sm:text-base"
                                >
                                  {item.product.name}
                                </a>
                                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-base-content/60">
                                  <span className="tabular-nums">{formatRp(item.product.price)} / item</span>
                                  <span>•</span>
                                  <span>
                                    {item.product.availableStock < 0
                                      ? 'Stok tersedia'
                                      : `Sisa stok ${item.product.availableStock}`}
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => removeItem(item.product.id)}
                                aria-label={`Hapus ${item.product.name}`}
                                className="btn btn-ghost btn-square h-10 w-10 shrink-0 text-base-content/55 hover:bg-error/10 hover:text-error"
                              >
                                <IconTrash size={18} stroke={1.75} aria-hidden="true" />
                              </button>
                            </div>

                            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                              <div className="inline-flex items-center rounded-xl border border-base-300 bg-base-200/60 p-0.5">
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(item.product.id, -1)}
                                  aria-label={`Kurangi jumlah ${item.product.name}`}
                                  className="btn btn-ghost btn-square h-9 w-9"
                                >
                                  <IconMinus size={16} stroke={2} aria-hidden="true" />
                                </button>
                                <span className="min-w-10 text-center text-sm font-bold tabular-nums">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  disabled={item.quantity >= maxQty}
                                  onClick={() => updateCartQty(item.product.id, 1)}
                                  aria-label={`Tambah jumlah ${item.product.name}`}
                                  className="btn btn-ghost btn-square h-9 w-9"
                                >
                                  <IconPlus size={16} stroke={2} aria-hidden="true" />
                                </button>
                              </div>

                              <div className="text-base font-bold text-primary tabular-nums">
                                {formatRp(item.product.price * item.quantity)}
                              </div>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>

              {/* Coupon Card */}
              <section className="rounded-2xl border border-base-300 bg-base-100 p-4 sm:p-6">
                <div className="mb-3 flex items-center gap-2">
                  <IconTag size={18} stroke={1.8} className="text-primary" aria-hidden="true" />
                  <h2 className="text-base font-bold tracking-tight">Kode Kupon</h2>
                  <span className="text-xs text-base-content/50">(opsional)</span>
                </div>

                {appliedCoupon ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success/10 px-4 py-3">
                    <div className="flex items-center gap-2 text-sm text-success">
                      <IconCheck size={18} stroke={2.2} aria-hidden="true" />
                      <span>
                        Kupon <strong className="font-mono">{appliedCoupon.code}</strong> aktif (hemat{' '}
                        <strong className="tabular-nums">{formatRp(appliedCoupon.discountAmount)}</strong>)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedCoupon(null);
                        setCouponInput('');
                        setCouponError('');
                      }}
                      className="btn btn-ghost btn-sm h-9 text-error hover:bg-error/10"
                    >
                      Hapus
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="text"
                      placeholder="Masukkan kode kupon"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleApplyCoupon();
                        }
                      }}
                      className="input h-11 w-full flex-1 text-sm uppercase placeholder:normal-case"
                    />
                    <button
                      type="button"
                      disabled={couponBusy || !couponInput.trim()}
                      onClick={() => void handleApplyCoupon()}
                      className="btn btn-neutral h-11 gap-2 px-6 text-sm font-semibold sm:w-auto"
                    >
                      {couponBusy ? (
                        <span className="loading loading-spinner loading-sm" />
                      ) : (
                        <IconTag size={16} stroke={1.8} aria-hidden="true" />
                      )}
                      <span>Pakai Kupon</span>
                    </button>
                  </div>
                )}

                {couponError && <p className="mt-2 text-xs text-error">{couponError}</p>}
              </section>
            </div>

            {/* Right Column: Sticky Order Summary & Primary CTA */}
            <aside className="lg:sticky lg:top-24 lg:col-span-5">
              <div className="rounded-2xl border border-base-300 bg-base-100 p-5 shadow-xs sm:p-6">
                <h2 className="text-base font-bold tracking-tight">Ringkasan Pembayaran</h2>

                {!config.qrisConfigured && (
                  <div className="alert alert-warning mt-4 text-xs">
                    <span>Pembayaran QRIS belum diatur oleh admin.</span>
                  </div>
                )}

                <div className="mt-4 space-y-2.5 text-sm">
                  <div className="flex justify-between text-base-content/75">
                    <span>Subtotal ({cartCount} item)</span>
                    <span className="font-medium tabular-nums">{formatRp(subtotal)}</span>
                  </div>
                  {discountAmount > 0 && (
                    <div className="flex justify-between text-success">
                      <span>Diskon Kupon</span>
                      <span className="font-medium tabular-nums">-{formatRp(discountAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs text-base-content/60">
                    <span>Kode Unik QRIS</span>
                    <span>+Rp 1 – Rp 999</span>
                  </div>
                </div>

                <div className="divider my-4" />

                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-base-content/80">Estimasi Total</span>
                  <span className="text-2xl font-extrabold text-primary tabular-nums">
                    {formatRp(estimatedTotal)}
                  </span>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-base-content/55">
                  Stok otomatis dikunci selama <strong>10 menit</strong> setelah kode QRIS dibuat. Produk digital langsung dikirim begitu pembayaran terkonfirmasi.
                </p>

                {(checkoutError || loginError) && (
                  <div className="alert alert-error mt-4 text-xs">
                    <span>{checkoutError || loginError}</span>
                  </div>
                )}

                <div className="mt-5 space-y-2.5">
                  {user ? (
                    <button
                      type="button"
                      disabled={checkoutBusy || !config.qrisConfigured}
                      onClick={() => void handleCreateOrder()}
                      className="btn btn-primary h-12 w-full gap-2 text-base font-semibold"
                    >
                      {checkoutBusy ? (
                        <span className="loading loading-spinner loading-sm" />
                      ) : (
                        <IconQrcode size={20} stroke={1.85} aria-hidden="true" />
                      )}
                      <span>{checkoutBusy ? 'Membuat QRIS...' : 'Buat QRIS & Bayar'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={loginBusy || !config.googleAuthConfigured}
                      onClick={() => void handleGoogleSignIn()}
                      className="btn btn-primary h-12 w-full gap-2 text-base font-semibold"
                    >
                      {loginBusy ? (
                        <span className="loading loading-spinner loading-sm" />
                      ) : (
                        <IconLogin2 size={20} stroke={1.85} aria-hidden="true" />
                      )}
                      <span>
                        {loginBusy ? 'Mengarahkan ke Google...' : 'Masuk dengan Google untuk Bayar'}
                      </span>
                    </button>
                  )}

                  <a
                    href="/"
                    className="btn btn-ghost h-11 w-full gap-1.5 text-sm font-medium text-base-content/75"
                  >
                    <span>Kembali ke Katalog</span>
                    <IconArrowRight size={16} stroke={1.8} aria-hidden="true" />
                  </a>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      <CartDrawerModal
        open={cartOpen}
        onClose={() => {
          setCartOpen(false);
          cartHydratedRef.current = false;
          void syncProductsAndCart(true);
        }}
      />

      {user && (
        <OrdersPreviewModal
          open={ordersOpen}
          onClose={() => setOrdersOpen(false)}
          onPendingCountChange={(count) => setActiveOrderCount(count)}
        />
      )}

      <LogoutConfirmModal
        open={logoutOpen}
        busy={logoutBusy}
        onClose={() => setLogoutOpen(false)}
        onConfirm={handleSignOut}
      />

      <SupportChatWidget
        user={user}
        cartCount={cartCount}
        orders={[]}
        onEnsureOrders={() => {}}
        onRequireLogin={() => {
          window.location.href = '/login?next=/checkout';
        }}
      />
    </div>
  );
}
