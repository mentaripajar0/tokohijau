import { IconCheck, IconRefresh, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';

interface AdminOrder {
  id: string;
  invoiceCode: string;
  userEmail: string;
  userName: string;
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  subtotal: number;
  discountAmount: number;
  uniqueCode: number;
  totalAmount: number;
  couponCode: string | null;
  confirmedBy: string | null;
  createdAt: number;
  paidAt: number | null;
  items: Array<{ productName: string; quantity: number; unitPrice: number }>;
}

function formatRp(n: number) {
  return `Rp ${n.toLocaleString('id-ID')}`;
}

function formatDate(unixSec: number) {
  return new Date(unixSec * 1000).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminOrders() {
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [filter, setFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = filter === 'all' ? '' : `?status=${encodeURIComponent(filter)}`;
      const res = await fetch(`/api/admin/orders${q}`, { credentials: 'same-origin' });
      const data = (await res.json()) as { ok?: boolean; orders?: AdminOrder[] };
      if (data.ok && data.orders) setOrders(data.orders);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleConfirm = async (ord: AdminOrder) => {
    if (
      !window.confirm(
        `Konfirmasi lunas manual untuk ${ord.invoiceCode} (${formatRp(ord.totalAmount)})? Stok akan langsung dikirim ke pembeli.`,
      )
    ) {
      return;
    }
    setError('');
    const res = await fetch(`/api/admin/orders/${ord.id}/confirm`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
    if (!res.ok || !data.ok) {
      setError(data.error?.message ?? 'Gagal konfirmasi pesanan.');
      return;
    }
    setNotice(`Pesanan ${ord.invoiceCode} dikonfirmasi lunas & produk terkirim.`);
    await load();
  };

  const handleCancel = async (ord: AdminOrder) => {
    if (!window.confirm(`Batalkan pesanan ${ord.invoiceCode} dan lepaskan stok reserved?`)) return;
    setError('');
    const res = await fetch(`/api/admin/orders/${ord.id}/cancel`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
    if (!res.ok || !data.ok) {
      setError(data.error?.message ?? 'Gagal membatalkan pesanan.');
      return;
    }
    setNotice(`Pesanan ${ord.invoiceCode} dibatalkan.`);
    await load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Pesanan</h1>
          <p className="text-xs text-base-content/60">
            Verifikasi otomatis via Payhook DANA Bisnis, atau konfirmasi manual sebagai cadangan.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="join">
            {(['all', 'pending', 'paid', 'expired', 'cancelled'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setFilter(s)}
                className={`btn btn-xs join-item ${filter === s ? 'btn-primary' : 'btn-ghost bg-base-100'}`}
              >
                {s === 'all' ? 'Semua' : s}
              </button>
            ))}
          </div>
          <span className="tooltip tooltip-left" data-tip="Muat ulang">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-label="Muat ulang pesanan"
              className="btn btn-ghost btn-xs btn-square border border-base-300 bg-base-100"
            >
              <IconRefresh size={14} stroke={1.75} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
          </span>
        </div>
      </div>

      {notice && <div className="alert alert-success text-xs">{notice}</div>}
      {error && <div className="alert alert-error text-xs">{error}</div>}

      <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
        <table className="table table-sm">
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Pembeli</th>
              <th>Item</th>
              <th>Total (Unik)</th>
              <th>Status</th>
              <th>Konfirmasi</th>
              <th className="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="py-8 text-center">
                  <span className="loading loading-spinner loading-sm text-primary" />
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-base-content/60">
                  Belum ada pesanan untuk filter ini.
                </td>
              </tr>
            ) : (
              orders.map((ord) => (
                <tr key={ord.id}>
                  <td>
                    <div className="font-mono text-xs font-semibold">{ord.invoiceCode}</div>
                    <div className="text-[11px] text-base-content/55">{formatDate(ord.createdAt)}</div>
                  </td>
                  <td>
                    <div className="text-xs font-medium">{ord.userName}</div>
                    <div className="text-[11px] text-base-content/55">{ord.userEmail}</div>
                  </td>
                  <td className="text-xs">
                    {ord.items.map((it) => `${it.productName} (x${it.quantity})`).join(', ')}
                  </td>
                  <td className="text-xs">
                    <div className="font-bold text-primary">{formatRp(ord.totalAmount)}</div>
                    <div className="text-[11px] text-base-content/55">kode +{ord.uniqueCode}</div>
                  </td>
                  <td>
                    <span
                      className={`badge badge-xs badge-soft ${
                        ord.status === 'paid'
                          ? 'badge-success'
                          : ord.status === 'pending'
                            ? 'badge-warning'
                            : 'badge-ghost'
                      }`}
                    >
                      {ord.status}
                    </span>
                  </td>
                  <td className="font-mono text-[11px] text-base-content/65">
                    {ord.confirmedBy ?? '-'}
                  </td>
                  <td className="text-right">
                    {ord.status === 'pending' ? (
                      <div className="flex justify-end gap-1">
                        <span className="tooltip tooltip-left" data-tip="Konfirmasi Lunas">
                          <button
                            type="button"
                            onClick={() => handleConfirm(ord)}
                            aria-label={`Konfirmasi lunas ${ord.invoiceCode}`}
                            className="btn btn-success btn-xs btn-square"
                          >
                            <IconCheck size={15} stroke={1.75} aria-hidden="true" />
                          </button>
                        </span>
                        <span className="tooltip tooltip-left" data-tip="Batalkan Pesanan">
                          <button
                            type="button"
                            onClick={() => handleCancel(ord)}
                            aria-label={`Batalkan ${ord.invoiceCode}`}
                            className="btn btn-ghost btn-xs btn-square text-error"
                          >
                            <IconX size={15} stroke={1.75} aria-hidden="true" />
                          </button>
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-base-content/40">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
