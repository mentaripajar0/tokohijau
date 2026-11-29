import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PublicProduct, SessionUser, StorePublicConfig } from '../types';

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
  const [qrisStatusMsg, setQrisStatusMsg] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);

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
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = selectedCategory === 'Semua' || p.category === selectedCategory;
      const searchOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [products, selectedCategory, search]);

  const cartCount = cart.reduce((acc, item) => acc + item.quantity, 0);
  const subtotal = cart.reduce((acc, item) => acc + item.product.price * item.quantity, 0);
  const discountAmount = appliedCoupon?.discountAmount ?? 0;
  const estimatedTotal = Math.max(0, subtotal - discountAmount);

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
      if (!user) {
        setLoginOpen(true);
        return;
      }
      setCheckoutStep('summary');
      setCheckoutError('');
      setActiveOrder(null);
      setCheckoutOpen(true);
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
      const data = (await res.json()) as { url?: string; error?: { message?: string }; message?: string };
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
        text: data.message ?? 'Notifikasi terkirim ke Telegram admin! Layar ini akan otomatis lunas begitu dikonfirmasi.',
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
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-base-300 bg-base-100/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <a href="/" className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-xs font-extrabold text-primary-content">
              TH
            </span>
            <span className="text-base font-bold tracking-tight">{config.storeName}</span>
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFaqOpen(true)}
              className="btn btn-ghost btn-sm hidden text-xs sm:inline-flex"
            >
              Bantuan
            </button>

            {user && (
              <button
                type="button"
                onClick={() => {
                  setOrdersOpen(true);
                  void fetchOrders();
                }}
                className="btn btn-ghost btn-sm text-xs"
              >
                Pesanan Saya
              </button>
            )}

            {isAdmin && (
              <a href="/admin" className="btn btn-outline btn-primary btn-sm text-xs">
                Panel Admin
              </a>
            )}

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="btn btn-ghost btn-sm relative"
              aria-label="Keranjang belanja"
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="8" cy="21" r="1" />
                <circle cx="19" cy="21" r="1" />
                <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
              </svg>
              {cartCount > 0 && (
                <span className="badge badge-primary badge-xs absolute -right-1 -top-1">
                  {cartCount}
                </span>
              )}
            </button>

            {user ? (
              <div className="dropdown dropdown-end">
                <button type="button" tabIndex={0} className="btn btn-ghost btn-sm gap-2">
                  <span className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                    {user.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden max-w-28 truncate text-xs font-medium sm:inline">
                    {user.name}
                  </span>
                </button>
                <ul
                  tabIndex={0}
                  className="menu dropdown-content z-40 mt-2 w-56 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg"
                >
                  <li className="menu-title px-2 py-1 text-[11px]">{user.email}</li>
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setOrdersOpen(true);
                        void fetchOrders();
                      }}
                    >
                      Pesanan Saya
                    </button>
                  </li>
                  {isAdmin && (
                    <li>
                      <a href="/admin">Buka Panel Admin</a>
                    </li>
                  )}
                  <li>
                    <button type="button" onClick={handleSignOut} className="text-error">
                      Keluar
                    </button>
                  </li>
                </ul>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                className="btn btn-primary btn-sm text-xs"
              >
                Masuk Google
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Katalog Digital</h1>
            <p className="mt-1 text-sm text-base-content/70">{config.tagline}</p>
          </div>

          <label className="input input-sm flex w-full items-center gap-2 border-base-300 bg-base-100 sm:w-72">
            <svg className="size-4 opacity-50" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              placeholder="Cari produk digital..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="grow"
            />
          </label>
        </div>

        {/* Category Filter */}
        <div className="mb-6 flex flex-wrap gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`btn btn-xs ${
                selectedCategory === cat ? 'btn-primary' : 'btn-ghost border border-base-300 bg-base-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Product Grid */}
        {loadingProducts ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-64 w-full rounded-box" />
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="rounded-box border border-base-300 bg-base-100 p-12 text-center">
            <p className="text-base font-semibold">Belum ada produk yang tersedia</p>
            <p className="mt-1 text-sm text-base-content/60">
              {isAdmin
                ? 'Tambahkan produk pertama Anda melalui Panel Admin → Produk & Stok.'
                : 'Produk digital baru akan segera hadir di sini.'}
            </p>
            {isAdmin && (
              <a href="/admin/produk" className="btn btn-primary btn-sm mt-4">
                + Tambah Produk di Admin
              </a>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => {
              const outOfStock =
                product.deliveryType === 'unique_stock' && product.availableStock <= 0;
              return (
                <article
                  key={product.id}
                  className="card border border-base-300 bg-base-100 transition-shadow hover:shadow-md"
                >
                  {product.imageUrl ? (
                    <figure className="h-44 bg-base-200">
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </figure>
                  ) : (
                    <div className="flex h-36 items-center justify-center bg-gradient-to-br from-primary/10 to-accent/15">
                      <span className="text-xs font-bold uppercase tracking-wider text-primary">
                        {product.category}
                      </span>
                    </div>
                  )}

                  <div className="card-body p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="badge badge-ghost badge-xs">{product.category}</span>
                      {product.deliveryType === 'reusable_link' ? (
                        <span className="badge badge-success badge-soft badge-xs">Akses Instan</span>
                      ) : outOfStock ? (
                        <span className="badge badge-error badge-soft badge-xs">Stok Habis</span>
                      ) : (
                        <span className="badge badge-success badge-soft badge-xs">
                          Stok {product.availableStock}
                        </span>
                      )}
                    </div>

                    <h2 className="mt-1 line-clamp-1 text-base font-bold">{product.name}</h2>
                    <p className="line-clamp-2 min-h-10 text-xs leading-relaxed text-base-content/70">
                      {product.description || 'Produk digital otomatis dikirim setelah pembayaran QRIS terkonfirmasi.'}
                    </p>

                    <div className="mt-3 flex items-center justify-between border-t border-base-200 pt-3">
                      <div className="text-base font-extrabold text-primary">
                        {formatRp(product.price)}
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => addToCart(product, false)}
                          className="btn btn-outline btn-xs border-base-300"
                        >
                          + Keranjang
                        </button>
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => addToCart(product, true)}
                          className="btn btn-primary btn-xs"
                        >
                          Beli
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

      {/* Footer */}
      <footer className="mt-12 border-t border-base-300 bg-base-100">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-base-content/60 sm:flex-row sm:px-6">
          <div>
            <span className="font-semibold text-base-content">{config.storeName}</span> — Pembayaran QRIS Otomatis
          </div>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => setFaqOpen(true)} className="link link-hover">
              Bantuan &amp; FAQ
            </button>
            <a href="/privasi" className="link link-hover">Privasi</a>
            <a href="/syarat" className="link link-hover">Syarat</a>
            {config.supportEmail && <span>{config.supportEmail}</span>}
          </div>
        </div>
      </footer>

      {/* Cart Modal */}
      {cartOpen && (
        <dialog open className="modal modal-open modal-bottom sm:modal-middle">
          <div className="modal-box max-w-md p-6">
            <button
              type="button"
              onClick={() => setCartOpen(false)}
              className="btn btn-circle btn-ghost btn-sm absolute right-3 top-3"
              aria-label="Tutup keranjang"
            >
              ✕
            </button>
            <h2 className="text-lg font-bold">Keranjang ({cartCount})</h2>
            {cart.length === 0 ? (
              <p className="py-8 text-center text-sm text-base-content/60">
                Keranjang masih kosong.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {cart.map((entry) => (
                  <div
                    key={entry.product.id}
                    className="flex items-center justify-between gap-3 rounded-box border border-base-300 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{entry.product.name}</div>
                      <div className="text-xs text-primary">{formatRp(entry.product.price)}</div>
                    </div>
                    <div className="join">
                      <button
                        type="button"
                        onClick={() => updateCartQty(entry.product.id, -1)}
                        className="btn btn-xs join-item"
                      >
                        -
                      </button>
                      <span className="btn btn-xs join-item no-animation pointer-events-none">
                        {entry.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(entry.product.id, 1)}
                        className="btn btn-xs join-item"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}

                <div className="flex items-center justify-between border-t border-base-300 pt-3 text-sm font-bold">
                  <span>Subtotal</span>
                  <span className="text-primary">{formatRp(subtotal)}</span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCartOpen(false);
                    if (!user) {
                      setLoginOpen(true);
                      return;
                    }
                    setCheckoutStep('summary');
                    setCheckoutError('');
                    setActiveOrder(null);
                    setCheckoutOpen(true);
                  }}
                  className="btn btn-primary w-full"
                >
                  Lanjut Checkout
                </button>
              </div>
            )}
          </div>
          <div className="modal-backdrop" onClick={() => setCartOpen(false)} />
        </dialog>
      )}

      {/* 3-Step Checkout & QRIS Modal */}
      {checkoutOpen && (
        <dialog open className="modal modal-open modal-bottom sm:modal-middle">
          <div className="modal-box max-w-lg p-6">
            <button
              type="button"
              onClick={() => setCheckoutOpen(false)}
              className="btn btn-circle btn-ghost btn-sm absolute right-3 top-3"
              aria-label="Tutup checkout"
            >
              ✕
            </button>
            <h3 className="text-lg font-bold tracking-tight">Detail &amp; Checkout</h3>

            <ul className="steps steps-horizontal my-4 w-full text-xs">
              <li className="step step-primary font-medium">Ringkasan</li>
              <li className={`step ${checkoutStep !== 'summary' ? 'step-primary font-medium' : ''}`}>
                QRIS
              </li>
              <li className={`step ${checkoutStep === 'done' ? 'step-primary font-medium' : ''}`}>
                Selesai
              </li>
            </ul>

            {checkoutStep === 'summary' && (
              <div className="space-y-4">
                {!config.qrisConfigured && (
                  <div className="alert alert-warning text-xs">
                    <span>QRIS DANA Bisnis belum dikonfigurasi oleh admin toko.</span>
                  </div>
                )}

                <div className="rounded-box bg-base-200 p-3">
                  <ul className="divide-y divide-base-300 text-sm">
                    {cart.map((c) => (
                      <li key={c.product.id} className="flex justify-between py-2">
                        <span>
                          {c.product.name} <span className="text-xs opacity-60">x{c.quantity}</span>
                        </span>
                        <span className="font-semibold">{formatRp(c.product.price * c.quantity)}</span>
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
                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      className="btn btn-neutral btn-sm join-item"
                    >
                      Pakai
                    </button>
                  </div>
                  {couponError && <p className="mt-1 text-xs text-error">{couponError}</p>}
                  {appliedCoupon && (
                    <p className="mt-1 text-xs text-success">
                      Kupon <strong>{appliedCoupon.code}</strong> aktif (-{formatRp(appliedCoupon.discountAmount)})
                    </p>
                  )}
                </div>

                <div className="rounded-box border border-base-300 p-3 text-sm">
                  <div className="flex justify-between text-base-content/70">
                    <span>Subtotal</span>
                    <span>{formatRp(subtotal)}</span>
                  </div>
                  {discountAmount > 0 && (
                    <div className="mt-1 flex justify-between text-success">
                      <span>Diskon Kupon</span>
                      <span>-{formatRp(discountAmount)}</span>
                    </div>
                  )}
                  <div className="mt-1 flex justify-between text-xs text-base-content/60">
                    <span>Kode Unik QRIS</span>
                    <span>Ditambahkan otomatis (+Rp 1..999)</span>
                  </div>
                  <div className="divider my-2" />
                  <div className="flex justify-between text-base font-bold">
                    <span>Estimasi Bayar</span>
                    <span className="text-primary">{formatRp(estimatedTotal)}</span>
                  </div>
                </div>

                {checkoutError && <div className="alert alert-error text-xs">{checkoutError}</div>}

                <button
                  type="button"
                  disabled={submittingCheckout || cart.length === 0 || !config.qrisConfigured}
                  onClick={handleCreateCheckout}
                  className="btn btn-primary w-full"
                >
                  {submittingCheckout ? 'Membuat QRIS...' : 'Buat QRIS Pembayaran'}
                </button>
              </div>
            )}

            {checkoutStep === 'qris' && activeOrder && (
              <div className="space-y-4 text-center">
                <div className="flex items-center justify-between rounded-box bg-base-200 px-3 py-2 text-xs">
                  <span className="font-mono font-semibold">{activeOrder.invoiceCode}</span>
                  <span className="badge badge-warning badge-sm font-mono">
                    Sisa {formatCountdown(activeOrder.expiresAt, nowSec)}
                  </span>
                </div>

                {activeOrder.status === 'expired' ? (
                  <div className="alert alert-error text-xs">
                    <span>Waktu pembayaran habis. Stok sudah dilepas — silakan buat pesanan baru.</span>
                  </div>
                ) : (
                  <>
                    <div className="mx-auto w-56 rounded-box border border-base-300 bg-white p-3">
                      {activeOrder.qrisSvg ? (
                        <div
                          className="w-full [&>svg]:h-auto [&>svg]:w-full"
                          dangerouslySetInnerHTML={{ __html: activeOrder.qrisSvg }}
                        />
                      ) : (
                        <div className="py-16 text-xs text-base-content/60">Memuat QRIS...</div>
                      )}
                    </div>

                    <div className="rounded-box border border-primary/30 bg-primary/5 p-3">
                      <div className="text-xs text-base-content/70">Total Bayar Tepat (termasuk kode unik +{activeOrder.uniqueCode})</div>
                      <div className="mt-0.5 text-2xl font-extrabold text-primary">
                        {formatRp(activeOrder.totalAmount)}
                      </div>
                      <p className="mt-1 text-[11px] text-base-content/65">
                        Pindai QRIS di atas dengan DANA, GoPay, OVO, ShopeePay, atau Mobile Banking. Status terverifikasi otomatis!
                      </p>
                    </div>

                    <div className="flex items-center justify-center gap-2 text-xs text-base-content/60">
                      <span className="loading loading-spinner loading-xs text-primary" />
                      Memeriksa pembayaran otomatis setiap 5 detik...
                    </div>

                    {qrisStatusMsg && (
                      <div
                        className={`alert py-2 text-left text-xs ${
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

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        disabled={checkingStatus}
                        onClick={handleManualStatusCheck}
                        className="btn btn-primary btn-sm flex-1"
                      >
                        {checkingStatus ? 'Memeriksa...' : 'Cek Status Sekarang'}
                      </button>

                      {(() => {
                        const waitSec = Math.max(0, 30 - (nowSec - activeOrder.createdAt));
                        return (
                          <button
                            type="button"
                            disabled={notifyingAdmin || waitSec > 0}
                            onClick={handleNotifyAdminPaid}
                            className="btn btn-outline btn-sm flex-1 border-base-300"
                          >
                            {notifyingAdmin
                              ? 'Mengirim...'
                              : waitSec > 0
                                ? `Minta Cek Admin (${waitSec}d)`
                                : 'Sudah Bayar? Minta Cek Admin'}
                          </button>
                        );
                      })()}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCancelOrder(activeOrder.id)}
                      className="btn btn-ghost btn-xs text-error"
                    >
                      Batalkan Pesanan
                    </button>
                  </>
                )}
              </div>
            )}

            {checkoutStep === 'done' && activeOrder && (
              <div className="space-y-4">
                <div className="alert alert-success text-sm">
                  <span>Pembayaran lunas! Produk digital Anda siap digunakan.</span>
                </div>
                <div className="space-y-2">
                  {activeOrder.deliveries.map((del) => (
                    <div
                      key={del.id}
                      className="rounded-box border border-base-300 bg-base-200 p-3"
                    >
                      <div className="text-xs font-semibold">{del.productName}</div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-base-100 px-2.5 py-2">
                        <code className="truncate text-xs">{del.content}</code>
                        <button
                          type="button"
                          onClick={() => copyText(del.id, del.content)}
                          className="btn btn-primary btn-xs shrink-0"
                        >
                          {copiedId === del.id ? 'Tersalin!' : 'Salin'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setCheckoutOpen(false)}
                  className="btn btn-primary w-full"
                >
                  Selesai
                </button>
              </div>
            )}
          </div>
          <div className="modal-backdrop" onClick={() => setCheckoutOpen(false)} />
        </dialog>
      )}

      {/* Orders Modal */}
      {ordersOpen && (
        <dialog open className="modal modal-open modal-bottom sm:modal-middle">
          <div className="modal-box max-w-lg p-6">
            <button
              type="button"
              onClick={() => setOrdersOpen(false)}
              className="btn btn-circle btn-ghost btn-sm absolute right-3 top-3"
              aria-label="Tutup pesanan"
            >
              ✕
            </button>
            <h3 className="text-lg font-bold tracking-tight">Pesanan Saya</h3>
            <p className="text-xs text-base-content/60">
              File &amp; kode produk digital yang sudah Anda beli
            </p>

            <div className="mt-4 max-h-96 space-y-3 overflow-y-auto pr-1">
              {loadingOrders ? (
                <div className="py-8 text-center">
                  <span className="loading loading-spinner loading-md text-primary" />
                </div>
              ) : orders.length === 0 ? (
                <p className="py-8 text-center text-sm text-base-content/60">
                  Belum ada riwayat pesanan.
                </p>
              ) : (
                orders.map((ord) => (
                  <div key={ord.id} className="rounded-box border border-base-300 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-mono text-xs font-semibold">{ord.invoiceCode}</div>
                        <div className="text-[11px] text-base-content/55">{formatDate(ord.createdAt)}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold">{formatRp(ord.totalAmount)}</span>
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
                      {ord.items.map((it) => `${it.productName} (x${it.quantity})`).join(', ')}
                    </div>

                    {ord.status === 'pending' && ord.qrisSvg && (
                      <button
                        type="button"
                        onClick={() => {
                          setOrdersOpen(false);
                          setActiveOrder(ord);
                          setCheckoutStep('qris');
                          setCheckoutOpen(true);
                        }}
                        className="btn btn-primary btn-xs mt-2.5"
                      >
                        Lanjutkan Bayar QRIS
                      </button>
                    )}

                    {ord.status === 'paid' && ord.deliveries.length > 0 && (
                      <div className="mt-2.5 space-y-1.5">
                        {ord.deliveries.map((del) => (
                          <div
                            key={del.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-base-200 px-2.5 py-1.5"
                          >
                            <span className="truncate font-mono text-xs">{del.content}</span>
                            <button
                              type="button"
                              onClick={() => copyText(del.id, del.content)}
                              className="btn btn-ghost btn-xs text-primary"
                            >
                              {copiedId === del.id ? 'Tersalin' : 'Salin'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="modal-backdrop" onClick={() => setOrdersOpen(false)} />
        </dialog>
      )}

      {/* Login Modal */}
      {loginOpen && (
        <dialog open className="modal modal-open modal-bottom sm:modal-middle">
          <div className="modal-box max-w-sm p-6">
            <button
              type="button"
              onClick={() => setLoginOpen(false)}
              className="btn btn-circle btn-ghost btn-sm absolute right-3 top-3"
              aria-label="Tutup login"
            >
              ✕
            </button>
            <h3 className="text-lg font-bold tracking-tight">Masuk ke {config.storeName}</h3>
            <div className="mt-4 space-y-4">
              <p className="text-sm text-base-content/70">
                Gunakan akun Google agar riwayat file dan lisensi digital tersimpan aman di akun Anda.
              </p>
              {!config.googleAuthConfigured && (
                <div className="alert alert-warning text-xs">
                  <span>Google SSO sedang dalam konfigurasi oleh admin server.</span>
                </div>
              )}
              {loginError && <div className="alert alert-error text-xs">{loginError}</div>}
              <button
                type="button"
                disabled={loginBusy || !config.googleAuthConfigured}
                onClick={handleGoogleSignIn}
                className="btn btn-primary w-full gap-2"
              >
                {loginBusy ? 'Mengarahkan ke Google...' : 'Lanjutkan dengan Google'}
              </button>
              <p className="text-center text-xs text-base-content/50">
                Tanpa password tambahan — aman &amp; cepat.
              </p>
            </div>
          </div>
          <div className="modal-backdrop" onClick={() => setLoginOpen(false)} />
        </dialog>
      )}

      {/* FAQ Modal */}
      {faqOpen && (
        <dialog open className="modal modal-open modal-bottom sm:modal-middle">
          <div className="modal-box max-w-lg p-6">
            <button
              type="button"
              onClick={() => setFaqOpen(false)}
              className="btn btn-circle btn-ghost btn-sm absolute right-3 top-3"
              aria-label="Tutup bantuan"
            >
              ✕
            </button>
            <h3 className="text-lg font-bold tracking-tight">Bantuan Singkat</h3>
            <div className="mt-4 space-y-2">
              <div className="collapse collapse-arrow border border-base-300 bg-base-100">
                <input type="radio" name="tokohijau-faq" defaultChecked />
                <div className="collapse-title py-3 text-sm font-semibold">
                  Bagaimana cara membeli produk?
                </div>
                <div className="collapse-content text-xs leading-relaxed text-base-content/75">
                  <p>
                    Masuk dengan Google, pilih produk lalu klik Beli, pindai kode QRIS dengan e-wallet atau mobile banking sesuai nominal tepat, dan file/kode langsung muncul begitu pembayaran terkonfirmasi.
                  </p>
                </div>
              </div>
              <div className="collapse collapse-arrow border border-base-300 bg-base-100">
                <input type="radio" name="tokohijau-faq" />
                <div className="collapse-title py-3 text-sm font-semibold">
                  Berapa lama batas waktu pembayaran QRIS?
                </div>
                <div className="collapse-content text-xs leading-relaxed text-base-content/75">
                  <p>
                    Setiap transaksi QRIS berlaku selama 15 menit. Jika melewati batas waktu, stok otomatis dilepas dan Anda cukup membuat pesanan baru.
                  </p>
                </div>
              </div>
              <div className="collapse collapse-arrow border border-base-300 bg-base-100">
                <input type="radio" name="tokohijau-faq" />
                <div className="collapse-title py-3 text-sm font-semibold">
                  Di mana file atau kode saya tersimpan?
                </div>
                <div className="collapse-content text-xs leading-relaxed text-base-content/75">
                  <p>
                    Buka menu Pesanan Saya di bagian atas halaman. Semua file dan kode yang sudah lunas tersimpan terenkripsi dan bisa diakses kapan saja dari akun Google Anda.
                  </p>
                </div>
              </div>
              <div className="collapse collapse-arrow border border-base-300 bg-base-100">
                <input type="radio" name="tokohijau-faq" />
                <div className="collapse-title py-3 text-sm font-semibold">
                  Bagaimana jika butuh bantuan?
                </div>
                <div className="collapse-content text-xs leading-relaxed text-base-content/75">
                  <p>
                    Hubungi {config.supportEmail || 'admin toko'}
                    {config.supportWhatsapp ? ` atau WhatsApp ${config.supportWhatsapp}` : ''} dengan menyertakan nomor invoice pesanan Anda.
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="modal-backdrop" onClick={() => setFaqOpen(false)} />
        </dialog>
      )}
    </div>
  );
}
