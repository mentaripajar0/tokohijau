import {
  IconAlertTriangle,
  IconArrowRight,
  IconCircleCheck,
  IconClock,
  IconPackage,
  IconPlus,
  IconWallet,
} from '@tabler/icons-react';
import { useEffect, useState } from 'react';

interface DashboardData {
  stats: {
    totalRevenue: number;
    paidOrders: number;
    pendingOrders: number;
    activeProducts: number;
    totalProducts: number;
  };
  lowStockProducts: Array<{ id: string; name: string; availableStock: number }>;
  recentOrders: Array<{
    id: string;
    invoiceCode: string;
    userEmail: string;
    totalAmount: number;
    status: string;
    createdAt: number;
  }>;
  recentAudits: Array<{
    id: string;
    actorEmail: string;
    action: string;
    targetType: string;
    createdAt: number;
  }>;
  readiness: {
    qrisConfigured: boolean;
    payhookSecretConfigured: boolean;
    adminEmails: string[];
  };
}

function formatRp(n: number) {
  return `Rp ${n.toLocaleString('id-ID')}`;
}

export default function AdminDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/dashboard', { credentials: 'same-origin' })
      .then((r) => r.json() as Promise<{ ok?: boolean } & DashboardData & { error?: { message?: string } }>)
      .then((res) => {
        if (!res.ok) throw new Error(res.error?.message ?? 'Gagal memuat ringkasan.');
        setData(res);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Gagal memuat ringkasan.'));
  }, []);

  if (error) return <div className="alert alert-error text-sm">{error}</div>;
  if (!data) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton h-28 rounded-box" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Ringkasan Toko</h1>
          <p className="text-xs text-base-content/60">Pantau performa penjualan, stok, dan keamanan real-time.</p>
        </div>
        <a
          href="/admin/produk"
          aria-label="Kelola Produk"
          title="Kelola Produk"
          className="btn btn-primary btn-sm gap-1.5"
        >
          <IconPlus size={16} stroke={1.75} aria-hidden="true" />
          <span className="hidden sm:inline">Kelola Produk</span>
          <span className="sm:hidden">Produk</span>
        </a>
      </div>

      {/* Readiness Checklist */}
      {(!data.readiness.qrisConfigured || !data.readiness.payhookSecretConfigured) && (
        <div className="alert alert-warning items-start text-xs">
          <IconAlertTriangle size={18} stroke={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <div className="font-bold">Lengkapi Konfigurasi Pembayaran Produksi:</div>
            <ul className="mt-1 list-disc pl-4">
              {!data.readiness.qrisConfigured && (
                <li>
                  Tempel payload QRIS Statis DANA Bisnis di{' '}
                  <a href="/admin/pengaturan" className="link font-semibold">
                    Pengaturan → Payhook &amp; QRIS
                  </a>
                </li>
              )}
              {!data.readiness.payhookSecretConfigured && (
                <li>Atur Payhook Webhook Secret untuk verifikasi HMAC-SHA256 otomatis.</li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* Stats Grid */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div style={{ '--stagger-i': 0 } as React.CSSProperties} className="th-fade-up rounded-box border border-base-300 bg-base-100 p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-medium text-base-content/60">
            <span>Total Omzet</span>
            <IconWallet size={16} stroke={1.75} className="text-primary/80" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold tracking-tight text-primary tabular-nums sm:text-2xl">
            {formatRp(data.stats.totalRevenue)}
          </div>
        </div>
        <div style={{ '--stagger-i': 1 } as React.CSSProperties} className="th-fade-up rounded-box border border-base-300 bg-base-100 p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-medium text-base-content/60">
            <span>Pesanan Lunas</span>
            <IconCircleCheck size={16} stroke={1.75} className="text-success/80" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl">
            {data.stats.paidOrders}
          </div>
        </div>
        <div style={{ '--stagger-i': 2 } as React.CSSProperties} className="th-fade-up rounded-box border border-base-300 bg-base-100 p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-medium text-base-content/60">
            <span>Menunggu Bayar</span>
            <IconClock size={16} stroke={1.75} className="text-warning/80" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold tracking-tight text-warning tabular-nums sm:text-2xl">
            {data.stats.pendingOrders}
          </div>
        </div>
        <div style={{ '--stagger-i': 3 } as React.CSSProperties} className="th-fade-up rounded-box border border-base-300 bg-base-100 p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-medium text-base-content/60">
            <span>Produk Aktif</span>
            <IconPackage size={16} stroke={1.75} className="text-base-content/55" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl">
            {data.stats.activeProducts}{' '}
            <span className="text-sm font-medium text-base-content/50">/ {data.stats.totalProducts}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Recent Orders */}
        <div className="rounded-box border border-base-300 bg-base-100 p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold">Pesanan Terbaru</h2>
            <a href="/admin/pesanan" className="link link-primary inline-flex items-center gap-1 text-xs">
              <span>Lihat semua</span>
              <IconArrowRight size={14} stroke={1.75} aria-hidden="true" />
            </a>
          </div>
          {data.recentOrders.length === 0 ? (
            <p className="py-6 text-center text-xs text-base-content/60">Belum ada pesanan masuk.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Pembeli</th>
                    <th>Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="font-mono text-xs">{o.invoiceCode}</td>
                      <td className="text-xs">{o.userEmail}</td>
                      <td className="text-xs font-semibold">{formatRp(o.totalAmount)}</td>
                      <td>
                        <span
                          className={`badge badge-xs badge-soft ${
                            o.status === 'paid'
                              ? 'badge-success'
                              : o.status === 'pending'
                                ? 'badge-warning'
                                : 'badge-ghost'
                          }`}
                        >
                          {o.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Low Stock + Security Audit */}
        <div className="space-y-6">
          <div className="rounded-box border border-base-300 bg-base-100 p-5">
            <h2 className="mb-3 text-base font-bold">Stok Perlu Diisi</h2>
            {data.lowStockProducts.length === 0 ? (
              <p className="text-xs text-base-content/60">Semua stok produk aman.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {data.lowStockProducts.map((p) => (
                  <li key={p.id} className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="badge badge-error badge-xs">Sisa {p.availableStock}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-box border border-base-300 bg-base-100 p-5">
            <h2 className="mb-3 text-base font-bold">Log Audit Admin</h2>
            {data.recentAudits.length === 0 ? (
              <p className="text-xs text-base-content/60">Belum ada aktivitas tercatat.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {data.recentAudits.slice(0, 6).map((a) => (
                  <li key={a.id} className="border-b border-base-200 pb-2 last:border-0">
                    <div className="font-mono font-semibold text-primary">{a.action}</div>
                    <div className="text-[11px] text-base-content/60">{a.actorEmail}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
