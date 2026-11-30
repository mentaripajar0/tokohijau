import {
  IconArrowRight,
  IconBolt,
  IconBrandTelegram,
  IconCheck,
  IconCopy,
  IconFileText,
  IconHelpCircle,
  IconLogin2,
  IconLogout,
  IconMinus,
  IconPlus,
  IconQrcode,
  IconReceipt,
  IconRefresh,
  IconSearch,
  IconShieldCheck,
  IconShieldLock,
  IconShoppingCart,
  IconShoppingCartPlus,
  IconTag,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PublicProduct, SessionUser, StorePublicConfig } from '../types';
import BottomSheetModal from './BottomSheetModal';
import ThemeToggle from './ThemeToggle';

interface CartEntry {
  product: PublicProduct;
  quantity: number;
}

interface OrderDelivery {
  id: string;
  productName: string;
  content: string;
}

interface BuyerOrder {
  id: string;
  invoiceCode: string;
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  subtotal: number;
  discountAmount: number;
  uniqueCode: number;
  totalAmount: number;
  couponCode: string | null;
  expiresAt: number;
  paidAt: number | null;
  createdAt: number;
  qrisSvg: string | null;
  items: Array<{
    productId: string;
    productName: string;
    unitPrice: number;
    quantity: number;
  }>;
  deliveries: OrderDelivery[];
}

interface Props {
  initialUser: SessionUser | null;
  initialIsAdmin: boolean;
  initialConfig: StorePublicConfig;
}

function formatRp(n: number): string {
  return `Rp ${n.toLocaleString('id-ID')}`;
}

