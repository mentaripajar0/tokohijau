import {
  IconCheck,
  IconCloudUpload,
  IconCopy,
  IconDeviceFloppy,
  IconListDetails,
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

interface AdminStockItem {
  id: string;
  content: string;
  decryptionError?: boolean;
  status: 'available' | 'reserved' | 'sold';
  reservedOrderId: string | null;
  reservedUntil: number | null;
  soldAt: number | null;
  createdAt: number;
}

type StockFilter = 'all' | 'available' | 'reserved' | 'sold';

function formatRp(n: number) {
  return `Rp ${n.toLocaleString('id-ID')}`;
}

function formatDate(ts: number) {
  return new Date(ts * 1000).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function maskStockContent(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= 4) return '••••';
  if (clean.length <= 10) {
    return `${clean.slice(0, 2)}${'•'.repeat(Math.max(3, clean.length - 4))}${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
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

  // Bulk Add Stock modal state
  const [stockTarget, setStockTarget] = useState<AdminProduct | null>(null);
  const [stockLines, setStockLines] = useState('');
  const [savingStock, setSavingStock] = useState(false);

  // Manage Stock (Accordion) modal state
  const [manageTarget, setManageTarget] = useState<AdminProduct | null>(null);
  const [manageStocks, setManageStocks] = useState<AdminStockItem[]>([]);
  const [loadingManageStocks, setLoadingManageStocks] = useState(false);
  const [manageFilter, setManageFilter] = useState<StockFilter>('all');
  const [expandedStockId, setExpandedStockId] = useState<string | null>(null);
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [editingStockContent, setEditingStockContent] = useState('');
  const [savingStockItemId, setSavingStockItemId] = useState<string | null>(null);
  const [deletingStockItemId, setDeletingStockItemId] = useState<string | null>(null);
  const [copiedStockId, setCopiedStockId] = useState<string | null>(null);
  const [manageNotice, setManageNotice] = useState('');
  const [manageError, setManageError] = useState('');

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

  const loadManageStocks = useCallback(async (productId: string) => {
    setLoadingManageStocks(true);
    setManageError('');
    try {
      const res = await fetch(`/api/admin/products/${productId}/stocks`, {
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        stocks?: AdminStockItem[];
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.stocks) {
        throw new Error(data.error?.message ?? 'Gagal memuat daftar stok.');
      }
      setManageStocks(data.stocks);
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Gagal memuat daftar stok.');
    } finally {
      setLoadingManageStocks(false);
    }
  }, []);

  const openManageStocks = (p: AdminProduct) => {
    setManageTarget(p);
    setManageStocks([]);
    setManageFilter('all');
    setExpandedStockId(null);
    setEditingStockId(null);
    setEditingStockContent('');
    setManageNotice('');
    setManageError('');
    void loadManageStocks(p.id);
  };

  const toggleExpandStock = (stockId: string) => {
    setExpandedStockId((prev) => {
      if (prev === stockId) {
        if (editingStockId === stockId) setEditingStockId(null);
        return null;
      }
      return stockId;
    });
  };

  const startEditStockItem = (item: AdminStockItem) => {
    if (editingStockId === item.id) {
      setEditingStockId(null);
      return;
    }
    setManageNotice('');
    setManageError('');
    setExpandedStockId(item.id);
    setEditingStockId(item.id);
    setEditingStockContent(item.decryptionError ? '' : item.content);
  };

  const handleSaveStockItem = async (item: AdminStockItem, displayIndex: number) => {
    if (!manageTarget) return;
    const trimmed = editingStockContent.trim();
    if (!trimmed) {
      setManageError('Isi kode / kupon stok tidak boleh kosong.');
      return;
    }

    setSavingStockItemId(item.id);
    setManageError('');
    setManageNotice('');
    try {
      const res = await fetch(`/api/admin/products/${manageTarget.id}/stocks/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ content: trimmed }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        stock?: AdminStockItem;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.stock) {
        throw new Error(data.error?.message ?? 'Gagal memperbarui kode stok.');
      }
      setManageStocks((prev) => prev.map((s) => (s.id === item.id ? data.stock! : s)));
      setEditingStockId(null);
      setManageNotice(`Item #${displayIndex} diperbarui dan dienkripsi ulang.`);
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Gagal memperbarui kode stok.');
    } finally {
      setSavingStockItemId(null);
    }
  };

  const handleDeleteStockItem = async (item: AdminStockItem, displayIndex: number) => {
    if (!manageTarget) return;
    if (!window.confirm(`Hapus item stok #${displayIndex} dari "${manageTarget.name}"?`)) return;

    setDeletingStockItemId(item.id);
    setManageError('');
    setManageNotice('');
    try {
      const res = await fetch(`/api/admin/products/${manageTarget.id}/stocks/${item.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        throw new Error(data.error?.message ?? 'Gagal menghapus item stok.');
      }
      setManageStocks((prev) => prev.filter((s) => s.id !== item.id));
      if (expandedStockId === item.id) setExpandedStockId(null);
      if (editingStockId === item.id) setEditingStockId(null);
      setManageNotice(`Item #${displayIndex} dihapus.`);
      await loadProducts();
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Gagal menghapus item stok.');
    } finally {
      setDeletingStockItemId(null);
    }
  };

  const copyStockContent = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedStockId(id);
      window.setTimeout(() => setCopiedStockId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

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

    const targetId = stockTarget.id;
    setSavingStock(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/products/${targetId}/stocks`, {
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
      if (manageTarget && manageTarget.id === targetId) {
        setManageNotice(`${data.added} item baru ditambahkan.`);
        await loadManageStocks(targetId);
      }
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

  const stockCounts = manageStocks.reduce(
    (acc, item) => {
      acc.all += 1;
      acc[item.status] += 1;
      return acc;
    },
    { all: 0, available: 0, reserved: 0, sold: 0 },
  );

  const filteredManageStocks = manageStocks
    .map((item, idx) => ({ item, displayIndex: idx + 1 }))
    .filter(({ item }) => manageFilter === 'all' || item.status === manageFilter);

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
                      <button
                        type="button"
                        onClick={() => openManageStocks(p)}
                        className="text-left hover:text-primary hover:underline"
                      >
                        <strong>{p.stocks.available}</strong> tersedia · {p.stocks.reserved} reserved ·{' '}
                        {p.stocks.sold} terjual
                      </button>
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
                        <>
                          <span className="tooltip tooltip-left" data-tip="Kelola Stok">
                            <button
                              type="button"
                              onClick={() => openManageStocks(p)}
                              aria-label={`Kelola stok ${p.name}`}
                              className="btn btn-ghost btn-xs btn-square text-primary"
                            >
                              <IconListDetails size={15} stroke={1.75} aria-hidden="true" />
                            </button>
                          </span>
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
                        </>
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

      {/* Manage Stock Modal (DaisyUI Accordion per Item + Edit beside it) */}
      <BottomSheetModal
        open={manageTarget !== null}
        onClose={() => {
          setManageTarget(null);
          setEditingStockId(null);
        }}
        title={manageTarget ? `Kelola Stok: ${manageTarget.name}` : 'Kelola Stok'}
        subtitle="Daftar kode / kupon digital terenkripsi AES-256-GCM"
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconListDetails size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="xl"
        closeLabel="Tutup kelola stok"
        footer={
          manageTarget ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-base-content/65">
                Tersedia: <strong className="text-base-content">{stockCounts.available}</strong> · Terjual:{' '}
                <strong className="text-base-content">{stockCounts.sold}</strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setManageTarget(null);
                    setEditingStockId(null);
                  }}
                  className="btn btn-ghost btn-sm"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStockTarget(manageTarget);
                    setStockLines('');
                  }}
                  className="btn btn-primary btn-sm gap-1.5"
                >
                  <IconStackPush size={15} stroke={1.75} aria-hidden="true" />
                  <span>Tambah Stok</span>
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        <div className="space-y-3">
          {/* Status Filter Pills */}
          <div className="th-scroll-pills flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                { key: 'all', label: `Semua (${stockCounts.all})` },
                { key: 'available', label: `Tersedia (${stockCounts.available})` },
                { key: 'reserved', label: `Reserved (${stockCounts.reserved})` },
                { key: 'sold', label: `Terjual (${stockCounts.sold})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setManageFilter(tab.key)}
                className={`btn btn-xs shrink-0 rounded-full ${
                  manageFilter === tab.key ? 'btn-primary' : 'btn-ghost border border-base-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {manageNotice && <div className="alert alert-success py-2 text-xs">{manageNotice}</div>}
          {manageError && <div className="alert alert-error py-2 text-xs">{manageError}</div>}

          {loadingManageStocks ? (
            <div className="py-10 text-center">
              <span className="loading loading-spinner loading-md text-primary" />
            </div>
          ) : filteredManageStocks.length === 0 ? (
            <div className="rounded-box border border-dashed border-base-300 bg-base-200/40 px-4 py-8 text-center text-xs text-base-content/60">
              {manageStocks.length === 0
                ? 'Belum ada kode / kupon stok terdaftar untuk produk ini. Klik "Tambah Stok" di bawah.'
                : 'Tidak ada item stok pada filter status ini.'}
            </div>
          ) : (
            <div className="space-y-2">
              {filteredManageStocks.map(({ item, displayIndex }) => {
                const isExpanded = expandedStockId === item.id;
                const isEditing = editingStockId === item.id;
                const isSavingItem = savingStockItemId === item.id;
                const isDeletingItem = deletingStockItemId === item.id;

                return (
                  <div key={item.id} className="flex items-start gap-2">
                    <div
                      className={`collapse collapse-arrow min-w-0 flex-1 rounded-box border bg-base-100 transition-colors ${
                        isExpanded ? 'collapse-open border-primary/40' : 'border-base-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleExpandStock(item.id)}
                        aria-expanded={isExpanded}
                        className="collapse-title flex min-h-0 w-full items-center gap-2 py-2.5 pl-3.5 pr-11 text-left"
                      >
                        <span className="shrink-0 font-mono text-[11px] font-bold text-base-content/55">
                          #{displayIndex}
                        </span>
                        <span
                          className={`badge badge-xs shrink-0 ${
                            item.status === 'available'
                              ? 'badge-success badge-soft'
                              : item.status === 'reserved'
                                ? 'badge-warning badge-soft'
                                : 'badge-ghost'
                          }`}
                        >
                          {item.status === 'available'
                            ? 'Tersedia'
                            : item.status === 'reserved'
                              ? 'Reserved'
                              : 'Terjual'}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-base-content/85">
                          {item.decryptionError ? '[Gagal dekripsi]' : maskStockContent(item.content)}
                        </span>
                      </button>

                      <div className="collapse-content px-3.5 text-xs">
                        {isEditing ? (
                          <div className="space-y-2.5 pt-1">
                            {item.status !== 'available' && (
                              <div className="alert alert-warning py-2 text-[11px]">
                                <span>
                                  Item berstatus{' '}
                                  <strong>{item.status === 'sold' ? 'Terjual' : 'Reserved'}</strong> —
                                  perubahan akan langsung memperbarui data stok terenkripsi.
                                </span>
                              </div>
                            )}
                            <textarea
                              rows={3}
                              value={editingStockContent}
                              onChange={(e) => setEditingStockContent(e.target.value)}
                              placeholder="Masukkan kode voucher / lisensi / akun digital..."
                              className="textarea textarea-sm w-full font-mono text-xs"
                            />
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingStockId(null)}
                                className="btn btn-ghost btn-xs"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                disabled={isSavingItem}
                                onClick={() => void handleSaveStockItem(item, displayIndex)}
                                className="btn btn-primary btn-xs gap-1"
                              >
                                <IconDeviceFloppy size={14} stroke={1.75} aria-hidden="true" />
                                <span>{isSavingItem ? 'Menyimpan...' : 'Simpan'}</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2 pt-1">
                            <div className="flex items-start justify-between gap-2 rounded-lg border border-base-300 bg-base-200/70 p-2.5">
                              <code className="min-w-0 flex-1 break-all whitespace-pre-wrap font-mono text-xs">
                                {item.content}
                              </code>
                              {!item.decryptionError && (
                                <span
                                  className="tooltip tooltip-left shrink-0"
                                  data-tip={copiedStockId === item.id ? 'Tersalin!' : 'Salin'}
                                >
                                  <button
                                    type="button"
                                    onClick={() => void copyStockContent(item.id, item.content)}
                                    aria-label={`Salin kode item #${displayIndex}`}
                                    className="btn btn-ghost btn-xs btn-square text-primary"
                                  >
                                    {copiedStockId === item.id ? (
                                      <IconCheck size={14} stroke={1.75} aria-hidden="true" />
                                    ) : (
                                      <IconCopy size={14} stroke={1.75} aria-hidden="true" />
                                    )}
                                  </button>
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-base-content/55">
                              <span>Ditambahkan: {formatDate(item.createdAt)}</span>
                              {item.soldAt && <span>· Terjual: {formatDate(item.soldAt)}</span>}
                              {item.status === 'reserved' && (
                                <span>· Sedang direservasi pesanan aktif</span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Action buttons right beside each DaisyUI accordion */}
                    <div className="flex shrink-0 items-center gap-1 pt-1.5">
                      <span
                        className="tooltip tooltip-left"
                        data-tip={isEditing ? 'Tutup Edit' : 'Edit Kode'}
                      >
                        <button
                          type="button"
                          onClick={() => startEditStockItem(item)}
                          aria-label={`Edit item stok #${displayIndex}`}
                          className={`btn btn-sm btn-square border ${
                            isEditing
                              ? 'btn-primary border-primary'
                              : 'btn-ghost border-base-300 bg-base-100 hover:border-primary/40 hover:text-primary'
                          }`}
                        >
                          <IconPencil size={15} stroke={1.75} aria-hidden="true" />
                        </button>
                      </span>
                      {item.status === 'available' && (
                        <span className="tooltip tooltip-left" data-tip="Hapus Stok">
                          <button
                            type="button"
                            disabled={isDeletingItem}
                            onClick={() => void handleDeleteStockItem(item, displayIndex)}
                            aria-label={`Hapus item stok #${displayIndex}`}
                            className="btn btn-ghost btn-sm btn-square border border-base-300 bg-base-100 text-error hover:border-error/40"
                          >
                            <IconTrash size={15} stroke={1.75} aria-hidden="true" />
                          </button>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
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
