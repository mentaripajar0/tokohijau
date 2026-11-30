import type { StorePublicConfig } from '../types';

export interface InvoiceOrderData {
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
  items: Array<{
    productId: string;
    productName: string;
    unitPrice: number;
    quantity: number;
  }>;
}

interface Props {
  order: InvoiceOrderData;
  buyerName: string;
  buyerEmail: string;
  config: StorePublicConfig;
  variant?: 'modal' | 'print';
}

function formatRp(n: number): string {
  return `Rp ${n.toLocaleString('id-ID')}`;
}

function formatDateTime(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const STATUS_META: Record<
  InvoiceOrderData['status'],
  { label: string; modalBadge: string; printBadge: string }
> = {
  paid: {
    label: 'LUNAS',
    modalBadge: 'badge-success badge-soft',
    printBadge: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  },
  pending: {
    label: 'MENUNGGU PEMBAYARAN',
    modalBadge: 'badge-warning badge-soft',
    printBadge: 'border-amber-300 bg-amber-50 text-amber-800',
  },
  expired: {
    label: 'KEDALUWARSA',
    modalBadge: 'badge-ghost',
    printBadge: 'border-slate-300 bg-slate-100 text-slate-600',
  },
  cancelled: {
    label: 'DIBATALKAN',
    modalBadge: 'badge-error badge-soft',
    printBadge: 'border-rose-300 bg-rose-50 text-rose-700',
  },
};

export default function InvoiceDocument({
  order,
  buyerName,
  buyerEmail,
  config,
  variant = 'modal',
}: Props) {
  const isPrint = variant === 'print';
  const statusInfo = STATUS_META[order.status];
  const displayName = order.userName || buyerName;
  const displayEmail = order.userEmail || buyerEmail;

  const surfaceCls = isPrint
    ? 'bg-white text-slate-900 p-2'
    : 'rounded-2xl border border-base-300 bg-base-100 p-4 sm:p-6 text-base-content';
  const mutedCls = isPrint ? 'text-slate-500' : 'text-base-content/60';
  const borderCls = isPrint ? 'border-slate-200' : 'border-base-300';
  const softBoxCls = isPrint
    ? 'border border-slate-200 bg-slate-50'
    : 'border border-base-300/80 bg-base-200/45';

  return (
    <div className={surfaceCls}>
      {/* Top Header: Store Identity + Invoice Title & Status */}
      <div className={`flex flex-wrap items-start justify-between gap-4 border-b pb-4 ${borderCls}`}>
        <div className="flex items-start gap-3">
          <span
            className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold ${
              isPrint
                ? 'bg-emerald-600 text-white'
                : 'bg-primary text-primary-content'
            }`}
          >
            TH
          </span>
          <div>
            <div className="text-base font-bold tracking-tight">{config.storeName}</div>
            {config.supportEmail && (
              <div className={`text-xs ${mutedCls}`}>{config.supportEmail}</div>
            )}
            {config.supportWhatsapp && (
              <div className={`text-xs ${mutedCls}`}>WA: {config.supportWhatsapp}</div>
            )}
          </div>
        </div>

        <div className="text-left sm:text-right">
          <div className={`text-[11px] font-bold tracking-widest uppercase ${mutedCls}`}>
            Invoice Pembelian
          </div>
          <div className="mt-0.5 font-mono text-sm font-bold tracking-tight sm:text-base">
            {order.invoiceCode}
          </div>
          <div className="mt-1.5">
            {isPrint ? (
              <span
                className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold tracking-wide ${statusInfo.printBadge}`}
              >
                {statusInfo.label}
              </span>
            ) : (
              <span className={`badge badge-sm font-bold tracking-wide ${statusInfo.modalBadge}`}>
                {statusInfo.label}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Buyer & Transaction Metadata */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={`rounded-xl p-3.5 ${softBoxCls}`}>
          <div className={`text-[11px] font-semibold tracking-wide uppercase ${mutedCls}`}>
            Ditagihkan Kepada
          </div>
          <div className="mt-1 text-sm font-semibold">{displayName}</div>
          <div className={`text-xs break-all ${mutedCls}`}>{displayEmail}</div>
        </div>

        <div className={`rounded-xl p-3.5 ${softBoxCls}`}>
          <div className={`text-[11px] font-semibold tracking-wide uppercase ${mutedCls}`}>
            Rincian Transaksi
          </div>
          <dl className="mt-1.5 space-y-1 text-xs">
            <div className="flex justify-between gap-2">
              <dt className={mutedCls}>Tanggal Pesanan</dt>
              <dd className="text-right font-medium tabular-nums">
                {formatDateTime(order.createdAt)}
              </dd>
            </div>
            {order.status === 'paid' && order.paidAt ? (
              <div className="flex justify-between gap-2">
                <dt className={mutedCls}>Waktu Lunas</dt>
                <dd className="text-right font-medium tabular-nums">
                  {formatDateTime(order.paidAt)}
                </dd>
              </div>
            ) : order.status === 'pending' ? (
              <div className="flex justify-between gap-2">
                <dt className={mutedCls}>Batas Bayar</dt>
                <dd className="text-right font-medium tabular-nums">
                  {formatDateTime(order.expiresAt)}
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-2">
              <dt className={mutedCls}>Metode Bayar</dt>
              <dd className="text-right font-medium">QRIS</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Itemized Table */}
      <div className={`mt-4 overflow-x-auto rounded-xl border ${borderCls}`}>
        <table className="w-full border-collapse text-left text-xs sm:text-sm">
          <thead>
            <tr
              className={`border-b text-[11px] font-semibold uppercase ${borderCls} ${
                isPrint ? 'bg-slate-50 text-slate-600' : 'bg-base-200/70 text-base-content/65'
              }`}
            >
              <th className="px-3.5 py-2.5">Produk</th>
              <th className="px-2.5 py-2.5 text-center">Qty</th>
              <th className="px-2.5 py-2.5 text-right">Harga</th>
              <th className="px-3.5 py-2.5 text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item, idx) => (
              <tr
                key={`${item.productId}-${idx}`}
                className={idx < order.items.length - 1 ? `border-b ${borderCls}` : ''}
              >
                <td className="px-3.5 py-2.5 font-medium">{item.productName}</td>
                <td className="px-2.5 py-2.5 text-center tabular-nums">{item.quantity}</td>
                <td className={`px-2.5 py-2.5 text-right tabular-nums ${mutedCls}`}>
                  {formatRp(item.unitPrice)}
                </td>
                <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums">
                  {formatRp(item.unitPrice * item.quantity)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totals Breakdown */}
      <div className="mt-4 flex justify-end">
        <div className="w-full space-y-1.5 text-xs sm:max-w-xs sm:text-sm">
          <div className="flex justify-between gap-3">
            <span className={mutedCls}>Subtotal</span>
            <span className="font-medium tabular-nums">{formatRp(order.subtotal)}</span>
          </div>

          {order.discountAmount > 0 && (
            <div
              className={`flex justify-between gap-3 ${
                isPrint ? 'text-emerald-700' : 'text-success'
              }`}
            >
              <span>
                Diskon{order.couponCode ? ` (${order.couponCode})` : ''}
              </span>
              <span className="font-medium tabular-nums">-{formatRp(order.discountAmount)}</span>
            </div>
          )}

          <div className="flex justify-between gap-3">
            <span className={mutedCls}>Kode Unik QRIS</span>
            <span className="font-medium tabular-nums">+{formatRp(order.uniqueCode)}</span>
          </div>

          <div className={`border-t pt-2 ${borderCls}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-bold">Total Pembayaran</span>
              <span
                className={`text-base font-extrabold tabular-nums sm:text-lg ${
                  isPrint ? 'text-emerald-700' : 'text-primary'
                }`}
              >
                {formatRp(order.totalAmount)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Security / Privacy Footer Note */}
      <div className={`mt-5 border-t pt-3.5 text-[11px] leading-relaxed ${borderCls} ${mutedCls}`}>
        <p>
          Invoice ini merupakan bukti transaksi resmi {config.storeName}. Demi keamanan, kode atau
          tautan produk digital tidak dicantumkan pada dokumen invoice dan dapat disalin langsung
          melalui halaman Riwayat Pesanan.
        </p>
      </div>
    </div>
  );
}
