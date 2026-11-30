import {
  IconArrowRight,
  IconArrowsSort,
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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readStoredCart, writeStoredCart } from '../lib/cartStorage';
import type { PublicProduct, SessionUser, StorePublicConfig } from '../types';
import BottomSheetModal from './BottomSheetModal';
import BrandLogo from './BrandLogo';
import LogoutConfirmModal from './LogoutConfirmModal';
import NotificationBell from './NotificationBell';
import SupportChatWidget from './SupportChatWidget';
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
  const [sortBy, setSortBy] = useState<'newest' | 'best_selling' | 'price_asc' | 'price_desc'>('newest');
  const [inStockOnly, setInStockOnly] = useState(false);

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const cartHydratedRef = useRef(false);
  const urlActionHandledRef = useRef(false);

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
  const [activeOrderCount, setActiveOrderCount] = useState(0);
  const [notifRefreshTick, setNotifRefreshTick] = useState(0);

  const [loginOpen, setLoginOpen] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [faqOpen, setFaqOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [notifyingAdmin, setNotifyingAdmin] = useState(false);
  const [qrisStatusMsg, setQrisStatusMsg] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);
  const [changedStockIds, setChangedStockIds] = useState<Set<string>>(() => new Set());
  const [cartAdjustedNotice, setCartAdjustedNotice] = useState('');
  const productsInFlightRef = useRef(false);
  const prevProductMetaRef = useRef<Map<string, { stock: number; sold: number }>>(new Map());

  const fetchProducts = useCallback(async (silent = false) => {
    if (silent && productsInFlightRef.current) return;
    productsInFlightRef.current = true;
    if (!silent) setLoadingProducts(true);
    try {
      const res = await fetch('/api/products', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = (await res.json()) as { ok?: boolean; products?: PublicProduct[] };
      if (data.ok && Array.isArray(data.products)) {
        const fetched = data.products;

        // Detect live stock or soldCount changes vs previous snapshot
        if (prevProductMetaRef.current.size > 0) {
          const changed: string[] = [];
          for (const p of fetched) {
            const prev = prevProductMetaRef.current.get(p.id);
            if (prev && (prev.stock !== p.availableStock || prev.sold !== p.soldCount)) {
              changed.push(p.id);
            }
          }
          if (changed.length > 0) {
            setChangedStockIds((cur) => {
              const next = new Set(cur);
              for (const id of changed) next.add(id);
              return next;
            });
            window.setTimeout(() => {
              setChangedStockIds((cur) => {
                const next = new Set(cur);
                for (const id of changed) next.delete(id);
                return next;
              });
            }, 800);
          }
        }
        const nextMeta = new Map<string, { stock: number; sold: number }>();
        for (const p of fetched) {
          nextMeta.set(p.id, { stock: p.availableStock, sold: p.soldCount });
        }
        prevProductMetaRef.current = nextMeta;

        setProducts(fetched);
        const byId = new Map(fetched.map((p) => [p.id, p]));
        if (!cartHydratedRef.current) {
          const stored = readStoredCart();
          const hydrated: CartEntry[] = [];
          for (const item of stored) {
            const prod = byId.get(item.productId);
            if (!prod) continue;
            if (prod.deliveryType === 'unique_stock' && prod.availableStock <= 0) continue;
            const maxQty =
              prod.deliveryType === 'reusable_link' ? 1 : Math.min(20, prod.availableStock);
            hydrated.push({
              product: prod,
              quantity: Math.min(maxQty, Math.max(1, item.quantity)),
            });
          }
          cartHydratedRef.current = true;
          setCart(hydrated);
          setCartHydrated(true);
        } else {
          let adjusted = false;
          setCart((prev) => {
            const next = prev
              .map((entry) => {
                const prod = byId.get(entry.product.id);
                if (!prod) {
                  adjusted = true;
                  return null;
                }
                if (prod.deliveryType === 'unique_stock' && prod.availableStock <= 0) {
                  adjusted = true;
                  return null;
                }
                const maxQty =
                  prod.deliveryType === 'reusable_link' ? 1 : Math.min(20, prod.availableStock);
                const nextQty = Math.min(maxQty, Math.max(1, entry.quantity));
                if (nextQty !== entry.quantity) adjusted = true;
                return {
                  product: prod,
                  quantity: nextQty,
                };
              })
              .filter((x): x is CartEntry => x !== null);
            return next;
          });
          if (adjusted) {
            setAppliedCoupon(null);
            setCartAdjustedNotice('Stok sebagian produk di keranjang berubah dan jumlahnya disesuaikan.');
            window.setTimeout(() => {
              setCartAdjustedNotice('');
            }, 6000);
          }
        }
      }
    } catch {
      // ignore transient poll errors
    } finally {
      productsInFlightRef.current = false;
      if (!silent) setLoadingProducts(false);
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
        setActiveOrderCount(data.orders.filter((o) => o.status === 'pending').length);
      }
    } finally {
      setLoadingOrders(false);
    }
  }, [user]);

  useEffect(() => {
    void fetchProducts(false);

    // Live silent stock & sold sync every 5s while tab is visible + immediate sync on focus/online
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        void fetchProducts(true);
      }
    }, 5000);

    const onWake = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        void fetchProducts(true);
      }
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
  }, [fetchProducts]);

  // Persist cart to localStorage once hydrated so `/` and `/produk/[slug]` stay in sync
  useEffect(() => {
    if (!cartHydrated) return;
    writeStoredCart(cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })));
  }, [cart, cartHydrated]);

  // Handle `/?checkout=1` or `/?cart=1` deep links from `/produk/[slug]` or post-login return
  useEffect(() => {
    if (!cartHydrated || urlActionHandledRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const wantsCheckout = params.get('checkout') === '1';
    const wantsCart = params.get('cart') === '1';
    if (!wantsCheckout && !wantsCart) return;

    urlActionHandledRef.current = true;
    window.history.replaceState({}, '', '/');

    if (wantsCheckout && cart.length > 0) {
      if (!user) {
        setLoginOpen(true);
      } else {
        setCheckoutStep('summary');
        setCheckoutError('');
        setQrisStatusMsg(null);
        setActiveOrder(null);
        setCheckoutOpen(true);
      }
    } else if (wantsCart) {
      setCartOpen(true);
    }
  }, [cartHydrated, cart.length, user]);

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
            void fetchProducts(true);
            void fetchOrders();
          } else if (data.order.status === 'expired' || data.order.status === 'cancelled') {
            void fetchProducts(true);
          }
        }
      } catch {
        // ignore transient poll errors
      }
    }, 5000);
    return () => clearInterval(poll);
  }, [checkoutOpen, checkoutStep, activeOrder, fetchProducts, fetchOrders]);

  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const cat = p.category || 'Digital';
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return [
      { name: 'Semua', count: products.length },
      ...Array.from(counts.entries()).map(([name, count]) => ({ name, count })),
    ];
  }, [products]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of cart) map.set(entry.product.id, entry.quantity);
    return map;
  }, [cart]);

  const filteredProducts = useMemo(() => {
    const tokens = search
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const matches = products.filter((p) => {
      const catOk = selectedCategory === 'Semua' || (p.category || 'Digital') === selectedCategory;
      if (!catOk) return false;
      if (inStockOnly && p.deliveryType === 'unique_stock' && p.availableStock <= 0) {
        return false;
      }
      if (tokens.length === 0) return true;
      const haystack = `${p.name} ${p.description} ${p.category} ${p.price}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
    if (sortBy === 'best_selling') {
      return [...matches].sort((a, b) => b.soldCount - a.soldCount);
    }
    if (sortBy === 'price_asc') {
      return [...matches].sort((a, b) => a.price - b.price);
    }
    if (sortBy === 'price_desc') {
      return [...matches].sort((a, b) => b.price - a.price);
    }
    return matches;
  }, [products, selectedCategory, inStockOnly, search, sortBy]);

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
        const maxQty =
          product.deliveryType === 'reusable_link' ? 1 : Math.min(20, product.availableStock);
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
            entry.product.deliveryType === 'reusable_link'
              ? 1
              : Math.min(20, entry.product.availableStock);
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
      const callbackURL = cart.length > 0 ? '/?checkout=1' : '/';
      const res = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ provider: 'google', callbackURL }),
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
    setLogoutBusy(true);
    try {
      await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'same-origin' });
      setUser(null);
      setOrders([]);
      window.location.reload();
    } catch {
      setLogoutBusy(false);
    }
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
      writeStoredCart([]);
      setAppliedCoupon(null);
      setCouponInput('');
      setQrisStatusMsg(null);
      setCheckoutStep('qris');
      setActiveOrderCount((c) => c + 1);
      setNotifRefreshTick((n) => n + 1);
      void fetchProducts(true);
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
    setNotifRefreshTick((n) => n + 1);
    void fetchProducts(true);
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
          void fetchProducts(true);
          void fetchOrders();
          return;
        }
        if (data.order.status === 'expired' || data.order.status === 'cancelled') {
          setQrisStatusMsg({
            type: 'error',
            text: 'Pesanan sudah kedaluwarsa atau dibatalkan.',
          });
          void fetchProducts(true);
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
            <BrandLogo size={26} />
            <span className="text-[15px] font-bold tracking-tight">{config.storeName}</span>
          </a>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <ThemeToggle />

            {user && (
              <NotificationBell
                scope="buyer"
                enabled={Boolean(user)}
                refreshTrigger={notifRefreshTick}
                onCountsChange={({ activeOrderCount: count }) => setActiveOrderCount(count)}
                onNewNotification={(item) => {
                  if (item.type === 'order_paid' || item.type === 'order_expired') {
                    void fetchOrders();
                  }
                }}
              />
            )}

            {user && (
              <span className="tooltip tooltip-bottom th-tip-mobile-only" data-tip="Pesanan Saya">
                <button
                  type="button"
                  onClick={() => {
                    setOrdersOpen(true);
                    void fetchOrders();
                  }}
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
                aria-label={cartCount > 0 ? `Keranjang (${cartCount} item)` : 'Keranjang belanja'}
              >
                <IconShoppingCart size={18} stroke={1.75} aria-hidden="true" />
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
      <main className={`mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-9 ${cartCount > 0 ? 'pb-28' : ''}`}>
        {/* Catalog Header + Instant Live Search */}
        <div className="th-fade-up mb-5 flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Katalog Produk</h1>
            {config.tagline && (
              <p className="mt-1 text-sm text-base-content/65">{config.tagline}</p>
            )}
          </div>

          <label className="input input-sm flex w-full items-center gap-2 rounded-xl border-base-300 bg-base-100 sm:w-80">
            <IconSearch size={16} stroke={1.75} className="shrink-0 opacity-50" aria-hidden="true" />
            <input
              type="text"
              inputMode="search"
              placeholder="Cari produk atau kategori..."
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

        {/* Discovery Bar: Category Pills with Counts + Stock Filter + Sort */}
        {!loadingProducts && products.length > 0 && (
          <div className="mb-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="th-scroll-pills flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {categoryOptions.map((cat) => {
                const active = selectedCategory === cat.name;
                return (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => setSelectedCategory(cat.name)}
                    className={`btn btn-xs h-8 shrink-0 gap-1.5 rounded-full px-3.5 text-xs font-medium ${
                      active
                        ? 'btn-primary'
                        : 'btn-ghost border border-base-300 bg-base-100 text-base-content/75 hover:border-base-content/25'
                    }`}
                  >
                    <span>{cat.name}</span>
                    <span
                      className={`tabular-nums text-[11px] ${
                        active ? 'text-primary-content/80' : 'text-base-content/45'
                      }`}
                    >
                      {cat.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
              <button
                type="button"
                onClick={() => setInStockOnly((v) => !v)}
                aria-pressed={inStockOnly}
                className={`btn btn-xs h-8 gap-1.5 rounded-full px-3 text-xs font-medium ${
                  inStockOnly
                    ? 'border border-primary/40 bg-primary/10 text-primary hover:bg-primary/15'
                    : 'btn-ghost border border-base-300 bg-base-100 text-base-content/70'
                }`}
              >
                {inStockOnly && <IconCheck size={13} stroke={2.2} aria-hidden="true" />}
                <span>Tersedia</span>
              </button>

              <label className="flex items-center gap-1.5 rounded-full border border-base-300 bg-base-100 pl-2.5 pr-1.5 text-xs text-base-content/70">
                <IconArrowsSort size={14} stroke={1.75} className="shrink-0 opacity-60" aria-hidden="true" />
                <select
                  aria-label="Urutkan produk"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as 'newest' | 'best_selling' | 'price_asc' | 'price_desc')
                  }
                  className="select select-ghost select-xs h-7 min-h-0 border-0 bg-transparent pl-0 pr-6 text-xs font-medium text-base-content focus:outline-none"
                >
                  <option value="newest">Terbaru</option>
                  <option value="best_selling">Terlaris</option>
                  <option value="price_asc">Termurah</option>
                  <option value="price_desc">Termahal</option>
                </select>
              </label>
            </div>
          </div>
        )}

        {/* Active Search / Filter Indicator */}
        {(search.trim() || inStockOnly || selectedCategory !== 'Semua') && !loadingProducts && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-base-content/65">
            <span>
              Menampilkan <strong className="text-base-content tabular-nums">{filteredProducts.length}</strong> produk
              {search.trim() ? (
                <>
                  {' '}untuk <span className="font-semibold text-base-content">&ldquo;{search.trim()}&rdquo;</span>
                </>
              ) : null}
              {selectedCategory !== 'Semua' ? ` · ${selectedCategory}` : ''}
              {inStockOnly ? ' · Stok tersedia' : ''}
            </span>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedCategory('Semua');
                setInStockOnly(false);
                setSortBy('newest');
              }}
              className="link link-primary font-medium"
            >
              Reset filter
            </button>
          </div>
        )}

        {/* Auto Cart Adjustment Notice on Live Stock Drop */}
        {cartAdjustedNotice && (
          <div className="th-fade-up alert alert-warning mb-4 flex items-center justify-between py-2.5 text-xs">
            <span>{cartAdjustedNotice}</span>
            <button
              type="button"
              onClick={() => setCartAdjustedNotice('')}
              aria-label="Tutup pemberitahuan"
              className="btn btn-ghost btn-xs btn-circle"
            >
              <IconX size={14} stroke={1.85} aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Product Grid */}
        {loadingProducts ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="overflow-hidden rounded-2xl border border-base-300 bg-base-100"
              >
                <div className="skeleton aspect-square w-full rounded-none" />
                <div className="space-y-2.5 p-3.5 sm:p-4">
                  <div className="skeleton h-3 w-16" />
                  <div className="skeleton h-4 w-4/5" />
                  <div className="skeleton h-5 w-24 pt-1" />
                  <div className="skeleton h-8 w-full rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="th-fade-up rounded-2xl border border-base-300 bg-base-100 px-6 py-14 text-center">
            <p className="text-base font-semibold">
              {search.trim() || inStockOnly || selectedCategory !== 'Semua'
                ? 'Produk tidak ditemukan'
                : 'Belum ada produk'}
            </p>
            <p className="mt-1.5 text-sm text-base-content/60">
              {search.trim() || inStockOnly || selectedCategory !== 'Semua'
                ? 'Coba ubah kata kunci atau reset filter yang aktif.'
                : isAdmin
                  ? 'Tambahkan produk melalui Panel Admin.'
                  : 'Belum ada produk yang tersedia saat ini.'}
            </p>
            {search.trim() || inStockOnly || selectedCategory !== 'Semua' ? (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setSelectedCategory('Semua');
                    setInStockOnly(false);
                    setSortBy('newest');
                  }}
                  className="btn btn-primary btn-sm"
                >
                  Tampilkan Semua Produk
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
          <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
            {filteredProducts.map((product, index) => {
              const outOfStock =
                product.deliveryType === 'unique_stock' && product.availableStock <= 0;
              const justAdded = justAddedId === product.id;
              const inCartQty = cartQtyMap.get(product.id) ?? 0;
              const stockChanged = changedStockIds.has(product.id);
              const detailHref = `/produk/${product.slug}`;

              return (
                <article
                  key={product.id}
                  style={{ '--stagger-i': index } as React.CSSProperties}
                  className="th-fade-up th-card group flex flex-col overflow-hidden rounded-2xl border border-base-300 bg-base-100 transition-all hover:border-primary/40 hover:shadow-md"
                >
                  {/* Visual Media Link -> /produk/[slug] */}
                  <a
                    href={detailHref}
                    className="relative block aspect-square overflow-hidden bg-base-200/60"
                    aria-label={`Lihat detail ${product.name}`}
                  >
                    {product.imageUrl ? (
                      <div className="flex h-full w-full items-center justify-center p-2.5 sm:p-3.5">
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          loading="lazy"
                          className={`h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03] ${
                            outOfStock ? 'opacity-60 grayscale-[35%]' : ''
                          }`}
                        />
                      </div>
                    ) : (
                      <div className="flex h-full w-full flex-col justify-between bg-gradient-to-br from-base-200 via-base-200/70 to-primary/10 p-3.5 sm:p-4">
                        <span className="text-[10px] font-semibold tracking-wider text-base-content/45 uppercase">
                          {product.category}
                        </span>
                        <div className="flex items-end justify-between">
                          <span className="flex size-10 items-center justify-center rounded-xl border border-base-300/70 bg-base-100/90 text-sm font-bold text-primary shadow-xs sm:size-11 sm:text-base">
                            {product.name.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="hidden text-[11px] font-medium text-base-content/50 group-hover:text-primary sm:inline">
                            Lihat detail →
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Top-right Stock Pill */}
                    <span
                      className={`absolute top-2 right-2 rounded-full px-2 py-0.5 text-[10px] font-semibold shadow-xs backdrop-blur-sm tabular-nums sm:top-2.5 sm:right-2.5 sm:px-2.5 sm:text-[11px] ${
                        stockChanged ? 'th-pop' : ''
                      } ${
                        outOfStock
                          ? 'bg-error/90 text-error-content'
                          : product.deliveryType === 'reusable_link'
                            ? 'bg-base-100/90 text-success'
                            : 'bg-base-100/90 text-base-content'
                      }`}
                    >
                      {outOfStock
                        ? 'Habis'
                        : product.deliveryType === 'reusable_link'
                          ? 'Instan'
                          : `Stok ${product.availableStock}`}
                    </span>

                    {/* Top-left In-Cart Indicator */}
                    {inCartQty > 0 && (
                      <span className="absolute top-2 left-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-content shadow-xs tabular-nums sm:top-2.5 sm:left-2.5">
                        {inCartQty} di keranjang
                      </span>
                    )}
                  </a>

                  {/* Card Details & Actions */}
                  <div className="flex flex-1 flex-col p-3 sm:p-4">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-base-content/55 sm:text-[11px]">
                      <span className="truncate font-medium">{product.category}</span>
                      <span className={`shrink-0 tabular-nums ${stockChanged ? 'th-pop text-primary font-semibold' : ''}`}>
                        {product.soldCount.toLocaleString('id-ID')} terjual
                      </span>
                    </div>

                    <h2 className="mt-0.5">
                      <a
                        href={detailHref}
                        className="line-clamp-2 text-[13.5px] font-semibold leading-snug tracking-tight transition-colors group-hover:text-primary sm:line-clamp-1 sm:text-[15px]"
                      >
                        {product.name}
                      </a>
                    </h2>

                    {product.description && (
                      <p className="mt-1 hidden text-xs leading-relaxed text-base-content/60 sm:line-clamp-2">
                        {product.description}
                      </p>
                    )}

                    <div className="mt-auto pt-2.5 sm:pt-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-bold tracking-tight text-primary tabular-nums sm:text-base">
                          {formatRp(product.price)}
                        </span>
                        <a
                          href={detailHref}
                          className="hidden text-[11px] font-medium text-base-content/55 transition-colors hover:text-primary sm:inline"
                        >
                          Detail
                        </a>
                      </div>

                      <div className="mt-2 flex items-center gap-1.5 sm:mt-2.5">
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => addToCart(product, true)}
                          className="btn btn-primary btn-xs sm:btn-sm flex-1 gap-1 px-2 sm:px-3"
                        >
                          <IconBolt size={14} stroke={1.9} aria-hidden="true" />
                          <span>{outOfStock ? 'Habis' : 'Beli'}</span>
                        </button>
                        <span
                          className="tooltip tooltip-top"
                          data-tip={justAdded ? 'Ditambahkan!' : 'Tambah ke keranjang'}
                        >
                          <button
                            type="button"
                            disabled={outOfStock}
                            onClick={() => addToCart(product, false)}
                            aria-label={`Tambah ${product.name} ke keranjang`}
                            className={`btn btn-xs sm:btn-sm btn-square border-base-300 ${
                              justAdded ? 'btn-success text-success-content' : 'btn-outline'
                            }`}
                          >
                            {justAdded ? (
                              <IconCheck size={15} stroke={2.2} className="th-pop" aria-hidden="true" />
                            ) : (
                              <IconShoppingCartPlus size={15} stroke={1.75} aria-hidden="true" />
                            )}
                          </button>
                        </span>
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
          <div className="font-semibold text-base-content">{config.storeName}</div>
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
            <div className="flex items-center gap-2">
              <a
                href="/pesanan"
                className="btn btn-outline flex-1 gap-1.5 border-base-300"
              >
                <IconReceipt size={17} stroke={1.75} aria-hidden="true" />
                <span>Riwayat &amp; Invoice</span>
              </a>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="btn btn-primary flex-1 gap-1.5"
              >
                <IconCheck size={17} stroke={1.75} aria-hidden="true" />
                <span>Selesai</span>
              </button>
            </div>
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
                <span>Pembayaran QRIS belum diatur oleh admin.</span>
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
                <span>+Rp 1..999</span>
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
                <span>Waktu pembayaran habis. Silakan buat pesanan baru.</span>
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
                    Total Bayar (kode unik +{activeOrder.uniqueCode})
                  </div>
                  <div className="mt-0.5 text-2xl font-extrabold text-primary tabular-nums">
                    {formatRp(activeOrder.totalAmount)}
                  </div>
                  <p className="mt-1 text-[11px] text-base-content/65">
                    Scan dengan e-wallet atau mobile banking.
                  </p>
                </div>

                <div className="flex items-center justify-center gap-2 text-xs text-base-content/60">
                  <span className="loading loading-spinner loading-xs text-primary" />
                  Menunggu pembayaran...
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
              <span>Pembayaran diterima.</span>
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
        subtitle={
          !loadingOrders && orders.length > 5
            ? `Menampilkan 5 dari ${orders.length} pesanan terbaru`
            : undefined
        }
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconReceipt size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="lg"
        closeLabel="Tutup pesanan"
        footer={
          <a
            href="/pesanan"
            className="btn btn-primary btn-sm w-full gap-1.5"
          >
            <span>Lihat Semua</span>
            <IconArrowRight size={15} stroke={1.85} aria-hidden="true" />
          </a>
        }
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
            orders.slice(0, 5).map((ord) => (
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

      {/* Login Modal */}
      <BottomSheetModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        title={`Masuk ke ${config.storeName}`}
        icon={<BrandLogo size={30} />}
        size="sm"
        closeLabel="Tutup login"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-base-content/70">
            Masuk dengan akun Google untuk menyimpan riwayat pesanan.
          </p>
          {!config.googleAuthConfigured && (
            <div className="alert alert-warning text-xs">
              <span>Login Google belum tersedia.</span>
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
        title="Bantuan"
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
              Cara membeli produk
            </div>
            <div className="collapse-content text-xs leading-relaxed text-base-content/75">
              <p>
                Login dengan Google, pilih produk, lalu bayar sesuai nominal QRIS. Produk muncul di menu Pesanan setelah dibayar.
              </p>
            </div>
          </div>
          <div className="collapse collapse-arrow border border-base-300 bg-base-200/40">
            <input type="radio" name="tokohijau-faq" />
            <div className="collapse-title py-3 text-sm font-semibold">
              Batas waktu bayar QRIS
            </div>
            <div className="collapse-content text-xs leading-relaxed text-base-content/75">
              <p>
                Berlaku 10 menit. Jika sudah bayar tapi status belum berubah, klik &ldquo;Cek Status Sekarang&rdquo; atau &ldquo;Minta Cek Admin&rdquo;.
              </p>
            </div>
          </div>
          <div className="collapse collapse-arrow border border-base-300 bg-base-200/40">
            <input type="radio" name="tokohijau-faq" />
            <div className="collapse-title py-3 text-sm font-semibold">
              Melihat produk yang sudah dibeli
            </div>
            <div className="collapse-content text-xs leading-relaxed text-base-content/75">
              <p>
                Buka menu Pesanan di bagian atas untuk melihat riwayat kode atau link produk Anda.
              </p>
            </div>
          </div>
          <div className="collapse collapse-arrow border border-base-300 bg-base-200/40">
            <input type="radio" name="tokohijau-faq" />
            <div className="collapse-title py-3 text-sm font-semibold">
              Kontak bantuan
            </div>
            <div className="collapse-content text-xs leading-relaxed text-base-content/75">
              <p>
                Hubungi {config.supportEmail || 'admin toko'}
                {config.supportWhatsapp ? ` atau WhatsApp ${config.supportWhatsapp}` : ''} dengan menyertakan nomor invoice.
              </p>
            </div>
          </div>
        </div>
      </BottomSheetModal>

      {/* Logout Confirmation Modal */}
      <LogoutConfirmModal
        open={logoutOpen}
        busy={logoutBusy}
        onClose={() => setLogoutOpen(false)}
        onConfirm={handleSignOut}
      />

      {/* Floating Support Ticket Chat */}
      <SupportChatWidget
        user={user}
        cartCount={cartCount}
        orders={orders}
        onEnsureOrders={() => {
          if (user && orders.length === 0) void fetchOrders();
        }}
        onRequireLogin={() => setLoginOpen(true)}
      />
    </div>
  );
}