function formatDate(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCountdown(expiresAt: number, nowSec: number): string {
  const diff = Math.max(0, expiresAt - nowSec);
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function StorefrontApp({ initialUser, initialIsAdmin, initialConfig }: Props) {
  const [user, setUser] = useState<SessionUser | null>(initialUser);
  const [isAdmin] = useState<boolean>(initialIsAdmin);
  const [config] = useState<StorePublicConfig>(initialConfig);

  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [search, setSearch] = useState('');

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'summary' | 'qris' | 'done'>('summary');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [couponError, setCouponError] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [submittingCheckout, setSubmittingCheckout] = useState(false);
  const [activeOrder, setActiveOrder] = useState<BuyerOrder | null>(null);

  const [ordersOpen, setOrdersOpen] = useState(false);
  const [orders, setOrders] = useState<BuyerOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const [loginOpen, setLoginOpen] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [faqOpen, setFaqOpen] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [notifyingAdmin, setNotifyingAdmin] = useState(false);
  const [qrisStatusMsg, setQrisStatusMsg] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  const fetchProducts = useCallback(async () => {
    setLoadingProducts(true);
    try {
      const res = await fetch('/api/products', { credentials: 'same-origin' });
      const data = (await res.json()) as { ok?: boolean; products?: PublicProduct[] };
      if (data.ok && Array.isArray(data.products)) {
        setProducts(data.products);
      }
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    if (!user) return;
    setLoadingOrders(true);
    try {
      const res = await fetch('/api/orders', { credentials: 'same-origin' });
      const data = (await res.json()) as { ok?: boolean; orders?: BuyerOrder[] };
      if (data.ok && Array.isArray(data.orders)) {
        setOrders(data.orders);
      }
    } finally {
      setLoadingOrders(false);
    }
  }, [user]);

  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);

  // Countdown tick while QRIS modal is active
  useEffect(() => {
    if (!checkoutOpen || checkoutStep !== 'qris') return;
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [checkoutOpen, checkoutStep]);

  // Live 5-second polling for active pending QRIS order
  useEffect(() => {
    if (!checkoutOpen || checkoutStep !== 'qris' || !activeOrder) return;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`/api/orders/${activeOrder.id}`, { credentials: 'same-origin' });
        const data = (await res.json()) as { ok?: boolean; order?: BuyerOrder };
        if (data.ok && data.order) {
          setActiveOrder(data.order);
          if (data.order.status === 'paid') {
            setCheckoutStep('done');
            void fetchProducts();
            void fetchOrders();
          } else if (data.order.status === 'expired' || data.order.status === 'cancelled') {
            void fetchProducts();
          }
        }
      } catch {
        // ignore transient poll errors
      }
    }, 5000);
    return () => clearInterval(poll);
  }, [checkoutOpen, checkoutStep, activeOrder, fetchProducts, fetchOrders]);

  const categories = useMemo(() => {
    const set = new Set<string>(['Semua']);
    for (const p of products) set.add(p.category || 'Digital');
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const tokens = search
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return products.filter((p) => {
      const catOk = selectedCategory === 'Semua' || p.category === selectedCategory;
      if (!catOk) return false;
      if (tokens.length === 0) return true;
      const haystack = `${p.name} ${p.description} ${p.category} ${p.price}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [products, selectedCategory, search]);

  const cartCount = cart.reduce((acc, item) => acc + item.quantity, 0);
  const subtotal = cart.reduce((acc, item) => acc + item.product.price * item.quantity, 0);
  const discountAmount = appliedCoupon?.discountAmount ?? 0;
  const estimatedTotal = Math.max(0, subtotal - discountAmount);

  const openCheckoutFlow = () => {
    if (!user) {
      setLoginOpen(true);
      return;
    }
    setCheckoutStep('summary');
    setCheckoutError('');
    setQrisStatusMsg(null);
    setActiveOrder(null);
    setCheckoutOpen(true);
  };

  const addToCart = (product: PublicProduct, openCheckoutImmediately = false) => {
    if (product.deliveryType === 'unique_stock' && product.availableStock <= 0) return;

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === product.id);
      if (idx >= 0) {
        const maxQty = product.deliveryType === 'reusable_link' ? 1 : product.availableStock;
        const nextQty = Math.min(maxQty, prev[idx].quantity + 1);
        return prev.map((c, i) => (i === idx ? { ...c, quantity: nextQty } : c));
      }
      return [...prev, { product, quantity: 1 }];
    });
    setAppliedCoupon(null);

    if (openCheckoutImmediately) {
      openCheckoutFlow();
    } else {
      setJustAddedId(product.id);
      setTimeout(() => setJustAddedId((cur) => (cur === product.id ? null : cur)), 1200);
    }
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((entry) => {
          if (entry.product.id !== productId) return entry;
          const maxQty =
            entry.product.deliveryType === 'reusable_link' ? 1 : entry.product.availableStock;
          const next = entry.quantity + delta;
          if (next <= 0) return null;
          return { ...entry, quantity: Math.min(maxQty, next) };
        })
        .filter((x): x is CartEntry => x !== null),
    );
    setAppliedCoupon(null);
  };

  const handleGoogleSignIn = async () => {
    setLoginBusy(true);
    setLoginError('');
    try {
      const res = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ provider: 'google', callbackURL: '/' }),
      });
      const data = (await res.json()) as {
        url?: string;
        error?: { message?: string };
        message?: string;
      };
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      throw new Error(data.error?.message ?? data.message ?? 'Gagal memulai login Google.');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal memulai login Google.');
      setLoginBusy(false);
    }
  };

  const handleSignOut = async () => {
    await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'same-origin' });
    setUser(null);
    setOrders([]);
    window.location.reload();
  };

  const handleApplyCoupon = async () => {
    if (!couponInput.trim() || subtotal <= 0) return;
    setCouponError('');
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ code: couponInput.trim(), subtotal }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        discountAmount?: number;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.code) {
        setAppliedCoupon(null);
        setCouponError(data.error?.message ?? 'Kupon tidak valid.');
        return;
      }
      setAppliedCoupon({ code: data.code, discountAmount: data.discountAmount ?? 0 });
    } catch {
      setCouponError('Gagal memeriksa kupon.');
    }
  };

  const handleCreateCheckout = async () => {
    if (!user) {
      setCheckoutOpen(false);
      setLoginOpen(true);
      return;
    }
    if (cart.length === 0) return;
    setSubmittingCheckout(true);
    setCheckoutError('');
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
          couponCode: appliedCoupon?.code ?? null,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        order?: BuyerOrder;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.order) {
        throw new Error(data.error?.message ?? 'Gagal membuat transaksi QRIS.');
      }
      setActiveOrder({ ...data.order, items: [], deliveries: [] });
      setCart([]);
      setAppliedCoupon(null);
      setCouponInput('');
      setQrisStatusMsg(null);
      setCheckoutStep('qris');
      void fetchProducts();
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Gagal membuat pesanan.');
    } finally {
      setSubmittingCheckout(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    await fetch(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    setCheckoutOpen(false);
    setActiveOrder(null);
    setQrisStatusMsg(null);
    void fetchProducts();
    void fetchOrders();
  };

  const handleManualStatusCheck = async () => {
    if (!activeOrder) return;
    setCheckingStatus(true);
    setQrisStatusMsg(null);
    try {
      const res = await fetch(`/api/orders/${activeOrder.id}`, { credentials: 'same-origin' });
      const data = (await res.json()) as { ok?: boolean; order?: BuyerOrder };
      if (data.ok && data.order) {
        setActiveOrder(data.order);
        if (data.order.status === 'paid') {
          setCheckoutStep('done');
          void fetchProducts();
          void fetchOrders();
          return;
        }
        if (data.order.status === 'expired' || data.order.status === 'cancelled') {
          setQrisStatusMsg({
            type: 'error',
            text: 'Pesanan sudah kedaluwarsa atau dibatalkan.',
          });
          void fetchProducts();
          return;
        }
      }
      setQrisStatusMsg({
        type: 'info',
        text: 'Pembayaran belum terdeteksi. Sistem terus memeriksa otomatis setiap 5 detik.',
      });
    } catch {
      setQrisStatusMsg({ type: 'error', text: 'Gagal memeriksa status. Coba lagi sebentar.' });
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleNotifyAdminPaid = async () => {
    if (!activeOrder) return;
    setNotifyingAdmin(true);
    setQrisStatusMsg(null);
    try {
      const res = await fetch(`/api/orders/${activeOrder.id}/notify-paid`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        alreadyPaid?: boolean;
        message?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        setQrisStatusMsg({
          type: 'error',
          text: data.error?.message ?? 'Gagal mengirim permintaan cek ke admin.',
        });
        return;
      }
      if (data.alreadyPaid) {
        await handleManualStatusCheck();
        return;
      }
      setQrisStatusMsg({
        type: 'success',
        text:
          data.message ??
          'Notifikasi terkirim ke Telegram admin. Layar ini akan otomatis lunas begitu dikonfirmasi.',
      });
    } catch {
      setQrisStatusMsg({ type: 'error', text: 'Gagal menghubungi server.' });
    } finally {
      setNotifyingAdmin(false);
    }
  };

  const copyText = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
  };

  return (
    <div className="flex min-h-screen flex-col">
      {/* Clean 1-Line Sticky Navbar */}
      <header className="sticky top-0 z-30 border-b border-base-300 bg-base-100/90 backdrop-blur-md">
        <div className="mx-auto flex h-15 max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
          <a href="/" className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-xs font-extrabold text-primary-content">
              TH
            </span>
            <span className="text-[15px] font-bold tracking-tight">{config.storeName}</span>
          </a>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <ThemeToggle />

            {user && (
              <span className="tooltip tooltip-bottom th-tip-mobile-only" data-tip="Pesanan Saya">
                <button
                  type="button"
                  onClick={() => {
                    setOrdersOpen(true);
                    void fetchOrders();
                  }}
                  aria-label="Pesanan Saya"
                  className="btn btn-ghost btn-sm btn-square sm:w-auto sm:gap-1.5 sm:px-3 sm:text-xs sm:font-medium"
                >
                  <IconReceipt size={18} stroke={1.75} aria-hidden="true" />
                  <span className="hidden sm:inline">Pesanan</span>
                </button>
              </span>
            )}

            {isAdmin && (
              <span className="tooltip tooltip-bottom th-tip-mobile-only" data-tip="Panel Admin">
                <a
                  href="/admin"
                  aria-label="Panel Admin"
                  className="btn btn-ghost btn-sm btn-square text-primary sm:w-auto sm:gap-1.5 sm:px-3 sm:text-xs sm:font-semibold"
                >
                  <IconShieldLock size={18} stroke={1.75} aria-hidden="true" />
                  <span className="hidden sm:inline">Admin</span>
                </a>
              </span>
            )}

            <span className="tooltip tooltip-bottom" data-tip="Keranjang">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="btn btn-ghost btn-sm btn-square relative"
                aria-label="Keranjang belanja"
              >
                <IconShoppingCart size={18} stroke={1.75} aria-hidden="true" />
                {cartCount > 0 && (
                  <span
                    key={cartCount}
                    className="th-pop badge badge-primary badge-xs absolute -right-0.5 -top-0.5 tabular-nums"
                  >
                    {cartCount}
                  </span>
                )}
              </button>
            </span>

            {user ? (
              <div className="dropdown dropdown-end">
                <span className="tooltip tooltip-bottom tooltip-end th-tip-mobile-only" data-tip={user.name}>
                  <button
                    type="button"
                    tabIndex={0}
                    className="btn btn-ghost btn-sm gap-2 px-1.5 sm:px-2"
                    aria-label="Menu akun"
                  >
                    <span className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                      {user.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="hidden max-w-24 truncate text-xs font-medium sm:inline">
                      {user.name}
                    </span>
                  </button>
                </span>
                <ul
                  tabIndex={0}
                  className="menu dropdown-content z-40 mt-2 w-56 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg"
                >
                  <li className="menu-title px-2.5 py-1 text-[11px]">{user.email}</li>
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setOrdersOpen(true);
                        void fetchOrders();
                      }}
                    >
                      <IconReceipt size={16} stroke={1.75} aria-hidden="true" />
                      <span>Pesanan Saya</span>
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => setFaqOpen(true)}>
                      <IconHelpCircle size={16} stroke={1.75} aria-hidden="true" />
                      <span>Bantuan &amp; FAQ</span>
                    </button>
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
                    <button type="button" onClick={handleSignOut} className="text-error">
                      <IconLogout size={16} stroke={1.75} aria-hidden="true" />
                      <span>Keluar</span>
                    </button>
                  </li>
                </ul>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                aria-label="Login"
                className="btn btn-primary btn-sm gap-1.5 px-3 text-xs"
              >
                <IconLogin2 size={17} stroke={1.75} aria-hidden="true" />
                <span>Login</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Catalog Area */}
      <main className={`mx-auto w-full max-w-5xl flex-1 px-4 py-7 sm:px-6 sm:py-10 ${cartCount > 0 ? 'pb-28' : ''}`}>
        {/* Minimal Catalog Header + Instant Live Search */}
        <div className="th-fade-up mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Katalog Digital</h1>
            <p className="mt-1 text-sm text-base-content/65">{config.tagline}</p>
          </div>

          <label className="input input-sm flex w-full items-center gap-2 border-base-300 bg-base-100 sm:w-72">
            <IconSearch size={16} stroke={1.75} className="shrink-0 opacity-50" aria-hidden="true" />
            <input
              type="text"
              inputMode="search"
              placeholder="Ketik untuk cari produk..."
              aria-label="Cari produk secara langsung"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="grow text-sm"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Hapus pencarian"
                className="btn btn-ghost btn-xs btn-circle h-5 min-h-0 w-5 opacity-70 hover:opacity-100"
              >
                <IconX size={13} stroke={1.75} aria-hidden="true" />
              </button>
            )}
          </label>
        </div>

        {/* Category Pills */}
        {categories.length > 1 && (
          <div className="th-scroll-pills mb-4 flex gap-1.5 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`btn btn-xs shrink-0 rounded-full px-3.5 ${
                  selectedCategory === cat
                    ? 'btn-primary'
                    : 'btn-ghost border border-base-300 bg-base-100 text-base-content/75'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {/* Instant Search Result Indicator */}
        {search.trim() && !loadingProducts && (
          <div className="mb-4 flex items-center justify-between text-xs text-base-content/65">
            <span>
              Ditemukan <strong className="text-base-content">{filteredProducts.length}</strong> produk untuk{' '}
              <span className="font-semibold text-base-content">&ldquo;{search.trim()}&rdquo;</span>
              {selectedCategory !== 'Semua' ? ` di kategori ${selectedCategory}` : ''}
            </span>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedCategory('Semua');
              }}
              className="link link-primary font-medium"
            >
              Reset
            </button>
          </div>
        )}

        {/* Product Grid */}
        {loadingProducts ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-60 w-full rounded-box" />
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="th-fade-up rounded-box border border-base-300 bg-base-100 px-6 py-14 text-center">
            <p className="text-base font-semibold">
              {search.trim() ? 'Produk tidak ditemukan' : 'Belum ada produk tersedia'}
            </p>
            <p className="mt-1.5 text-sm text-base-content/60">
              {search.trim()
                ? 'Coba kata kunci lain atau lihat semua kategori.'
                : isAdmin
                  ? 'Tambahkan produk pertama Anda melalui Panel Admin.'
                  : 'Produk digital baru akan segera hadir di sini.'}
            </p>
            {search.trim() ? (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {selectedCategory !== 'Semua' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('Semua')}
                    className="btn btn-primary btn-sm"
                  >
                    Cari di Semua Kategori
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setSelectedCategory('Semua');
                  }}
                  className="btn btn-ghost btn-sm border border-base-300"
                >
                  Reset Pencarian
                </button>
              </div>
            ) : (
              isAdmin && (
                <a href="/admin/produk" className="btn btn-primary btn-sm mt-5 gap-1.5">
                  <IconPlus size={16} stroke={1.75} aria-hidden="true" />
                  <span>Tambah Produk</span>
                </a>
              )
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product, index) => {
              const outOfStock =
                product.deliveryType === 'unique_stock' && product.availableStock <= 0;
              const justAdded = justAddedId === product.id;
              return (
                <article
                  key={product.id}
                  style={{ '--stagger-i': index } as React.CSSProperties}
                  className="th-fade-up th-card card border border-base-300 bg-base-100 hover:border-primary/40 hover:shadow-sm"
                >
                  {product.imageUrl ? (
                    <figure className="h-42 overflow-hidden bg-base-200">
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                      />
                    </figure>
                  ) : (
                    <div className="flex h-28 items-center justify-between border-b border-base-300/70 bg-base-200/70 px-5">
                      <span className="text-xs font-semibold tracking-wide text-base-content/55 uppercase">
                        {product.category}
                      </span>
                      <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-sm font-bold text-primary">
                        {product.name.slice(0, 2).toUpperCase()}
                      </span>
                    </div>
                  )}

                  <div className="card-body gap-2 p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-base-content/55">
                        {product.category}
                      </span>
                      {product.deliveryType === 'reusable_link' ? (
                        <span className="badge badge-success badge-soft badge-xs">Instan</span>
                      ) : outOfStock ? (
                        <span className="badge badge-error badge-soft badge-xs">Habis</span>
                      ) : (
                        <span className="badge badge-success badge-soft badge-xs tabular-nums">
                          Stok {product.availableStock}
                        </span>
                      )}
                    </div>

                    <h2 className="line-clamp-1 text-[15px] font-bold tracking-tight">
                      {product.name}
                    </h2>
                    <p className="line-clamp-2 min-h-9 text-xs leading-relaxed text-base-content/65">
                      {product.description || 'Otomatis terkirim ke akun Anda setelah pembayaran QRIS lunas.'}
                    </p>

                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-base-300/60 pt-3.5">
                      <div className="text-base font-bold tracking-tight text-primary tabular-nums">
                        {formatRp(product.price)}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="tooltip tooltip-top"
                          data-tip={justAdded ? 'Ditambahkan!' : 'Tambah ke keranjang'}
                        >
                          <button
                            type="button"
                            disabled={outOfStock}
                            onClick={() => addToCart(product, false)}
                            aria-label={`Tambah ${product.name} ke keranjang`}
                            className={`btn btn-sm btn-square border-base-300 ${
                              justAdded ? 'btn-success text-success-content' : 'btn-outline'
                            }`}
                          >
                            {justAdded ? (
                              <IconCheck size={16} stroke={2} className="th-pop" aria-hidden="true" />
                            ) : (
                              <IconShoppingCartPlus size={16} stroke={1.75} aria-hidden="true" />
                            )}
                          </button>
                        </span>
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => addToCart(product, true)}
                          className="btn btn-primary btn-sm gap-1 px-3.5"
                        >
                          <IconBolt size={15} stroke={1.75} aria-hidden="true" />
                          <span>Beli</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Floating Bottom Cart Bar (Effortless 1-Tap Checkout on Mobile & Desktop) */}
      {cartCount > 0 && !checkoutOpen && !cartOpen && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 px-4">
          <div className="th-float-bar pointer-events-auto mx-auto flex max-w-lg items-center justify-between gap-3 rounded-2xl border border-base-300 bg-base-100/95 px-4 py-3 shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="flex flex-col text-left"
            >
              <span className="text-[11px] font-medium text-base-content/60">
                {cartCount} item di keranjang · Lihat detail
              </span>
              <span key={subtotal} className="th-pop origin-left text-sm font-bold text-primary tabular-nums">
                {formatRp(subtotal)}
              </span>
            </button>
            <button
              type="button"
              onClick={openCheckoutFlow}
              className="btn btn-primary btn-sm gap-1.5 px-4"
            >
              <span>Checkout</span>
              <IconArrowRight size={16} stroke={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Clean Minimal Footer */}
      <footer className="mt-10 border-t border-base-300 bg-base-100">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-base-content/60 sm:flex-row sm:px-6">
          <div>
            <span className="font-semibold text-base-content">{config.storeName}</span> · Produk Digital Otomatis via QRIS
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => setFaqOpen(true)}
              className="link link-hover inline-flex items-center gap-1"
            >
              <IconHelpCircle size={14} stroke={1.75} aria-hidden="true" />
              <span>Bantuan</span>
            </button>
            <a href="/privasi" className="link link-hover inline-flex items-center gap-1">
              <IconShieldCheck size={14} stroke={1.75} aria-hidden="true" />
              <span>Privasi</span>
            </a>
            <a href="/syarat" className="link link-hover inline-flex items-center gap-1">
              <IconFileText size={14} stroke={1.75} aria-hidden="true" />
              <span>Syarat</span>
            </a>
          </div>
        </div>
      </footer>

      {/* Cart Modal (Unified Full-Width Mobile Bottom Sheet) */}
      <BottomSheetModal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title={`Keranjang (${cartCount})`}
        subtitle={cartCount > 0 ? `${cartCount} produk siap checkout` : 'Pilih produk dari katalog'}
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconShoppingCart size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="md"
        closeLabel="Tutup keranjang"
        footer={
          cart.length > 0 ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm font-bold">
                <span>Subtotal</span>
                <span className="text-primary tabular-nums">{formatRp(subtotal)}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCartOpen(false);
                  openCheckoutFlow();
                }}
                className="btn btn-primary w-full gap-1.5"
              >
                <span>Lanjut Checkout</span>
                <IconArrowRight size={17} stroke={1.75} aria-hidden="true" />
              </button>
            </div>
          ) : undefined
        }
      >
        {cart.length === 0 ? (
          <p className="py-10 text-center text-sm text-base-content/60">
            Keranjang masih kosong.
          </p>
        ) : (
          <div className="space-y-3">
            {cart.map((entry) => (
              <div
                key={entry.product.id}
                className="flex items-center justify-between gap-3 rounded-box border border-base-300 bg-base-200/50 p-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{entry.product.name}</div>
                  <div className="text-xs font-medium text-primary tabular-nums">
                    {formatRp(entry.product.price)}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <span
                    className="tooltip tooltip-top"
                    data-tip={entry.quantity <= 1 ? 'Hapus' : 'Kurangi'}
                  >
                    <button
                      type="button"
                      onClick={() => updateCartQty(entry.product.id, -1)}
                      aria-label={entry.quantity <= 1 ? `Hapus ${entry.product.name}` : `Kurangi jumlah ${entry.product.name}`}
                      className={`btn btn-xs btn-square ${entry.quantity <= 1 ? 'text-error' : ''}`}
                    >
                      {entry.quantity <= 1 ? (
                        <IconTrash size={14} stroke={1.75} aria-hidden="true" />
                      ) : (
                        <IconMinus size={14} stroke={1.75} aria-hidden="true" />
                      )}
                    </button>
                  </span>
                  <span className="min-w-6 text-center text-xs font-semibold tabular-nums">
                    {entry.quantity}
                  </span>
                  <span className="tooltip tooltip-top" data-tip="Tambah">
                    <button
                      type="button"
                      onClick={() => updateCartQty(entry.product.id, 1)}
                      aria-label={`Tambah jumlah ${entry.product.name}`}
                      className="btn btn-xs btn-square"
                    >
                      <IconPlus size={14} stroke={1.75} aria-hidden="true" />
                    </button>
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </BottomSheetModal>

      {/* 3-Step Checkout & QRIS Modal */}
      <BottomSheetModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        title="Checkout & QRIS"
        subtitle="Pembayaran otomatis via QRIS DANA Bisnis"
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconQrcode size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="lg"
        closeLabel="Tutup checkout"
        footer={
          checkoutStep === 'summary' ? (
            <button
              type="button"
              disabled={submittingCheckout || cart.length === 0 || !config.qrisConfigured}
              onClick={handleCreateCheckout}
              className="btn btn-primary w-full gap-1.5"
            >
              <IconQrcode size={17} stroke={1.75} aria-hidden="true" />
              <span>{submittingCheckout ? 'Membuat QRIS...' : 'Buat QRIS Pembayaran'}</span>
            </button>
          ) : checkoutStep === 'qris' && activeOrder && activeOrder.status !== 'expired' ? (
            <div className="space-y-2 text-center">
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={handleManualStatusCheck}
                  className="btn btn-primary btn-sm flex-1 gap-1.5"
                >
                  <IconRefresh size={15} stroke={1.75} className={checkingStatus ? 'animate-spin' : ''} aria-hidden="true" />
                  <span>{checkingStatus ? 'Memeriksa...' : 'Cek Status Sekarang'}</span>
                </button>

                {(() => {
                  const waitSec = Math.max(0, 30 - (nowSec - activeOrder.createdAt));
                  return (
                    <button
                      type="button"
                      disabled={notifyingAdmin || waitSec > 0}
                      onClick={handleNotifyAdminPaid}
                      className="btn btn-outline btn-sm flex-1 gap-1.5 border-base-300"
                    >
                      <IconBrandTelegram size={15} stroke={1.75} aria-hidden="true" />
                      <span>
                        {notifyingAdmin
                          ? 'Mengirim...'
                          : waitSec > 0
                            ? `Minta Cek Admin (${waitSec}d)`
                            : 'Sudah Bayar? Minta Cek Admin'}
                      </span>
                    </button>
                  );
                })()}
              </div>

              <button
                type="button"
                onClick={() => handleCancelOrder(activeOrder.id)}
                className="btn btn-ghost btn-xs gap-1 text-error"
              >
                <IconX size={14} stroke={1.75} aria-hidden="true" />
                <span>Batalkan Pesanan</span>
              </button>
            </div>
          ) : checkoutStep === 'done' && activeOrder ? (
            <button
              type="button"
              onClick={() => setCheckoutOpen(false)}
              className="btn btn-primary w-full gap-1.5"
            >
              <IconCheck size={17} stroke={1.75} aria-hidden="true" />
              <span>Selesai</span>
            </button>
          ) : undefined
        }
      >
        <ul className="steps steps-horizontal mb-4 w-full text-xs">
          <li className="step step-primary font-medium">Ringkasan</li>
          <li className={`step ${checkoutStep !== 'summary' ? 'step-primary font-medium' : ''}`}>
            QRIS
          </li>
          <li className={`step ${checkoutStep === 'done' ? 'step-primary font-medium' : ''}`}>
            Selesai
          </li>
        </ul>

        {checkoutStep === 'summary' && (
          <div key="step-summary" className="th-step-in space-y-4">
            {!config.qrisConfigured && (
              <div className="alert alert-warning text-xs">
                <span>QRIS DANA Bisnis belum dikonfigurasi oleh admin toko.</span>
              </div>
            )}

            <div className="rounded-box bg-base-200 p-3.5">
              <ul className="divide-y divide-base-300 text-sm">
                {cart.map((c) => (
                  <li key={c.product.id} className="flex justify-between py-2 first:pt-0 last:pb-0">
                    <span>
                      {c.product.name} <span className="text-xs opacity-60">×{c.quantity}</span>
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatRp(c.product.price * c.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="join w-full">
                <input
                  type="text"
                  placeholder="Kode kupon (opsional)"
                  className="input input-sm join-item w-full"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                />
                <span className="tooltip tooltip-left th-tip-mobile-only join-item" data-tip="Pakai kupon">
                  <button
                    type="button"
                    onClick={handleApplyCoupon}
                    aria-label="Pakai kupon"
                    className="btn btn-neutral btn-sm rounded-l-none gap-1.5"
                  >
                    <IconTag size={15} stroke={1.75} aria-hidden="true" />
                    <span className="hidden sm:inline">Pakai</span>
                  </button>
                </span>
              </div>
              {couponError && <p className="mt-1.5 text-xs text-error">{couponError}</p>}
              {appliedCoupon && (
                <p className="mt-1.5 text-xs text-success">
                  Kupon <strong>{appliedCoupon.code}</strong> aktif (-{formatRp(appliedCoupon.discountAmount)})
                </p>
              )}
            </div>

            <div className="rounded-box border border-base-300 p-3.5 text-sm">
              <div className="flex justify-between text-base-content/70">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatRp(subtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="mt-1 flex justify-between text-success">
                  <span>Diskon Kupon</span>
                  <span className="tabular-nums">-{formatRp(discountAmount)}</span>
                </div>
              )}
              <div className="mt-1 flex justify-between text-xs text-base-content/60">
                <span>Kode Unik QRIS</span>
                <span>Otomatis (+Rp 1..999)</span>
              </div>
              <div className="divider my-2" />
              <div className="flex justify-between text-base font-bold">
                <span>Estimasi Bayar</span>
                <span className="text-primary tabular-nums">{formatRp(estimatedTotal)}</span>
              </div>
            </div>

            {checkoutError && <div className="alert alert-error text-xs">{checkoutError}</div>}
          </div>
        )}

        {checkoutStep === 'qris' && activeOrder && (
          <div key="step-qris" className="th-step-in space-y-4 text-center">
            <div className="flex items-center justify-between rounded-box bg-base-200 px-3.5 py-2 text-xs">
              <span className="font-mono font-semibold">{activeOrder.invoiceCode}</span>
              <span className="badge badge-warning badge-sm font-mono tabular-nums">
                Sisa {formatCountdown(activeOrder.expiresAt, nowSec)}
              </span>
            </div>

            {activeOrder.status === 'expired' ? (
              <div className="alert alert-error text-xs">
                <span>Waktu pembayaran habis. Stok sudah dilepas — silakan buat pesanan baru.</span>
              </div>
            ) : (
              <>
                <div className="mx-auto w-56 rounded-2xl border border-base-300 bg-white p-3.5 shadow-xs">
                  {activeOrder.qrisSvg ? (
                    <img
                      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(activeOrder.qrisSvg)}`}
                      alt={`QRIS Pembayaran ${activeOrder.invoiceCode}`}
                      className="h-auto w-full"
                    />
                  ) : (
                    <div className="py-16 text-xs text-slate-500">Memuat QRIS...</div>
                  )}
                </div>

                <div className="rounded-box border border-primary/30 bg-primary/8 p-3.5">
                  <div className="text-xs text-base-content/70">
                    Total Bayar Tepat (termasuk kode unik +{activeOrder.uniqueCode})
                  </div>
                  <div className="mt-0.5 text-2xl font-extrabold text-primary tabular-nums">
                    {formatRp(activeOrder.totalAmount)}
                  </div>
                  <p className="mt-1 text-[11px] text-base-content/65">
                    Pindai dengan DANA, GoPay, OVO, ShopeePay, atau Mobile Banking.
                  </p>
                </div>

                <div className="flex items-center justify-center gap-2 text-xs text-base-content/60">
                  <span className="loading loading-spinner loading-xs text-primary" />
                  Memeriksa pembayaran otomatis setiap 5 detik...
                </div>

                {qrisStatusMsg && (
                  <div
                    className={`th-fade-up alert py-2.5 text-left text-xs ${
                      qrisStatusMsg.type === 'success'
                        ? 'alert-success'
                        : qrisStatusMsg.type === 'error'
                          ? 'alert-error'
                          : 'alert-info'
                    }`}
                  >
                    <span>{qrisStatusMsg.text}</span>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {checkoutStep === 'done' && activeOrder && (
          <div key="step-done" className="th-step-in space-y-4">
            <div className="th-pop alert alert-success text-sm">
              <span>Pembayaran lunas! Produk digital Anda siap digunakan.</span>
            </div>
            <div className="space-y-2">
              {activeOrder.deliveries.map((del) => (
                <div
                  key={del.id}
                  className="rounded-box border border-base-300 bg-base-200 p-3.5"
                >
                  <div className="text-xs font-semibold">{del.productName}</div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-base-100 px-3 py-2">
                    <code className="truncate text-xs">{del.content}</code>
                    <span
                      className="tooltip tooltip-left th-tip-mobile-only shrink-0"
                      data-tip={copiedId === del.id ? 'Tersalin!' : 'Salin'}
                    >
                      <button
                        type="button"
                        onClick={() => copyText(del.id, del.content)}
                        aria-label={copiedId === del.id ? 'Tersalin' : 'Salin kode produk'}
                        className="btn btn-primary btn-xs btn-square sm:w-auto sm:gap-1 sm:px-2.5"
                      >
                        {copiedId === del.id ? (
                          <IconCheck size={14} stroke={1.75} aria-hidden="true" />
                        ) : (
                          <IconCopy size={14} stroke={1.75} aria-hidden="true" />
                        )}
                        <span className="hidden sm:inline">{copiedId === del.id ? 'Tersalin' : 'Salin'}</span>
                      </button>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </BottomSheetModal>

      {/* Orders Modal */}
      <BottomSheetModal
        open={ordersOpen}
        onClose={() => setOrdersOpen(false)}
        title="Pesanan Saya"
        subtitle="Riwayat file & kode produk digital Anda"
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconReceipt size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="lg"
        closeLabel="Tutup pesanan"
      >
        <div className="space-y-3">
          {loadingOrders ? (
            <div className="py-10 text-center">
              <span className="loading loading-spinner loading-md text-primary" />
            </div>
          ) : orders.length === 0 ? (
            <p className="py-10 text-center text-sm text-base-content/60">
              Belum ada riwayat pesanan.
            </p>
          ) : (
            orders.map((ord) => (
              <div key={ord.id} className="rounded-box border border-base-300 bg-base-200/40 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-semibold">{ord.invoiceCode}</div>
                    <div className="text-[11px] text-base-content/55">{formatDate(ord.createdAt)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold tabular-nums">{formatRp(ord.totalAmount)}</span>
                    <span
                      className={`badge badge-sm badge-soft ${
                        ord.status === 'paid'
                          ? 'badge-success'
                          : ord.status === 'pending'
                            ? 'badge-warning'
                            : 'badge-ghost'
                      }`}
                    >
                      {ord.status === 'paid'
                        ? 'Lunas'
                        : ord.status === 'pending'
                          ? 'Menunggu'
                          : ord.status === 'expired'
                            ? 'Kedaluwarsa'
                            : 'Dibatalkan'}
                    </span>
                  </div>
                </div>

                <div className="mt-2 text-xs text-base-content/75">
                  {ord.items.map((it) => `${it.productName} (×${it.quantity})`).join(', ')}
                </div>

                {ord.status === 'pending' && ord.qrisSvg && (
                  <button
                    type="button"
                    onClick={() => {
                      setOrdersOpen(false);
                      setActiveOrder(ord);
                      setQrisStatusMsg(null);
                      setCheckoutStep('qris');
                      setCheckoutOpen(true);
                    }}
                    className="btn btn-primary btn-xs mt-2.5 gap-1.5"
                  >
                    <IconQrcode size={14} stroke={1.75} aria-hidden="true" />
                    <span>Lanjutkan Bayar QRIS</span>
                  </button>
                )}

                {ord.status === 'paid' && ord.deliveries.length > 0 && (
                  <div className="mt-2.5 space-y-1.5">
                    {ord.deliveries.map((del) => (
                      <div
                        key={del.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-base-300 bg-base-100 px-2.5 py-1.5"
                      >
                        <span className="truncate font-mono text-xs">{del.content}</span>
                        <span
                          className="tooltip tooltip-left shrink-0"
                          data-tip={copiedId === del.id ? 'Tersalin!' : 'Salin'}
                        >
                          <button
                            type="button"
                            onClick={() => copyText(del.id, del.content)}
                            aria-label={copiedId === del.id ? 'Tersalin' : 'Salin kode produk'}
                            className="btn btn-ghost btn-xs btn-square text-primary"
                          >
                            {copiedId === del.id ? (
                              <IconCheck size={15} stroke={1.75} aria-hidden="true" />
                            ) : (
                              <IconCopy size={15} stroke={1.75} aria-hidden="true" />
                            )}
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </BottomSheetModal>

      {/* Login Modal (100% synchronized with /login page) */}
      <BottomSheetModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        title={`Masuk ke ${config.storeName}`}
        subtitle="Autentikasi aman via Google SSO"
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-sm font-extrabold text-primary-content">
            TH
          </span>
        }
        size="sm"
        closeLabel="Tutup login"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-base-content/70">
            Gunakan akun Google Anda agar riwayat pesanan dan produk digital tersimpan aman.
          </p>
          {!config.googleAuthConfigured && (
            <div className="alert alert-warning text-xs">
              <span>Google SSO sedang dikonfigurasi oleh admin server.</span>
            </div>
          )}
          {loginError && <div className="alert alert-error text-xs">{loginError}</div>}
          <button
            type="button"
            disabled={loginBusy || !config.googleAuthConfigured}
            onClick={handleGoogleSignIn}
            className="btn w-full gap-2.5 border border-base-300 bg-base-100 text-base-content hover:border-primary/40 hover:bg-base-200"
          >
            <svg className="size-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span>{loginBusy ? 'Mengarahkan ke Google...' : 'Lanjutkan dengan Google'}</span>
          </button>
        </div>
      </BottomSheetModal>

      {/* FAQ Modal */}
      <BottomSheetModal
        open={faqOpen}
        onClose={() => setFaqOpen(false)}
        title="Bantuan Singkat"
        subtitle="Pertanyaan umum seputar pembelian & QRIS"
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconHelpCircle size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="lg"
        closeLabel="Tutup bantuan"
      >
        <div className="space-y-2">
          <div className="collapse collapse-arrow border border-base-300 bg-base-200/40">
            <input type="radio" name="tokohijau-faq" defaultChecked />
            <div className="collapse-title py-3 text-sm font-semibold">
              Bagaimana cara membeli produk?
            </div>
            <div className="collapse-content text-xs leading-relaxed text-base-content/75">
              <p>
                Masuk dengan Google, klik Beli pada produk pilihan Anda, pindai QRIS sesuai nominal tepat, dan file/kode langsung tersedia begitu pembayaran terkonfirmasi.
              </p>
            </div>
          </div>
          <div className="collapse collapse-arrow border border-base-300 bg-base-200/40">
            <input type="radio" name="tokohijau-faq" />
            <div className="collapse-title py-3 text-sm font-semibold">
              Berapa lama batas waktu pembayaran QRIS?
            </div>
            <div className="collapse-content text-xs leading-relaxed text-base-content/75">
              <p>
                Setiap transaksi QRIS berlaku selama 15 menit. Jika sudah bayar tetapi status belum berubah, gunakan tombol &ldquo;Cek Status Sekarang&rdquo; atau &ldquo;Sudah Bayar? Minta Cek Admin&rdquo;.
              </p>
            </div>
          </div>
          <div className="collapse collapse-arrow border border-base-300 bg-base-200/40">
            <input type="radio" name="tokohijau-faq" />
            <div className="collapse-title py-3 text-sm font-semibold">
              Di mana produk yang sudah dibeli tersimpan?
            </div>
            <div className="collapse-content text-xs leading-relaxed text-base-content/75">
              <p>
                Buka menu Pesanan di bar atas kapan saja. Semua kode dan link tersimpan aman terenkripsi di akun Google Anda.
              </p>
            </div>
          </div>
          <div className="collapse collapse-arrow border border-base-300 bg-base-200/40">
            <input type="radio" name="tokohijau-faq" />
            <div className="collapse-title py-3 text-sm font-semibold">
              Butuh bantuan lebih lanjut?
            </div>
            <div className="collapse-content text-xs leading-relaxed text-base-content/75">
              <p>
                Hubungi {config.supportEmail || 'admin toko'}
                {config.supportWhatsapp ? ` atau WhatsApp ${config.supportWhatsapp}` : ''} dengan menyertakan nomor invoice pesanan Anda.
              </p>
            </div>
          </div>
        </div>
      </BottomSheetModal>
    </div>
  );
}
