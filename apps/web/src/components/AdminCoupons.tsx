import {
  IconDeviceFloppy,
  IconPlus,
  IconTicket,
  IconTrash,
} from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import BottomSheetModal from './BottomSheetModal';

interface AdminCoupon {
  id: string;
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minPurchase: number;
  maxDiscount: number | null;
  maxUses: number | null;
  usedCount: number;
  isActive: boolean;
}

export default function AdminCoupons() {
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [discountValue, setDiscountValue] = useState('10');
  const [minPurchase, setMinPurchase] = useState('0');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/coupons', { credentials: 'same-origin' });
      const data = (await res.json()) as { ok?: boolean; coupons?: AdminCoupon[] };
      if (data.ok && data.coupons) setCoupons(data.coupons);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    setError('');
    const res = await fetch('/api/admin/coupons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        code: code.trim().toUpperCase(),
        discountType,
        discountValue: Number.parseInt(discountValue, 10),
        minPurchase: Number.parseInt(minPurchase || '0', 10),
        maxDiscount: maxDiscount ? Number.parseInt(maxDiscount, 10) : null,
        maxUses: maxUses ? Number.parseInt(maxUses, 10) : null,
        isActive: true,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
    if (!res.ok || !data.ok) {
      setError(data.error?.message ?? 'Gagal membuat kupon.');
      return;
    }
    setFormOpen(false);
    setCode('');
    setNotice('Kupon baru ditambahkan.');
    await load();
  };

  const toggleActive = async (c: AdminCoupon) => {
    const nextActive = !c.isActive;
    setTogglingId(c.id);
    setError('');
    setCoupons((prev) =>
      prev.map((item) => (item.id === c.id ? { ...item, isActive: nextActive } : item)),
    );
    try {
      const res = await fetch(`/api/admin/coupons/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ isActive: nextActive }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        throw new Error(data.error?.message ?? 'Gagal mengubah status kupon.');
      }
    } catch (err) {
      setCoupons((prev) =>
        prev.map((item) => (item.id === c.id ? { ...item, isActive: c.isActive } : item)),
      );
      setError(err instanceof Error ? err.message : 'Gagal mengubah status kupon.');
    } finally {
      setTogglingId(null);
    }
  };

  const deleteCoupon = async (c: AdminCoupon) => {
    if (!window.confirm(`Hapus kupon ${c.code}?`)) return;
    await fetch(`/api/admin/coupons/${c.id}`, { method: 'DELETE', credentials: 'same-origin' });
    setNotice(`Kupon ${c.code} dihapus.`);
    await load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Kupon Diskon</h1>
          <p className="text-xs text-base-content/60">Kelola kode promo persen atau potongan nominal tetap.</p>
        </div>
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="btn btn-primary btn-sm gap-1.5"
        >
          <IconPlus size={16} stroke={1.75} aria-hidden="true" />
          <span>Tambah Kupon</span>
        </button>
      </div>

      {notice && <div className="alert alert-success text-xs">{notice}</div>}
      {error && <div className="alert alert-error text-xs">{error}</div>}

      <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
        <table className="table table-sm">
          <thead>
            <tr>
              <th>Kode</th>
              <th>Diskon</th>
              <th>Min. Belanja</th>
              <th>Pemakaian</th>
              <th>Status</th>
              <th className="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="py-8 text-center">
                  <span className="loading loading-spinner loading-sm text-primary" />
                </td>
              </tr>
            ) : coupons.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-xs text-base-content/60">
                  Belum ada kupon promo.
                </td>
              </tr>
            ) : (
              coupons.map((c) => (
                <tr key={c.id}>
                  <td className="font-mono font-bold text-primary">{c.code}</td>
                  <td className="text-xs">
                    {c.discountType === 'percent'
                      ? `${c.discountValue}%${c.maxDiscount ? ` (maks Rp ${c.maxDiscount.toLocaleString('id-ID')})` : ''}`
                      : `Rp ${c.discountValue.toLocaleString('id-ID')}`}
                  </td>
                  <td className="text-xs">Rp {c.minPurchase.toLocaleString('id-ID')}</td>
                  <td className="text-xs">
                    {c.usedCount} / {c.maxUses ?? '∞'}
                  </td>
                  <td>
                    <span
                      className="tooltip tooltip-top"
                      data-tip={c.isActive ? 'Aktif — klik untuk nonaktifkan' : 'Nonaktif — klik untuk aktifkan'}
                    >
                      <input
                        type="checkbox"
                        checked={c.isActive}
                        disabled={togglingId === c.id}
                        onChange={() => void toggleActive(c)}
                        aria-label={c.isActive ? `Nonaktifkan kupon ${c.code}` : `Aktifkan kupon ${c.code}`}
                        className="toggle toggle-success toggle-sm"
                      />
                    </span>
                  </td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1">
                      <span className="tooltip tooltip-left" data-tip="Hapus Kupon">
                        <button
                          type="button"
                          onClick={() => deleteCoupon(c)}
                          aria-label={`Hapus kupon ${c.code}`}
                          className="btn btn-ghost btn-xs btn-square text-error"
                        >
                          <IconTrash size={15} stroke={1.75} aria-hidden="true" />
                        </button>
                      </span>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <BottomSheetModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Tambah Kupon Baru"
        subtitle="Buat promo potongan persen atau nominal tetap"
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconTicket size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="md"
        closeLabel="Tutup form kupon"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFormOpen(false)} className="btn btn-ghost btn-sm">
              Batal
            </button>
            <button type="submit" form="admin-coupon-form" className="btn btn-primary btn-sm gap-1.5">
              <IconDeviceFloppy size={16} stroke={1.75} aria-hidden="true" />
              <span>Simpan Kupon</span>
            </button>
          </div>
        }
      >
        <form id="admin-coupon-form" onSubmit={handleCreate} className="space-y-3">
          <label className="form-control block">
            <span className="label-text text-xs font-semibold">Kode Kupon</span>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="HIJAU10"
              className="input input-sm mt-1 w-full font-mono uppercase"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Tipe Diskon</span>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed')}
                className="select select-sm mt-1 w-full"
              >
                <option value="percent">Persen (%)</option>
                <option value="fixed">Nominal (Rp)</option>
              </select>
            </label>
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Nilai</span>
              <input
                type="number"
                required
                min={1}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="input input-sm mt-1 w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Min. Belanja (Rp)</span>
              <input
                type="number"
                min={0}
                value={minPurchase}
                onChange={(e) => setMinPurchase(e.target.value)}
                className="input input-sm mt-1 w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Kuota Pakai (opsional)</span>
              <input
                type="number"
                min={1}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Tak terbatas"
                className="input input-sm mt-1 w-full"
              />
            </label>
          </div>

          {discountType === 'percent' && (
            <label className="form-control block">
              <span className="label-text text-xs font-semibold">Maks. Potongan Rp (opsional)</span>
              <input
                type="number"
                min={1}
                value={maxDiscount}
                onChange={(e) => setMaxDiscount(e.target.value)}
                placeholder="Contoh: 25000"
                className="input input-sm mt-1 w-full"
              />
            </label>
          )}
        </form>
      </BottomSheetModal>
    </div>
  );
}
