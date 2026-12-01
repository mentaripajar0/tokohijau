import {
  IconAlertCircle,
  IconArrowLeft,
  IconBrandTelegram,
  IconCheck,
  IconCircleCheck,
  IconClock,
  IconCopy,
  IconDownload,
  IconLogout,
  IconPackage,
  IconPrinter,
  IconQrcode,
  IconReceipt,
  IconRefresh,
  IconShieldLock,
  IconShoppingCart,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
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

export interface PaymentOrderData {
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

interface Props {
  initialUser: SessionUser;
  initialIsAdmin: boolean;
  initialConfig: StorePublicConfig;
  initialOrder: PaymentOrderData | null;
}

function formatRp(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

function formatCountdown(expiresAt: number, nowSec: number): string {
  const diff = Math.max(0, expiresAt - nowSec);
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function PaymentQrisPage({
  initialUser,
  initialIsAdmin,
  initialConfig,
  initialOrder,
}: Props) {
  const [order, setOrder] = useState<PaymentOrderData | null>(initialOrder);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const [checkingStatus, setCheckingStatus] = useState(false);
  const [notifyingAdmin, setNotifyingAdmin] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [cartCount, setCartCount] = useState(0);
  const [activeOrderCount, setActiveOrderCount] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
    const stored = readStoredCart();
    setCartCount(stored.reduce((sum, i) => sum + i.quantity, 0));
  }, []);

  // 1-second live countdown ticker while pending
  useEffect(() => {
    if (!order || order.status !== 'pending') return;
    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [order?.status]);

  const fetchLatestOrder = useCallback(async () => {
    if (!order) return null;
    const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { order?: PaymentOrderData };
    if (data.order) {
      setOrder(data.order);
      return data.order;
    }
    return null;
  }, [order?.id]);

  // Automatic 4-second polling while order is pending
  useEffect(() => {
    if (!order || order.status !== 'pending') return;
    const poll = window.setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      try {
        await fetchLatestOrder();
      } catch {
        // ignore transient errors
      }
    }, 4000);

    const onWake = () => {
      if (document.visibilityState === 'visible') void fetchLatestOrder();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [order?.id, order?.status, fetchLatestOrder]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === key ? null : cur));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCheckStatusNow = async () => {
    if (!order) return;
    setCheckingStatus(true);
    setStatusMsg(null);
    try {
      const updated = await fetchLatestOrder();
      if (!updated) {
        setStatusMsg({ type: 'error', text: 'Gagal memeriksa status pesanan. Coba lagi.' });
        return;
      }
      if (updated.status === 'paid') {
        setStatusMsg({ type: 'success', text: 'Pembayaran terkonfirmasi! Produk Anda siap disalin.' });
      } else if (updated.status === 'expired') {
        setStatusMsg({ type: 'error', text: 'Waktu pembayaran sudah habis.' });
      } else if (updated.status === 'cancelled') {
        setStatusMsg({ type: 'info', text: 'Pesanan ini telah dibatalkan.' });
      } else {
        setStatusMsg({
          type: 'info',
          text: 'Pembayaran belum terdeteksi. Pastikan nominal transfer sudah sesuai sampai 3 digit terakhir.',
        });
      }
    } catch {
      setStatusMsg({ type: 'error', text: 'Koneksi gagal saat memeriksa status.' });
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleNotifyAdminPaid = async () => {
    if (!order) return;
    setNotifyingAdmin(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/notify-paid`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setStatusMsg({
          type: 'error',
          text: data.error?.message ?? 'Gagal mengirim permintaan pengecekan.',
        });
        return;
      }
      setStatusMsg({
        type: 'success',
        text: data.message ?? 'Notifikasi terkirim ke admin. Mohon tunggu konfirmasi sebentar.',
      });
    } catch {
      setStatusMsg({ type: 'error', text: 'Koneksi terputus saat menghubungi admin.' });
    } finally {
      setNotifyingAdmin(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!order) return;
    setCancelling(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/cancel`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setStatusMsg({
          type: 'error',
          text: data?.error?.message ?? 'Pesanan tidak dapat dibatalkan.',
        });
        return;
      }
      setConfirmCancel(false);
      setOrder((prev) => (prev ? { ...prev, status: 'cancelled', qrisSvg: null } : prev));
    } catch {
      setStatusMsg({ type: 'error', text: 'Gagal membatalkan pesanan.' });
    } finally {
      setCancelling(false);
    }
  };

  const handleDownloadQrisPng = async () => {
    if (!order?.qrisSvg) return;
    setDownloadingPng(true);
    try {
      const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(order.qrisSvg)}`;
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('QR load failed'));
        el.src = svgUrl;
      });

      const canvas = document.createElement('canvas');
      const width = 720;
      const height = 900;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      // Clean white card background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      // Subtle emerald accent bar on top
      ctx.fillStyle = '#059669';
      ctx.fillRect(0, 0, width, 16);

      // Store name & invoice header
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(initialConfig.storeName, width / 2, 78);

      ctx.fillStyle = '#475569';
      ctx.font = '500 22px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(order.invoiceCode, width / 2, 114);

      // Crisp QRIS graphic
      const qrSize = 540;
      const qrX = (width - qrSize) / 2;
      const qrY = 148;
      ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

      // Exact nominal footer
      ctx.fillStyle = '#64748B';
      ctx.font = '500 22px system-ui, -apple-system, sans-serif';
      ctx.fillText('Total Bayar Persis (QRIS)', width / 2, 742);

      ctx.fillStyle = '#059669';
      ctx.font = 'bold 46px system-ui, -apple-system, sans-serif';
      ctx.fillText(formatRp(order.totalAmount), width / 2, 798);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '400 18px system-ui, -apple-system, sans-serif';
      ctx.fillText('Upload gambar ini di aplikasi e-wallet atau mobile banking', width / 2, 846);

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `QRIS-${order.invoiceCode}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      setStatusMsg({
        type: 'error',
        text: 'Gagal menyimpan gambar QRIS. Anda tetap bisa screenshot halaman ini.',
      });
    } finally {
      setDownloadingPng(false);
    }
  };

  const handlePrintInvoice = () => {
    if (!order) return;
    document.body.classList.add('th-printing-invoice');
    const cleanup = () => {
      document.body.classList.remove('th-printing-invoice');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => window.print(), 60);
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

  const isCountdownExpired = Boolean(
    order && order.status === 'pending' && order.expiresAt <= nowSec,
  );
  const effectiveStatus = isCountdownExpired ? 'expired' : order?.status ?? null;
  const remainingSec = order ? Math.max(0, order.expiresAt - nowSec) : 0;
  const notifyWaitSec = order ? Math.max(0, 30 - (nowSec - order.createdAt)) : 0;

  return (
    <div className="flex min-h-screen flex-col">
      {/* Sticky Minimal Navbar */}
      <header className="sticky top-0 z-30 border-b border-base-300 bg-base-100/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <a
              href="/pesanan"
              className="btn btn-ghost btn-sm gap-1.5 px-2.5 text-base-content/75 hover:text-base-content"
            >
              <IconArrowLeft size={17} stroke={1.9} aria-hidden="true" />
              <span className="hidden sm:inline">Pesanan</span>
            </a>
            <span className="h-5 w-px bg-base-300" aria-hidden="true" />
            <a href="/" className="flex items-center gap-2">
              <BrandLogo size={28} />
              <span className="text-base font-bold tracking-tight">{initialConfig.storeName}</span>
            </a>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <ThemeToggle />
            <NotificationBell
              scope="buyer"
              onCountsChange={({ activeOrderCount: count }) => setActiveOrderCount(count)}
            />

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

            <div className="dropdown dropdown-end">
              <button
                type="button"
                tabIndex={0}
                aria-label={`Menu akun ${initialUser.name}`}
                className="btn btn-ghost btn-sm gap-2 px-2"
              >
                {initialUser.image ? (
                  <img
                    src={initialUser.image}
                    alt={initialUser.name}
                    className="size-7 rounded-full border border-base-300 object-cover"
                  />
                ) : (
                  <span className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                    {initialUser.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="hidden max-w-24 truncate text-xs font-medium sm:inline">
                  {initialUser.name}
                </span>
              </button>
              <ul
                tabIndex={0}
                className="dropdown-content menu z-50 mt-2 w-52 rounded-box border border-base-300 bg-base-100 p-1.5 text-sm shadow-lg"
              >
                <li className="menu-title px-2.5 py-1 text-[11px]">{initialUser.email}</li>
                <li>
                  <a href="/pesanan">
                    <IconReceipt size={16} stroke={1.75} aria-hidden="true" />
                    <span>Pesanan Saya</span>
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

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {!order ? (
          <div className="th-fade-up rounded-2xl border border-base-300 bg-base-100 px-6 py-14 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-error/10 text-error">
              <IconAlertCircle size={28} stroke={1.75} aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-xl font-bold">Pesanan tidak ditemukan</h1>
            <p className="mx-auto mt-1 max-w-sm text-sm text-base-content/60">
              Pesanan ini tidak ada atau bukan milik akun Anda.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <a href="/pesanan" className="btn btn-primary h-12 gap-2 px-6 text-sm font-semibold">
                <IconReceipt size={18} stroke={1.8} aria-hidden="true" />
                <span>Lihat Pesanan Saya</span>
              </a>
              <a
                href="/"
                className="btn btn-outline h-12 gap-2 border-base-300 px-6 text-sm font-semibold"
              >
                <IconPackage size={18} stroke={1.8} aria-hidden="true" />
                <span>Kembali ke Katalog</span>
              </a>
            </div>
          </div>
        ) : (
          <>
            {/* Progress Steps */}
            <div className="mb-6 rounded-2xl border border-base-300 bg-base-100 px-4 py-4 sm:px-6">
              <ul className="steps steps-horizontal w-full text-xs sm:text-sm">
                <li className="step step-primary font-medium">Ringkasan</li>
                <li
                  className={`step ${
                    effectiveStatus === 'pending' || effectiveStatus === 'paid'
                      ? 'step-primary font-semibold'
                      : 'text-base-content/55'
                  }`}
                >
                  Pembayaran QRIS
                </li>
                <li
                  className={`step ${
                    effectiveStatus === 'paid'
                      ? 'step-primary font-semibold'
                      : 'text-base-content/55'
                  }`}
                >
                  Selesai
                </li>
              </ul>
            </div>

            {/* PENDING STATE: Full dedicated QRIS Payment Page */}
            {effectiveStatus === 'pending' && (
              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
                {/* Left Column: Crisp QRIS + Exact Total + Quick Actions */}
                <section className="rounded-2xl border border-base-300 bg-base-100 p-5 text-center sm:p-7 lg:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-base-200/80 px-4 py-3 text-xs sm:text-sm">
                    <div className="flex items-center gap-2">
                      <IconQrcode size={18} stroke={1.8} className="text-primary" aria-hidden="true" />
                      <span className="font-mono font-bold">{order.invoiceCode}</span>
                    </div>
                    <span
                      className={`badge h-7 gap-1.5 px-3 font-mono text-xs font-bold tabular-nums ${
                        remainingSec <= 120 ? 'badge-error' : 'badge-warning'
                      }`}
                    >
                      <IconClock size={14} stroke={2} aria-hidden="true" />
                      <span>Sisa {formatCountdown(order.expiresAt, nowSec)}</span>
                    </span>
                  </div>

                  {/* Large QRIS Card */}
                  <div className="mx-auto mt-6 w-64 rounded-2xl border border-base-300 bg-white p-4 shadow-sm sm:w-72">
                    {order.qrisSvg ? (
                      <img
                        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(order.qrisSvg)}`}
                        alt={`QRIS Pembayaran ${order.invoiceCode}`}
                        className="h-auto w-full"
                      />
                    ) : (
                      <div className="py-24 text-xs text-slate-500">Memuat kode QRIS...</div>
                    )}
                  </div>

                  {/* Exact Amount Highlight */}
                  <div className="mt-5 rounded-2xl border border-primary/30 bg-primary/8 px-4 py-4">
                    <div className="text-xs font-medium text-base-content/70">
                      Total Bayar Persis (termasuk kode unik +{order.uniqueCode})
                    </div>
                    <div className="mt-1 text-3xl font-extrabold tracking-tight text-primary tabular-nums sm:text-4xl">
                      {formatRp(order.totalAmount)}
                    </div>
                    <p className="mt-1.5 text-xs text-base-content/65">
                      Scan atau upload QRIS di atas via DANA, GoPay, OVO, ShopeePay, atau mobile banking.
                    </p>
                  </div>

                  {/* Quick Copy Amount & Download QRIS Buttons */}
                  <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => void copyText('amount', String(order.totalAmount))}
                      className="btn btn-outline h-11 w-full gap-2 border-base-300 text-sm font-semibold"
                    >
                      {copiedId === 'amount' ? (
                        <IconCheck size={18} stroke={2.1} className="text-success" aria-hidden="true" />
                      ) : (
                        <IconCopy size={18} stroke={1.85} aria-hidden="true" />
                      )}
                      <span>{copiedId === 'amount' ? 'Nominal Tersalin!' : 'Salin Nominal'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!order.qrisSvg || downloadingPng}
                      onClick={() => void handleDownloadQrisPng()}
                      className="btn btn-outline h-11 w-full gap-2 border-base-300 text-sm font-semibold"
                    >
                      {downloadingPng ? (
                        <span className="loading loading-spinner loading-sm" />
                      ) : (
                        <IconDownload size={18} stroke={1.85} aria-hidden="true" />
                      )}
                      <span>{downloadingPng ? 'Menyiapkan...' : 'Simpan QRIS (PNG)'}</span>
                    </button>
                  </div>

                  <div className="mt-5 flex items-center justify-center gap-2 text-xs text-base-content/60">
                    <span className="loading loading-spinner loading-xs text-primary" />
                    <span>Memeriksa status pembayaran secara otomatis...</span>
                  </div>
                </section>

                {/* Right Column: Large Action Buttons & Order Summary */}
                <aside className="space-y-5 lg:sticky lg:top-24 lg:col-span-5">
                  <div className="rounded-2xl border border-base-300 bg-base-100 p-5 sm:p-6">
                    <h2 className="text-base font-bold tracking-tight">Tindakan Pembayaran</h2>
                    <p className="mt-1 text-xs leading-relaxed text-base-content/60">
                      Setelah selesai transfer, halaman ini akan otomatis terbuka dalam beberapa detik. Anda juga bisa cek manual di bawah.
                    </p>

                    {statusMsg && (
                      <div
                        className={`th-fade-up alert mt-4 text-xs leading-relaxed ${
                          statusMsg.type === 'success'
                            ? 'alert-success'
                            : statusMsg.type === 'error'
                              ? 'alert-error'
                              : 'alert-info'
                        }`}
                      >
                        <span>{statusMsg.text}</span>
                      </div>
                    )}

                    <div className="mt-5 space-y-3">
                      <button
                        type="button"
                        disabled={checkingStatus}
                        onClick={() => void handleCheckStatusNow()}
                        className="btn btn-primary h-12 w-full gap-2 text-base font-semibold"
                      >
                        <IconRefresh
                          size={19}
                          stroke={1.9}
                          className={checkingStatus ? 'animate-spin' : ''}
                          aria-hidden="true"
                        />
                        <span>{checkingStatus ? 'Memeriksa...' : 'Cek Status Pembayaran'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={notifyingAdmin || notifyWaitSec > 0}
                        onClick={() => void handleNotifyAdminPaid()}
                        className="btn btn-outline h-11 w-full gap-2 border-base-300 text-sm font-semibold"
                      >
                        <IconBrandTelegram size={18} stroke={1.85} aria-hidden="true" />
                        <span>
                          {notifyingAdmin
                            ? 'Mengirim notifikasi...'
                            : notifyWaitSec > 0
                              ? `Minta Cek Admin (${notifyWaitSec}d)`
                              : 'Sudah Bayar? Minta Cek Admin'}
                        </span>
                      </button>

                      {!confirmCancel ? (
                        <button
                          type="button"
                          onClick={() => setConfirmCancel(true)}
                          className="btn btn-ghost h-11 w-full gap-2 text-sm font-medium text-error hover:bg-error/10"
                        >
                          <IconX size={18} stroke={1.9} aria-hidden="true" />
                          <span>Batalkan Pesanan</span>
                        </button>
                      ) : (
                        <div className="th-fade-up rounded-xl border border-error/30 bg-error/8 p-3.5">
                          <p className="text-xs font-medium text-error">
                            Yakin batalkan pesanan ini? Stok yang dikunci akan dilepas kembali.
                          </p>
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={cancelling}
                              onClick={() => setConfirmCancel(false)}
                              className="btn btn-ghost h-10 text-xs font-semibold"
                            >
                              Tidak
                            </button>
                            <button
                              type="button"
                              disabled={cancelling}
                              onClick={() => void handleCancelOrder()}
                              className="btn btn-error h-10 text-xs font-semibold"
                            >
                              {cancelling ? 'Membatalkan...' : 'Ya, Batalkan'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Order Items Summary Card */}
                  <div className="rounded-2xl border border-base-300 bg-base-100 p-5 sm:p-6">
                    <h3 className="text-sm font-bold tracking-tight">Rincian Pesanan</h3>
                    <ul className="mt-3 divide-y divide-base-300 text-sm">
                      {order.items.map((item, idx) => (
                        <li key={`${item.productId}-${idx}`} className="flex justify-between gap-2 py-2.5 first:pt-0">
                          <span className="text-base-content/85">
                            {item.productName}{' '}
                            <span className="text-xs text-base-content/55">×{item.quantity}</span>
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums">
                            {formatRp(item.unitPrice * item.quantity)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <div className="mt-3 space-y-1.5 border-t border-base-300 pt-3 text-xs text-base-content/70">
                      <div className="flex justify-between">
                        <span>Subtotal</span>
                        <span className="tabular-nums">{formatRp(order.subtotal)}</span>
                      </div>
                      {order.discountAmount > 0 && (
                        <div className="flex justify-between text-success">
                          <span>Diskon {order.couponCode ? `(${order.couponCode})` : ''}</span>
                          <span className="tabular-nums">-{formatRp(order.discountAmount)}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>Kode Unik</span>
                        <span className="tabular-nums">+{formatRp(order.uniqueCode)}</span>
                      </div>
                      <div className="flex justify-between pt-1.5 text-sm font-bold text-base-content">
                        <span>Total</span>
                        <span className="text-primary tabular-nums">{formatRp(order.totalAmount)}</span>
                      </div>
                    </div>
                  </div>
                </aside>
              </div>
            )}

            {/* PAID STATE: Instant Delivery + Large Copy Buttons + Invoice */}
            {effectiveStatus === 'paid' && (
              <div className="th-fade-up mx-auto max-w-2xl space-y-5">
                <section className="rounded-2xl border border-success/30 bg-base-100 p-6 text-center shadow-xs sm:p-8">
                  <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-success/15 text-success">
                    <IconCircleCheck size={32} stroke={1.9} aria-hidden="true" />
                  </div>
                  <h1 className="mt-4 text-xl font-bold tracking-tight sm:text-2xl">
                    Pembayaran Diterima!
                  </h1>
                  <p className="mt-1 text-sm text-base-content/65">
                    Invoice <span className="font-mono font-semibold text-base-content">{order.invoiceCode}</span> lunas. Produk digital Anda sudah siap di bawah ini.
                  </p>

                  {order.deliveries.length > 0 && (
                    <div className="mt-6 space-y-3 text-left">
                      {order.deliveries.map((del) => (
                        <div
                          key={del.id}
                          className="rounded-xl border border-base-300 bg-base-200/60 p-4"
                        >
                          <div className="text-xs font-semibold text-base-content/75">
                            {del.productName}
                          </div>
                          <div className="mt-2 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                            <code className="block flex-1 break-all rounded-lg border border-base-300 bg-base-100 px-3.5 py-2.5 font-mono text-xs sm:text-sm">
                              {del.content}
                            </code>
                            <button
                              type="button"
                              onClick={() => void copyText(del.id, del.content)}
                              className="btn btn-primary h-10 shrink-0 gap-1.5 px-4 text-sm font-semibold"
                            >
                              {copiedId === del.id ? (
                                <IconCheck size={16} stroke={2.1} aria-hidden="true" />
                              ) : (
                                <IconCopy size={16} stroke={1.85} aria-hidden="true" />
                              )}
                              <span>{copiedId === del.id ? 'Tersalin!' : 'Salin Kode'}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setInvoiceOpen(true)}
                      className="btn btn-outline h-12 w-full gap-2 border-base-300 text-sm font-semibold"
                    >
                      <IconPrinter size={18} stroke={1.85} aria-hidden="true" />
                      <span>Lihat &amp; Cetak Invoice</span>
                    </button>
                    <a
                      href="/pesanan"
                      className="btn btn-primary h-12 w-full gap-2 text-sm font-semibold"
                    >
                      <IconReceipt size={18} stroke={1.85} aria-hidden="true" />
                      <span>Semua Pesanan</span>
                    </a>
                  </div>

                  <div className="mt-3">
                    <a
                      href="/"
                      className="btn btn-ghost h-11 w-full gap-2 text-sm font-medium text-base-content/75"
                    >
                      <IconPackage size={17} stroke={1.8} aria-hidden="true" />
                      <span>Kembali Belanja</span>
                    </a>
                  </div>
                </section>
              </div>
            )}

            {/* EXPIRED / CANCELLED STATE */}
            {(effectiveStatus === 'expired' || effectiveStatus === 'cancelled') && (
              <div className="th-fade-up mx-auto max-w-lg rounded-2xl border border-base-300 bg-base-100 px-6 py-12 text-center">
                <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-error/10 text-error">
                  <IconAlertCircle size={30} stroke={1.75} aria-hidden="true" />
                </div>
                <h1 className="mt-4 text-xl font-bold">
                  {effectiveStatus === 'expired' ? 'Waktu Pembayaran Habis' : 'Pesanan Dibatalkan'}
                </h1>
                <p className="mx-auto mt-1.5 max-w-sm text-sm text-base-content/65">
                  {effectiveStatus === 'expired'
                    ? `Batas waktu bayar untuk ${order.invoiceCode} sudah melewati 10 menit dan stok telah dikembalikan.`
                    : `Pesanan ${order.invoiceCode} sudah dibatalkan dan stok yang dikunci telah dikembalikan.`}
                </p>
                <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <a href="/" className="btn btn-primary h-12 w-full gap-2 text-sm font-semibold">
                    <IconPackage size={18} stroke={1.85} aria-hidden="true" />
                    <span>Belanja Lagi</span>
                  </a>
                  <a
                    href="/pesanan"
                    className="btn btn-outline h-12 w-full gap-2 border-base-300 text-sm font-semibold"
                  >
                    <IconReceipt size={18} stroke={1.85} aria-hidden="true" />
                    <span>Riwayat Pesanan</span>
                  </a>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Invoice Modal */}
      {order && (
        <BottomSheetModal
          open={invoiceOpen}
          onClose={() => setInvoiceOpen(false)}
          title={`Invoice ${order.invoiceCode}`}
          icon={
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
              <IconReceipt size={19} stroke={1.75} aria-hidden="true" />
            </span>
          }
          size="lg"
          closeLabel="Tutup invoice"
          footer={
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handlePrintInvoice}
                className="btn btn-primary h-11 flex-1 gap-2 text-sm font-semibold"
              >
                <IconPrinter size={18} stroke={1.85} aria-hidden="true" />
                <span>Cetak / Simpan PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setInvoiceOpen(false)}
                className="btn btn-ghost h-11 px-5 text-sm font-medium"
              >
                Tutup
              </button>
            </div>
          }
        >
          <InvoiceDocument
            order={order}
            buyerName={order.userName ?? initialUser.name}
            buyerEmail={order.userEmail ?? initialUser.email}
            config={initialConfig}
            variant="modal"
          />
        </BottomSheetModal>
      )}

      {/* A4 White-Paper Print Portal */}
      {mounted &&
        order &&
        createPortal(
          <div className="th-invoice-print-sheet" aria-hidden="true">
            <InvoiceDocument
              order={order}
              buyerName={order.userName ?? initialUser.name}
              buyerEmail={order.userEmail ?? initialUser.email}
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
        onPendingCountChange={(count) => setActiveOrderCount(count)}
      />

      <LogoutConfirmModal
        open={logoutOpen}
        busy={logoutBusy}
        onClose={() => setLogoutOpen(false)}
        onConfirm={handleSignOut}
      />

      <SupportChatWidget
        user={initialUser}
        cartCount={cartCount}
        orders={order ? [order] : []}
        onEnsureOrders={() => {}}
        onRequireLogin={() => {
          window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
        }}
      />
    </div>
  );
}
