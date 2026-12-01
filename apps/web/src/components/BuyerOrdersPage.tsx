import {
  IconArrowLeft,
  IconCheck,
  IconClock,
  IconCopy,
  IconFileInvoice,
  IconLogout,
  IconMessageCircle,
  IconPrinter,
  IconQrcode,
  IconReceipt,
  IconRefresh,
  IconSearch,
  IconShieldLock,
  IconShoppingBag,
  IconShoppingCart,
  IconTag,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { readStoredCart } from '../lib/cartStorage';
import type { SessionUser, StorePublicConfig } from '../types';
import BottomSheetModal from './BottomSheetModal';
import BrandLogo from './BrandLogo';
import CartDrawerModal from './CartDrawerModal';
import InvoiceDocument from './InvoiceDocument';
import LogoutConfirmModal from './LogoutConfirmModal';
import NotificationBell from './NotificationBell';
import OrdersPreviewModal from './OrdersPreviewModal';
import SupportChatWidget from './SupportChatWidget';
import ThemeToggle from './ThemeToggle';

export interface BuyerOrderRecord {
  id: string;
  invoiceCode: string;
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  userName?: string;
  userEmail?: string;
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
  deliveries: Array<{
    id: string;
    productName: string;
    content: string;
  }>;
}

export interface BuyerTicketSummary {
  id: string;
  ticketCode: string;
  subject: string;
  category: 'pembayaran' | 'produk' | 'lainnya';
  invoiceCode: string | null;
  status: 'open' | 'closed';
  lastMessagePreview: string;
  lastMessageAt: number;
  unreadByUser: number;
  createdAt: number;
}

interface Props {
  initialUser: SessionUser;
  initialIsAdmin: boolean;
  initialConfig: StorePublicConfig;
  initialOrders: BuyerOrderRecord[];
  initialTickets: BuyerTicketSummary[];
}

type StatusFilter = 'all' | 'pending' | 'paid' | 'expired' | 'cancelled';

const STATUS_LABELS: Record<BuyerOrderRecord['status'], string> = {
  paid: 'Lunas',
  pending: 'Menunggu',
  expired: 'Kedaluwarsa',
  cancelled: 'Dibatalkan',
};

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

export default function BuyerOrdersPage({
  initialUser,
  initialIsAdmin,
  initialConfig,
  initialOrders,
  initialTickets,
}: Props) {
  const [orders, setOrders] = useState<BuyerOrderRecord[]>(initialOrders);
  const [tickets, setTickets] = useState<BuyerTicketSummary[]>(initialTickets);
  const [refreshing, setRefreshing] = useState(false);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');

  const [cartCount, setCartCount] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [notifRefreshTick, setNotifRefreshTick] = useState(0);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Invoice modal state
  const [invoiceOrder, setInvoiceOrder] = useState<BuyerOrderRecord | null>(null);
  const [portalReady, setPortalReady] = useState(false);

  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // Support chat integration triggers
  const [chatPrefill, setChatPrefill] = useState<{
    key: number;
    subject: string;
    category?: 'pembayaran' | 'produk' | 'lainnya';
    invoiceCode?: string;
  } | null>(null);
  const [openTicketReq, setOpenTicketReq] = useState<{
    key: number;
    ticketId?: string;
  } | null>(null);

  useEffect(() => {
    setPortalReady(true);
    const syncCart = () => {
      const items = readStoredCart();
      setCartCount(items.reduce((sum, i) => sum + i.quantity, 0));
    };
    syncCart();
    window.addEventListener('storage', syncCart);
    return () => {
      window.removeEventListener('storage', syncCart);
      document.body.classList.remove('th-printing-invoice');
    };
  }, []);

  const fetchAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const [ordRes, tktRes] = await Promise.all([
        fetch('/api/orders', { credentials: 'same-origin' }),
        fetch('/api/tickets', { credentials: 'same-origin' }),
      ]);
      const ordData = (await ordRes.json()) as { ok?: boolean; orders?: BuyerOrderRecord[] };
      if (ordData.ok && Array.isArray(ordData.orders)) {
        setOrders(ordData.orders);
      }
      const tktData = (await tktRes.json()) as { ok?: boolean; tickets?: BuyerTicketSummary[] };
      if (tktData.ok && Array.isArray(tktData.tickets)) {
        setTickets(tktData.tickets);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  const pendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'pending'),
    [orders],
  );
  const openTickets = useMemo(
    () => tickets.filter((t) => t.status === 'open'),
    [tickets],
  );

  // Live 1-second tick whenever any pending order exists
  useEffect(() => {
    if (pendingOrders.length === 0) return;
    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pendingOrders.length]);

  const stats = useMemo(() => {
    let paidCount = 0;
    let totalSpent = 0;
    for (const o of orders) {
      if (o.status === 'paid') {
        paidCount += 1;
        totalSpent += o.totalAmount;
      }
    }
    return {
      totalOrders: orders.length,
      paidCount,
      totalSpent,
      activeCount: pendingOrders.length + openTickets.length,
    };
  }, [orders, pendingOrders.length, openTickets.length]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: orders.length,
      pending: 0,
      paid: 0,
      expired: 0,
      cancelled: 0,
    };
    for (const o of orders) {
      counts[o.status] += 1;
    }
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const tokens = search
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return orders.filter((ord) => {
      if (statusFilter !== 'all' && ord.status !== statusFilter) return false;
      if (tokens.length === 0) return true;
      const itemNames = ord.items.map((i) => i.productName).join(' ');
      const haystack =
        `${ord.invoiceCode} ${STATUS_LABELS[ord.status]} ${ord.couponCode ?? ''} ${itemNames} ${ord.totalAmount}`.toLowerCase();
      return tokens.every((t) => haystack.includes(t));
    });
  }, [orders, statusFilter, search]);

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePrintInvoice = () => {
    if (!invoiceOrder || typeof window === 'undefined') return;
    document.body.classList.add('th-printing-invoice');
    const cleanup = () => {
      document.body.classList.remove('th-printing-invoice');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.requestAnimationFrame(() => {
      window.print();
      // Fallback cleanup in case browser doesn't fire afterprint
      window.setTimeout(() => {
        document.body.classList.remove('th-printing-invoice');
      }, 1500);
    });
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!window.confirm('Batalkan pesanan menunggu pembayaran ini?')) return;
    setCancellingId(orderId);
    try {
      await fetch(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      await fetchAll();
      setNotifRefreshTick((n) => n + 1);
    } finally {
      setCancellingId(null);
    }
  };

  const handleSignOut = async () => {
    setLogoutBusy(true);
    try {
      await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'same-origin' });
      window.location.href = '/';
    } catch {
      setLogoutBusy(false);
    }
  };

  const statusTabs: Array<{ key: StatusFilter; label: string }> = [
    { key: 'all', label: 'Semua' },
    { key: 'pending', label: 'Menunggu' },
    { key: 'paid', label: 'Lunas' },
    { key: 'expired', label: 'Kedaluwarsa' },
    { key: 'cancelled', label: 'Dibatalkan' },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      {/* Synchronized Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-base-300 bg-base-100/90 backdrop-blur-md">
        <div className="mx-auto flex h-15 max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
          <a href="/" className="flex items-center gap-2.5">
            <BrandLogo size={26} />
            <span className="text-[15px] font-bold tracking-tight">{initialConfig.storeName}</span>
          </a>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <ThemeToggle />

            <NotificationBell
              scope="buyer"
              enabled={true}
              refreshTrigger={notifRefreshTick}
              onNewNotification={(item) => {
                if (item.type.startsWith('order_') || item.type.startsWith('ticket_')) {
                  void fetchAll();
                }
              }}
            />

            <a
              href="/"
              className="btn btn-ghost btn-sm gap-1.5 px-2.5 text-xs font-medium"
            >
              <IconShoppingBag size={17} stroke={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Katalog</span>
            </a>

            <span className="tooltip tooltip-bottom th-tip-mobile-only" data-tip="Pesanan Saya">
              <button
                type="button"
                onClick={() => setOrdersOpen(true)}
                aria-label={
                  pendingOrders.length > 0
                    ? `Pesanan Saya (${pendingOrders.length} aktif)`
                    : 'Pesanan Saya'
                }
                className="btn btn-ghost btn-sm btn-square relative bg-base-200/80 sm:w-auto sm:gap-1.5 sm:px-3 sm:text-xs sm:font-semibold"
              >
                <IconReceipt size={18} stroke={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">Pesanan</span>
                {pendingOrders.length > 0 && (
                  <span
                    key={pendingOrders.length}
                    className="th-pop badge badge-warning badge-xs absolute -right-0.5 -top-0.5 min-w-4 px-1 font-bold tabular-nums sm:static"
                  >
                    {pendingOrders.length > 99 ? '99+' : pendingOrders.length}
                  </span>
                )}
              </button>
            </span>

            {initialIsAdmin && (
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
                aria-label={cartCount > 0 ? `Keranjang (${cartCount} item)` : 'Keranjang belanja'}
                className="btn btn-ghost btn-sm btn-square relative"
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

            <div className="dropdown dropdown-end">
              <button
                type="button"
                tabIndex={0}
                className="btn btn-ghost btn-sm gap-2 px-1.5 sm:px-2"
                aria-label="Menu akun"
              >
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                  {initialUser.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden max-w-24 truncate text-xs font-medium sm:inline">
                  {initialUser.name}
                </span>
              </button>
              <ul
                tabIndex={0}
                className="menu dropdown-content z-40 mt-2 w-56 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg"
              >
                <li className="menu-title px-2.5 py-1 text-[11px]">{initialUser.email}</li>
                <li>
                  <a href="/">
                    <IconShoppingBag size={16} stroke={1.75} aria-hidden="true" />
                    <span>Kembali ke Katalog</span>
                  </a>
                </li>
                {initialIsAdmin && (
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
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-24 sm:px-6 sm:py-9">
        {/* Page Header */}
        <div className="th-fade-up mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <a
              href="/"
              className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-base-content/60 hover:text-primary"
            >
              <IconArrowLeft size={14} stroke={1.75} aria-hidden="true" />
              <span>Kembali ke Katalog</span>
            </a>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Pesanan &amp; Aktivitas Saya
            </h1>
            <p className="mt-1 text-sm text-base-content/60">
              Pantau transaksi berjalan, tiket bantuan aktif, dan unduh invoice pembelian Anda.
            </p>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void fetchAll()}
            className="btn btn-ghost btn-sm gap-1.5 border border-base-300 bg-base-100 text-xs"
          >
            <IconRefresh
              size={15}
              stroke={1.75}
              className={refreshing ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </button>
        </div>

        {/* Summary KPI Strip */}
        <section
          aria-label="Ringkasan akun"
          className="th-fade-up mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4"
        >
          <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
            <div className="text-[11px] font-medium text-base-content/55">Total Pesanan</div>
            <div className="mt-1 text-xl font-bold tracking-tight tabular-nums">
              {stats.totalOrders}
            </div>
          </div>
          <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
            <div className="text-[11px] font-medium text-base-content/55">Transaksi Lunas</div>
            <div className="mt-1 text-xl font-bold tracking-tight text-success tabular-nums">
              {stats.paidCount}
            </div>
          </div>
          <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
            <div className="text-[11px] font-medium text-base-content/55">Total Belanja</div>
            <div className="mt-1 text-lg font-bold tracking-tight text-primary tabular-nums sm:text-xl">
              {formatRp(stats.totalSpent)}
            </div>
          </div>
          <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
            <div className="text-[11px] font-medium text-base-content/55">Aktivitas Berjalan</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-bold tracking-tight tabular-nums">
                {stats.activeCount}
              </span>
              <span className="text-[11px] text-base-content/55">
                {pendingOrders.length > 0 || openTickets.length > 0
                  ? `${pendingOrders.length} bayar · ${openTickets.length} tiket`
                  : 'Semua selesai'}
              </span>
            </div>
          </div>
        </section>

        {/* Active Buyer Activity Section (Pending Payments + Open Support Tickets) */}
        {(pendingOrders.length > 0 || openTickets.length > 0) && (
          <section aria-label="Aktivitas sekarang" className="th-fade-up mb-7 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold tracking-tight uppercase text-base-content/70">
                Aktivitas Sekarang
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Pending QRIS Orders */}
              {pendingOrders.length > 0 && (
                <div className="rounded-2xl border border-warning/40 bg-warning/5 p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex size-8 items-center justify-center rounded-lg bg-warning/20 text-warning-content">
                        <IconClock size={17} stroke={1.85} aria-hidden="true" />
                      </span>
                      <div>
                        <div className="text-sm font-bold">Menunggu Pembayaran</div>
                        <div className="text-[11px] text-base-content/60">
                          {pendingOrders.length} transaksi perlu diselesaikan
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {pendingOrders.map((ord) => {
                      const remaining = formatCountdown(ord.expiresAt, nowSec);
                      const isExpiredNow = ord.expiresAt <= nowSec;
                      return (
                        <div
                          key={ord.id}
                          className="rounded-xl border border-base-300 bg-base-100 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-bold">{ord.invoiceCode}</div>
                              <div className="mt-0.5 truncate text-xs text-base-content/70">
                                {ord.items.map((it) => `${it.productName} ×${it.quantity}`).join(', ')}
                              </div>
                            </div>
                            <span
                              className={`badge badge-sm shrink-0 font-mono tabular-nums ${
                                isExpiredNow ? 'badge-error badge-soft' : 'badge-warning'
                              }`}
                            >
                              {isExpiredNow ? 'Habis' : remaining}
                            </span>
                          </div>

                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-base-300/60 pt-2.5">
                            <span className="text-sm font-bold text-primary tabular-nums">
                              {formatRp(ord.totalAmount)}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {!isExpiredNow && ord.qrisSvg && (
                                <a
                                  href={`/bayar/${encodeURIComponent(ord.id)}`}
                                  className="btn btn-primary btn-sm h-8 gap-1.5 px-3 text-xs font-semibold"
                                >
                                  <IconQrcode size={14} stroke={1.85} aria-hidden="true" />
                                  <span>Bayar QRIS</span>
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => setInvoiceOrder(ord)}
                                className="btn btn-ghost btn-xs gap-1 border border-base-300"
                              >
                                <IconFileInvoice size={14} stroke={1.75} aria-hidden="true" />
                                <span>Invoice</span>
                              </button>
                              <button
                                type="button"
                                disabled={cancellingId === ord.id}
                                onClick={() => void handleCancelOrder(ord.id)}
                                className="btn btn-ghost btn-xs text-error"
                              >
                                Batalkan
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Open Support Tickets */}
              {openTickets.length > 0 && (
                <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex size-8 items-center justify-center rounded-lg bg-primary/12 text-primary">
                        <IconMessageCircle size={17} stroke={1.85} aria-hidden="true" />
                      </span>
                      <div>
                        <div className="text-sm font-bold">Tiket Bantuan Aktif</div>
                        <div className="text-[11px] text-base-content/60">
                          {openTickets.length} percakapan sedang berlangsung
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenTicketReq({ key: Date.now() })}
                      className="btn btn-ghost btn-xs text-primary"
                    >
                      Semua Tiket
                    </button>
                  </div>

                  <div className="space-y-2">
                    {openTickets.slice(0, 4).map((tkt) => (
                      <button
                        key={tkt.id}
                        type="button"
                        onClick={() => setOpenTicketReq({ key: Date.now(), ticketId: tkt.id })}
                        className="flex w-full items-start justify-between gap-3 rounded-xl border border-base-300 bg-base-200/35 p-3 text-left transition-colors hover:border-primary/40 hover:bg-base-200/65"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-base-content/55">
                              {tkt.ticketCode}
                            </span>
                            {tkt.invoiceCode && (
                              <span className="badge badge-ghost badge-xs font-mono">
                                {tkt.invoiceCode}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-xs font-semibold">{tkt.subject}</div>
                          <p className="mt-0.5 truncate text-[11px] text-base-content/60">
                            {tkt.lastMessagePreview}
                          </p>
                        </div>
                        {tkt.unreadByUser > 0 ? (
                          <span className="badge badge-primary badge-xs shrink-0 tabular-nums">
                            {tkt.unreadByUser} baru
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-primary shrink-0">
                            Buka
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Full Order History Section */}
        <section aria-label="Riwayat pesanan" className="th-fade-up">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-bold tracking-tight sm:text-lg">Riwayat Pesanan</h2>

            <label className="input input-sm flex w-full items-center gap-2 rounded-xl border-base-300 bg-base-100 sm:w-72">
              <IconSearch size={15} stroke={1.75} className="shrink-0 opacity-50" aria-hidden="true" />
              <input
                type="text"
                inputMode="search"
                placeholder="Cari invoice atau produk..."
                aria-label="Cari riwayat pesanan"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="grow text-sm"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Hapus pencarian"
                  className="btn btn-ghost btn-xs btn-circle h-5 min-h-0 w-5 opacity-70"
                >
                  <IconX size={13} stroke={1.75} aria-hidden="true" />
                </button>
              )}
            </label>
          </div>

          {/* Status Filter Pills */}
          <div className="th-scroll-pills mb-4 flex items-center gap-1.5 overflow-x-auto pb-1">
            {statusTabs.map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`btn btn-xs h-8 shrink-0 gap-1.5 rounded-full px-3.5 text-xs font-medium ${
                    active
                      ? 'btn-primary'
                      : 'btn-ghost border border-base-300 bg-base-100 text-base-content/75'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`tabular-nums text-[11px] ${
                      active ? 'text-primary-content/80' : 'text-base-content/45'
                    }`}
                  >
                    {statusCounts[tab.key]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Orders List */}
          {filteredOrders.length === 0 ? (
            <div className="rounded-2xl border border-base-300 bg-base-100 px-6 py-14 text-center">
              <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-2xl bg-base-200 text-base-content/50">
                <IconReceipt size={22} stroke={1.6} aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold">
                {orders.length === 0
                  ? 'Belum ada riwayat pesanan'
                  : 'Tidak ada pesanan yang cocok'}
              </p>
              <p className="mt-1 text-xs text-base-content/60">
                {orders.length === 0
                  ? 'Pesanan yang Anda buat akan muncul lengkap beserta invoice di sini.'
                  : 'Coba ubah filter status atau kata kunci pencarian.'}
              </p>
              {orders.length === 0 ? (
                <a href="/" className="btn btn-primary btn-sm mt-4">
                  Jelajahi Katalog
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('all');
                  }}
                  className="btn btn-ghost btn-sm mt-4 border border-base-300"
                >
                  Reset Filter
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((ord) => (
                <article
                  key={ord.id}
                  className="rounded-2xl border border-base-300 bg-base-100 p-4 transition-colors hover:border-base-content/20 sm:p-5"
                >
                  {/* Card Top Row */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold tracking-tight sm:text-sm">
                          {ord.invoiceCode}
                        </span>
                        <span
                          className={`badge badge-sm badge-soft ${
                            ord.status === 'paid'
                              ? 'badge-success'
                              : ord.status === 'pending'
                                ? 'badge-warning'
                                : ord.status === 'cancelled'
                                  ? 'badge-error'
                                  : 'badge-ghost'
                          }`}
                        >
                          {STATUS_LABELS[ord.status]}
                        </span>
                        {ord.couponCode && (
                          <span className="badge badge-ghost badge-xs gap-1 font-mono">
                            <IconTag size={11} stroke={1.75} aria-hidden="true" />
                            {ord.couponCode}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-base-content/55">
                        Dibuat {formatDate(ord.createdAt)}
                        {ord.status === 'paid' && ord.paidAt
                          ? ` · Lunas ${formatDate(ord.paidAt)}`
                          : ''}
                      </div>
                    </div>

                    <div className="text-left sm:text-right">
                      <div className="text-[11px] text-base-content/55">Total Bayar</div>
                      <div className="text-base font-bold text-primary tabular-nums">
                        {formatRp(ord.totalAmount)}
                      </div>
                    </div>
                  </div>

                  {/* Itemized List */}
                  <div className="mt-3 rounded-xl border border-base-300/70 bg-base-200/35 px-3.5 py-2.5">
                    <ul className="space-y-1.5 text-xs">
                      {ord.items.map((item, idx) => (
                        <li
                          key={`${item.productId}-${idx}`}
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="font-medium text-base-content/85">
                            {item.productName}{' '}
                            <span className="text-base-content/55 tabular-nums">
                              ×{item.quantity}
                            </span>
                          </span>
                          <span className="shrink-0 text-base-content/70 tabular-nums">
                            {formatRp(item.unitPrice * item.quantity)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Paid Digital Deliveries (Separate from Invoice for Privacy) */}
                  {ord.status === 'paid' && ord.deliveries.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      <div className="text-[11px] font-semibold text-base-content/60">
                        Konten / Kode Produk Digital
                      </div>
                      {ord.deliveries.map((del) => (
                        <div
                          key={del.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-base-300 bg-base-200/45 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-medium text-base-content/65">
                              {del.productName}
                            </div>
                            <code className="block truncate font-mono text-xs font-semibold">
                              {del.content}
                            </code>
                          </div>
                          <button
                            type="button"
                            onClick={() => void copyText(del.id, del.content)}
                            className={`btn btn-xs shrink-0 gap-1 ${
                              copiedId === del.id
                                ? 'btn-success text-success-content'
                                : 'btn-ghost border border-base-300 bg-base-100 text-primary'
                            }`}
                          >
                            {copiedId === del.id ? (
                              <>
                                <IconCheck size={14} stroke={2} aria-hidden="true" />
                                <span>Tersalin</span>
                              </>
                            ) : (
                              <>
                                <IconCopy size={14} stroke={1.75} aria-hidden="true" />
                                <span>Salin</span>
                              </>
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Card Footer Actions */}
                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-base-300/60 pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setInvoiceOrder(ord)}
                        className="btn btn-outline btn-xs h-8 gap-1.5 border-base-300 px-3"
                      >
                        <IconFileInvoice size={14} stroke={1.75} aria-hidden="true" />
                        <span>Lihat Invoice</span>
                      </button>

                      {ord.status === 'pending' && ord.qrisSvg && ord.expiresAt > nowSec && (
                        <a
                          href={`/bayar/${encodeURIComponent(ord.id)}`}
                          className="btn btn-primary btn-sm h-9 gap-1.5 px-3.5 text-xs font-semibold"
                        >
                          <IconQrcode size={15} stroke={1.85} aria-hidden="true" />
                          <span>Bayar QRIS</span>
                        </a>
                      )}

                      {ord.status === 'pending' && (
                        <button
                          type="button"
                          disabled={cancellingId === ord.id}
                          onClick={() => void handleCancelOrder(ord.id)}
                          className="btn btn-ghost btn-xs h-8 text-error"
                        >
                          Batalkan
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setChatPrefill({
                          key: Date.now(),
                          subject: `Bantuan pesanan ${ord.invoiceCode}`,
                          category: ord.status === 'paid' ? 'produk' : 'pembayaran',
                          invoiceCode: ord.invoiceCode,
                        })
                      }
                      className="btn btn-ghost btn-xs h-8 gap-1 text-base-content/65 hover:text-primary"
                    >
                      <IconMessageCircle size={14} stroke={1.75} aria-hidden="true" />
                      <span>Bantuan</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Invoice Modal Popup */}
      <BottomSheetModal
        open={Boolean(invoiceOrder)}
        onClose={() => setInvoiceOrder(null)}
        title={invoiceOrder ? `Invoice ${invoiceOrder.invoiceCode}` : 'Invoice'}
        subtitle={invoiceOrder ? STATUS_LABELS[invoiceOrder.status] : undefined}
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconFileInvoice size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="xl"
        closeLabel="Tutup invoice"
        footer={
          invoiceOrder ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setInvoiceOrder(null)}
                className="btn btn-ghost btn-sm border border-base-300"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={handlePrintInvoice}
                className="btn btn-primary btn-sm gap-1.5 px-4"
              >
                <IconPrinter size={16} stroke={1.75} aria-hidden="true" />
                <span>Cetak / Simpan PDF</span>
              </button>
            </div>
          ) : undefined
        }
      >
        {invoiceOrder && (
          <InvoiceDocument
            order={invoiceOrder}
            buyerName={initialUser.name}
            buyerEmail={initialUser.email}
            config={initialConfig}
            variant="modal"
          />
        )}
      </BottomSheetModal>

      {/* Print-Only Portal Sheet (Crisp White A4 Paper regardless of Dark Mode or Modal Scroll) */}
      {portalReady &&
        invoiceOrder &&
        createPortal(
          <div className="th-invoice-print-sheet" aria-hidden="true">
            <InvoiceDocument
              order={invoiceOrder}
              buyerName={initialUser.name}
              buyerEmail={initialUser.email}
              config={initialConfig}
              variant="print"
            />
          </div>,
          document.body,
        )}

      <CartDrawerModal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        onCartChange={(totalQty) => setCartCount(totalQty)}
      />

      <OrdersPreviewModal
        open={ordersOpen}
        onClose={() => setOrdersOpen(false)}
      />

      {/* Logout Confirmation Modal */}
      <LogoutConfirmModal
        open={logoutOpen}
        busy={logoutBusy}
        onClose={() => setLogoutOpen(false)}
        onConfirm={handleSignOut}
      />

      {/* Floating Support Chat Widget */}
      <SupportChatWidget
        user={initialUser}
        cartCount={cartCount}
        orders={orders.map((o) => ({
          id: o.id,
          invoiceCode: o.invoiceCode,
          status: o.status,
          totalAmount: o.totalAmount,
        }))}
        onEnsureOrders={() => {}}
        onRequireLogin={() => {
          window.location.href = '/login?next=/pesanan';
        }}
        prefillRequest={chatPrefill}
        openTicketRequest={openTicketReq}
      />
    </div>
  );
}
