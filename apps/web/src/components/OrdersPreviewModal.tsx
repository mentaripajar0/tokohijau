import {
  IconArrowRight,
  IconCheck,
  IconCopy,
  IconQrcode,
  IconReceipt,
} from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import BottomSheetModal from './BottomSheetModal';

interface OrderSummaryItem {
  id: string;
  invoiceCode: string;
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  totalAmount: number;
  createdAt: number;
  qrisSvg: string | null;
  items: Array<{ productId: string; productName: string; unitPrice: number; quantity: number }>;
  deliveries: Array<{ id: string; productName: string; content: string }>;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onPendingCountChange?: (pendingCount: number) => void;
}

function formatRp(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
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

export default function OrdersPreviewModal({ open, onClose, onPendingCountChange }: Props) {
  const [orders, setOrders] = useState<OrderSummaryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/orders', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; orders?: OrderSummaryItem[] };
      if (data.ok && Array.isArray(data.orders)) {
        setOrders(data.orders);
        onPendingCountChange?.(data.orders.filter((o) => o.status === 'pending').length);
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    if (open) {
      void loadOrders();
    }
  }, [open, loadOrders]);

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title="Pesanan Saya"
      subtitle={
        !loading && orders.length > 5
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
        <a href="/pesanan" className="btn btn-primary h-11 w-full gap-2 text-sm font-semibold">
          <span>Lihat Semua Pesanan</span>
          <IconArrowRight size={17} stroke={1.85} aria-hidden="true" />
        </a>
      }
    >
      <div className="space-y-3">
        {loading && orders.length === 0 ? (
          <div className="py-10 text-center">
            <span className="loading loading-spinner loading-md text-primary" />
          </div>
        ) : orders.length === 0 ? (
          <p className="py-10 text-center text-sm text-base-content/60">
            Belum ada riwayat pesanan.
          </p>
        ) : (
          orders.slice(0, 5).map((ord) => (
            <div
              key={ord.id}
              className="rounded-xl border border-base-300 bg-base-200/40 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-xs font-semibold">{ord.invoiceCode}</div>
                  <div className="text-[11px] text-base-content/55">
                    {formatDate(ord.createdAt)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold tabular-nums">
                    {formatRp(ord.totalAmount)}
                  </span>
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
                <a
                  href={`/bayar/${encodeURIComponent(ord.id)}`}
                  className="btn btn-primary btn-sm mt-3 h-9 gap-1.5 px-4 text-xs font-semibold"
                >
                  <IconQrcode size={15} stroke={1.85} aria-hidden="true" />
                  <span>Lanjutkan Bayar QRIS</span>
                </a>
              )}

              {ord.status === 'paid' && ord.deliveries.length > 0 && (
                <div className="mt-2.5 space-y-1.5">
                  {ord.deliveries.map((del) => (
                    <div
                      key={del.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-base-300 bg-base-100 px-3 py-2"
                    >
                      <span className="truncate font-mono text-xs">{del.content}</span>
                      <button
                        type="button"
                        onClick={() => void copyText(del.id, del.content)}
                        aria-label={copiedId === del.id ? 'Tersalin' : 'Salin kode produk'}
                        className="btn btn-ghost btn-xs h-8 gap-1 px-2.5 text-primary"
                      >
                        {copiedId === del.id ? (
                          <IconCheck size={15} stroke={2} aria-hidden="true" />
                        ) : (
                          <IconCopy size={15} stroke={1.8} aria-hidden="true" />
                        )}
                        <span className="hidden sm:inline">
                          {copiedId === del.id ? 'Tersalin' : 'Salin'}
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </BottomSheetModal>
  );
}
