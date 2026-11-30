import {
  IconCloudUpload,
  IconDeviceFloppy,
  IconLock,
  IconPackage,
  IconPencil,
  IconPlus,
  IconStackPush,
  IconTrash,
} from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import BottomSheetModal from './BottomSheetModal';

interface AdminProduct {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  price: number;
  imageUrl: string | null;
  deliveryType: 'unique_stock' | 'reusable_link';
  hasReusableContent: boolean;
  isActive: boolean;
  stocks: { available: number; reserved: number; sold: number };
}

function formatRp(n: number) {
  return `Rp ${n.toLocaleString('id-ID')}`;
}

export default function AdminProducts() {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Digital');
  const [price, setPrice] = useState('49000');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [deliveryType, setDeliveryType] = useState<'unique_stock' | 'reusable_link'>('unique_stock');
  const [reusableContent, setReusableContent] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Stock modal state
  const [stockTarget, setStockTarget] = useState<AdminProduct | null>(null);
  const [stockLines, setStockLines] = useState('');
  const [savingStock, setSavingStock] = useState(false);

  // Optional Cloudinary settings
  const [cloudinary, setCloudinary] = useState<{ cloudName: string; uploadPreset: string }>({
    cloudName: '',
    uploadPreset: '',
  });
  const [uploadingImg, setUploadingImg] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const [prodRes, setRes] = await Promise.all([
        fetch('/api/admin/products', { credentials: 'same-origin' }),
        fetch('/api/admin/settings', { credentials: 'same-origin' }),
      ]);
      const prodData = (await prodRes.json()) as { ok?: boolean; products?: AdminProduct[] };
      if (prodData.ok && prodData.products) setProducts(prodData.products);
      const setData = (await setRes.json()) as {
        ok?: boolean;
        settings?: { cloudinaryCloudName?: string; cloudinaryUploadPreset?: string };
      };
      if (setData.ok && setData.settings) {
        setCloudinary({
          cloudName: setData.settings.cloudinaryCloudName ?? '',
          uploadPreset: setData.settings.cloudinaryUploadPreset ?? '',
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setCategory('Digital');
    setPrice('49000');
    setDescription('');
    setImageUrl('');
    setDeliveryType('unique_stock');
    setReusableContent('');
    setIsActive(true);
    setError('');
    setFormOpen(true);
  };

  const openEdit = (p: AdminProduct) => {
    setEditingId(p.id);
    setName(p.name);
    setCategory(p.category);
    setPrice(String(p.price));
    setDescription(p.description);
    setImageUrl(p.imageUrl ?? '');
    setDeliveryType(p.deliveryType);
    setReusableContent('');
    setIsActive(p.isActive);
    setError('');
    setFormOpen(true);
  };

  const handleUploadCloudinary = async (file: File) => {
    if (!cloudinary.cloudName || !cloudinary.uploadPreset) return;
    setUploadingImg(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('upload_preset', cloudinary.uploadPreset);
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/image/upload`,
        { method: 'POST', body: fd },
      );
      const data = (await res.json()) as { secure_url?: string; error?: { message?: string } };
      if (!data.secure_url) throw new Error(data.error?.message ?? 'Upload Cloudinary gagal.');
      setImageUrl(data.secure_url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload gambar gagal.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveProduct = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: name.trim(),
        category: category.trim() || 'Digital',
        price: Number.parseInt(price, 10),
        description: description.trim(),
        imageUrl: imageUrl.trim() || null,
        deliveryType,
        reusableContent: reusableContent.trim() || undefined,
        isActive,
      };
      const url = editingId ? `/api/admin/products/${editingId}` : '/api/admin/products';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) throw new Error(data.error?.message ?? 'Gagal menyimpan produk.');
      setFormOpen(false);
      setNotice(editingId ? 'Produk diperbarui.' : 'Produk baru ditambahkan.');
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan produk.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddStock = async () => {
    if (!stockTarget) return;
    const items = stockLines
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (items.length === 0) return;

    setSavingStock(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/products/${stockTarget.id}/stocks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ items }),
      });
      const data = (await res.json()) as { ok?: boolean; added?: number; error?: { message?: string } };
      if (!res.ok || !data.ok) throw new Error(data.error?.message ?? 'Gagal menyimpan stok.');
      setStockTarget(null);
      setStockLines('');
      setNotice(`${data.added} item stok terenkripsi AES-256-GCM ditambahkan.`);
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah stok.');
    } finally {
      setSavingStock(false);
    }
  };

  const handleDelete = async (p: AdminProduct) => {
    if (!window.confirm(`Hapus produk "${p.name}" beserta seluruh stoknya?`)) return;
    const res = await fetch(`/api/admin/products/${p.id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
    if (!res.ok || !data.ok) {
      setError(data.error?.message ?? 'Gagal menghapus produk.');
      return;
    }
    setNotice('Produk dihapus.');
    await loadProducts();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Produk &amp; Stok</h1>
          <p className="text-xs text-base-content/60">
            Semua kode lisensi, akun, dan link digital dienkripsi AES-256-GCM di database D1.
          </p>
        </div>
        <button type="button" onClick={openCreate} className="btn btn-primary btn-sm gap-1.5">
          <IconPlus size={16} stroke={1.75} aria-hidden="true" />
          <span>Tambah Produk</span>
        </button>
      </div>

      {notice && <div className="alert alert-success text-xs">{notice}</div>}
      {error && <div className="alert alert-error text-xs">{error}</div>}

      <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
        <table className="table table-sm">
          <thead>
            <tr>
              <th>Produk</th>
              <th>Harga</th>
              <th>Tipe Kirim</th>
              <th>Stok</th>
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
            ) : products.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-xs text-base-content/60">
                  Belum ada produk. Klik &quot;Tambah Produk&quot; untuk mulai berjualan.
                </td>
              </tr>
            ) : (
              products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-[11px] text-base-content/55">{p.category}</div>
                  </td>
                  <td className="font-semibold">{formatRp(p.price)}</td>
                  <td className="text-xs">
                    {p.deliveryType === 'reusable_link' ? 'Link / File Instan' : 'Kode / Akun Unik'}
                  </td>
                  <td className="text-xs">
                    {p.deliveryType === 'reusable_link' ? (
                      <span className={`badge badge-xs ${p.hasReusableContent ? 'badge-success badge-soft' : 'badge-warning'}`}>
                        {p.hasReusableContent ? 'Siap Kirim' : 'Konten Kosong'}
                      </span>
                    ) : (
                      <span>
                        <strong>{p.stocks.available}</strong> tersedia · {p.stocks.reserved} reserved ·{' '}
                        {p.stocks.sold} terjual
                      </span>
                    )}
                  </td>
                  <td>
                    <span className={`badge badge-xs ${p.isActive ? 'badge-success badge-soft' : 'badge-ghost'}`}>
                      {p.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1">
                      {p.deliveryType === 'unique_stock' && (
                        <span className="tooltip tooltip-left" data-tip="Tambah Stok">
                          <button
                            type="button"
                            onClick={() => {
                              setStockTarget(p);
                              setStockLines('');
                            }}
                            aria-label={`Tambah stok ${p.name}`}
                            className="btn btn-primary btn-outline btn-xs btn-square"
                          >
                            <IconStackPush size={15} stroke={1.75} aria-hidden="true" />
                          </button>
                        </span>
                      )}
                      <span className="tooltip tooltip-left" data-tip="Edit Produk">
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          aria-label={`Edit ${p.name}`}
                          className="btn btn-ghost btn-xs btn-square"
                        >
                          <IconPencil size={15} stroke={1.75} aria-hidden="true" />
                        </button>
                      </span>
                      <span className="tooltip tooltip-left" data-tip="Hapus Produk">
                        <button
                          type="button"
                          onClick={() => handleDelete(p)}
                          aria-label={`Hapus ${p.name}`}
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

      {/* Create / Edit Modal */}
      <BottomSheetModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Edit Produk' : 'Tambah Produk Baru'}
        subtitle="Kelola detail, harga, dan metode pengiriman digital"
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconPackage size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="lg"
        closeLabel="Tutup form produk"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFormOpen(false)} className="btn btn-ghost btn-sm">
              Batal
            </button>
            <button
              type="submit"
              form="admin-product-form"
              disabled={saving}
              className="btn btn-primary btn-sm gap-1.5"
            >
              <IconDeviceFloppy size={16} stroke={1.75} aria-hidden="true" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Produk'}</span>
            </button>
          </div>
        }
      >
        <form id="admin-product-form" onSubmit={handleSaveProduct} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Nama Produk</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Voucher Canva Pro 1 Bulan"
                className="input input-sm mt-1 w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Kategori</span>
              <input
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Ebook / Voucher / Template"
                className="input input-sm mt-1 w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Harga (Rp)</span>
              <input
                type="number"
                required
                min={1000}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="input input-sm mt-1 w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Tipe Pengiriman Digital</span>
              <select
                value={deliveryType}
                onChange={(e) =>
                  setDeliveryType(e.target.value as 'unique_stock' | 'reusable_link')
                }
                className="select select-sm mt-1 w-full"
              >
                <option value="unique_stock">Kode / Akun Unik (1 item per beli)</option>
                <option value="reusable_link">Link Download / File Instan (unlimited)</option>
              </select>
            </label>
          </div>

          <label className="form-control block">
            <span className="label-text text-xs font-semibold">Deskripsi Singkat</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="textarea textarea-sm mt-1 w-full"
              placeholder="Jelaskan manfaat dan cara penggunaan produk..."
            />
          </label>

          <div className="space-y-1.5">
            <label className="form-control block">
              <span className="label-text text-xs font-semibold">URL Gambar Produk (HTTPS, opsional)</span>
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://res.cloudinary.com/..."
                className="input input-sm mt-1 w-full"
              />
            </label>
            {cloudinary.cloudName && cloudinary.uploadPreset && (
              <label className="btn btn-outline btn-xs gap-1.5">
                <IconCloudUpload size={15} stroke={1.75} aria-hidden="true" />
                <span>{uploadingImg ? 'Mengunggah...' : 'Upload via Cloudinary'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadCloudinary(f);
                  }}
                />
              </label>
            )}
          </div>

          {deliveryType === 'reusable_link' && (
            <label className="form-control block">
              <span className="label-text text-xs font-semibold">
                Link / Konten Digital Terenkripsi {editingId ? '(kosongkan jika tidak diubah)' : ''}
              </span>
              <textarea
                rows={2}
                required={!editingId}
                value={reusableContent}
                onChange={(e) => setReusableContent(e.target.value)}
                placeholder="https://drive.google.com/... atau instruksi akses file"
                className="textarea textarea-sm mt-1 w-full font-mono text-xs"
              />
            </label>
          )}

          <label className="flex cursor-pointer items-center gap-2 pt-1">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="checkbox checkbox-primary checkbox-sm"
            />
            <span className="text-xs font-medium">Tampilkan di Katalog Storefront</span>
          </label>
        </form>
      </BottomSheetModal>

      {/* Bulk Stock Modal */}
      <BottomSheetModal
        open={stockTarget !== null}
        onClose={() => setStockTarget(null)}
        title={stockTarget ? `Tambah Stok: ${stockTarget.name}` : 'Tambah Stok'}
        subtitle="1 kode lisensi / akun per baris (dienkripsi AES-256-GCM)"
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconStackPush size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="lg"
        closeLabel="Tutup tambah stok"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setStockTarget(null)} className="btn btn-ghost btn-sm">
              Batal
            </button>
            <button
              type="button"
              disabled={savingStock}
              onClick={handleAddStock}
              className="btn btn-primary btn-sm gap-1.5"
            >
              <IconLock size={15} stroke={1.75} aria-hidden="true" />
              <span>{savingStock ? 'Mengenkripsi...' : 'Simpan Stok Terenkripsi'}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <textarea
            rows={6}
            value={stockLines}
            onChange={(e) => setStockLines(e.target.value)}
            placeholder={'KODE-001-ABCD\nKODE-002-EFGH\nemail@domain.com | password123'}
            className="textarea w-full font-mono text-xs"
          />
        </div>
      </BottomSheetModal>
    </div>
  );
}
