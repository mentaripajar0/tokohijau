import {
  IconCheck,
  IconCloudUpload,
  IconCopy,
  IconDeviceFloppy,
  IconEye,
  IconLock,
  IconPackage,
  IconPencil,
  IconPlus,
  IconSearch,
  IconStackPush,
  IconTag,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
  useManualSoldCount: boolean;
  manualSoldCount: number;
  realSoldCount: number;
  soldCount: number;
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

const DEFAULT_CATEGORIES = ['Digital', 'Ebook', 'Voucher', 'Template', 'Akun & Lisensi'];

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

function matchesProductQuery(
  query: string,
  fields: Array<string | number | null | undefined>,
): boolean {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = fields
    .filter((f) => f !== null && f !== undefined)
    .map((f) => String(f).toLowerCase())
    .join(' ');
  return tokens.every((token) => haystack.includes(token));
}

export default function AdminProducts() {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Semua');
  const [loading, setLoading] = useState(true);
  const [togglingProductId, setTogglingProductId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create / Edit Product modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Digital');
  const [price, setPrice] = useState('49000');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [deliveryType, setDeliveryType] = useState<'unique_stock' | 'reusable_link'>('unique_stock');
  const [reusableContent, setReusableContent] = useState('');
  const [useManualSoldCount, setUseManualSoldCount] = useState(false);
  const [manualSoldCount, setManualSoldCount] = useState('0');
  const [editingRealSoldCount, setEditingRealSoldCount] = useState(0);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Category Manager modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [savingCategories, setSavingCategories] = useState(false);
  const [categoryNotice, setCategoryNotice] = useState('');
  const [categoryError, setCategoryError] = useState('');

  // Unified Product Detail & Stock (Accordion) modal state
  const [detailTarget, setDetailTarget] = useState<AdminProduct | null>(null);
  const [detailStocks, setDetailStocks] = useState<AdminStockItem[]>([]);
  const [loadingDetailStocks, setLoadingDetailStocks] = useState(false);
  const [detailFilter, setDetailFilter] = useState<StockFilter>('all');
  const [expandedStockId, setExpandedStockId] = useState<string | null>(null);
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [editingStockContent, setEditingStockContent] = useState('');
  const [savingStockItemId, setSavingStockItemId] = useState<string | null>(null);
  const [deletingStockItemId, setDeletingStockItemId] = useState<string | null>(null);
  const [copiedStockId, setCopiedStockId] = useState<string | null>(null);
  const [detailNotice, setDetailNotice] = useState('');
  const [detailError, setDetailError] = useState('');

  // Bulk Add Stock modal state (opened from inside Detail Barang modal)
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
      const [prodRes, setRes, catRes] = await Promise.all([
        fetch('/api/admin/products', { credentials: 'same-origin' }),
        fetch('/api/admin/settings', { credentials: 'same-origin' }),
        fetch('/api/admin/categories', { credentials: 'same-origin' }),
      ]);
      const prodData = (await prodRes.json()) as { ok?: boolean; products?: AdminProduct[] };
      if (prodData.ok && prodData.products) {
        setProducts(prodData.products);
        setDetailTarget((prev) =>
          prev ? prodData.products!.find((item) => item.id === prev.id) ?? prev : null,
        );
      }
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
      const catData = (await catRes.json()) as { ok?: boolean; categories?: string[] };
      if (catData.ok && Array.isArray(catData.categories) && catData.categories.length > 0) {
        setCategories(catData.categories);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const loadDetailStocks = useCallback(async (productId: string) => {
    setLoadingDetailStocks(true);
    setDetailError('');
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
      setDetailStocks(data.stocks);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Gagal memuat daftar stok.');
    } finally {
      setLoadingDetailStocks(false);
    }
  }, []);

  const openDetailModal = (p: AdminProduct) => {
    setDetailTarget(p);
    setDetailStocks([]);
    setDetailFilter('all');
    setExpandedStockId(null);
    setEditingStockId(null);
    setEditingStockContent('');
    setDetailNotice('');
    setDetailError('');
    if (p.deliveryType === 'unique_stock') {
      void loadDetailStocks(p.id);
    }
  };

  const openCategoryModal = () => {
    setNewCategoryInput('');
    setCategoryNotice('');
    setCategoryError('');
    setCategoryModalOpen(true);
  };

  const persistCategories = async (nextList: string[], successMsg: string, selectIfFormOpen?: string) => {
    setSavingCategories(true);
    setCategoryError('');
    setCategoryNotice('');
    try {
      const res = await fetch('/api/admin/categories', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ categories: nextList }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        categories?: string[];
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.categories) {
        throw new Error(data.error?.message ?? 'Gagal menyimpan kategori.');
      }
      setCategories(data.categories);
      if (selectIfFormOpen && formOpen) {
        setCategory(selectIfFormOpen);
      }
      setCategoryNotice(successMsg);
    } catch (err) {
      setCategoryError(err instanceof Error ? err.message : 'Gagal menyimpan kategori.');
    } finally {
      setSavingCategories(false);
    }
  };

  const handleAddCategoryChoice = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    const cleaned = newCategoryInput.trim();
    if (!cleaned) {
      setCategoryError('Masukkan nama kategori terlebih dahulu.');
      return;
    }
    if (categories.some((c) => c.toLowerCase() === cleaned.toLowerCase())) {
      setCategoryError(`Kategori "${cleaned}" sudah ada.`);
      return;
    }
    setNewCategoryInput('');
    await persistCategories(
      [...categories, cleaned],
      `Kategori "${cleaned}" ditambahkan.`,
      cleaned,
    );
  };

  const handleRemoveCategoryChoice = async (catToRemove: string) => {
    if (categories.length <= 1) {
      setCategoryError('Minimal harus menyisakan 1 pilihan kategori.');
      return;
    }
    const next = categories.filter((c) => c !== catToRemove);
    await persistCategories(next, `Kategori "${catToRemove}" dihapus dari pilihan dropdown.`);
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
    setDetailNotice('');
    setDetailError('');
    setExpandedStockId(item.id);
    setEditingStockId(item.id);
    setEditingStockContent(item.decryptionError ? '' : item.content);
  };

  const handleSaveStockItem = async (item: AdminStockItem, displayIndex: number) => {
    if (!detailTarget) return;
    const trimmed = editingStockContent.trim();
    if (!trimmed) {
      setDetailError('Isi kode / kupon stok tidak boleh kosong.');
      return;
    }

    setSavingStockItemId(item.id);
    setDetailError('');
    setDetailNotice('');
    try {
      const res = await fetch(`/api/admin/products/${detailTarget.id}/stocks/${item.id}`, {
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
      setDetailStocks((prev) => prev.map((s) => (s.id === item.id ? data.stock! : s)));
      setEditingStockId(null);
      setDetailNotice(`Item #${displayIndex} diperbarui.`);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Gagal memperbarui kode stok.');
    } finally {
      setSavingStockItemId(null);
    }
  };

  const handleDeleteStockItem = async (item: AdminStockItem, displayIndex: number) => {
    if (!detailTarget) return;
    if (!window.confirm(`Hapus item stok #${displayIndex} dari "${detailTarget.name}"?`)) return;

    setDeletingStockItemId(item.id);
    setDetailError('');
    setDetailNotice('');
    try {
      const res = await fetch(`/api/admin/products/${detailTarget.id}/stocks/${item.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        throw new Error(data.error?.message ?? 'Gagal menghapus item stok.');
      }
      setDetailStocks((prev) => prev.filter((s) => s.id !== item.id));
      if (expandedStockId === item.id) setExpandedStockId(null);
      if (editingStockId === item.id) setEditingStockId(null);
      setDetailNotice(`Item #${displayIndex} dihapus.`);
      await loadProducts();
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Gagal menghapus item stok.');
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
    setCategory(categories[0] ?? 'Digital');
    setPrice('49000');
    setDescription('');
    setImageUrl('');
    setDeliveryType('unique_stock');
    setReusableContent('');
    setUseManualSoldCount(false);
    setManualSoldCount('0');
    setEditingRealSoldCount(0);
    setIsActive(true);
    setError('');
    setFormOpen(true);
  };

  const openEdit = (p: AdminProduct) => {
    setEditingId(p.id);
    setName(p.name);
    setCategory(p.category || categories[0] || 'Digital');
    setPrice(String(p.price));
    setDescription(p.description);
    setImageUrl(p.imageUrl ?? '');
    setDeliveryType(p.deliveryType);
    setReusableContent('');
    setUseManualSoldCount(Boolean(p.useManualSoldCount));
    setManualSoldCount(String(p.manualSoldCount ?? 0));
    setEditingRealSoldCount(p.realSoldCount ?? 0);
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
      const parsedManualSold = Number.parseInt(manualSoldCount, 10);
      const safeManualSold = Number.isFinite(parsedManualSold) && parsedManualSold >= 0 ? parsedManualSold : 0;
      const payload = {
        name: name.trim(),
        category: category.trim() || categories[0] || 'Digital',
        price: Number.parseInt(price, 10),
        description: description.trim(),
        imageUrl: imageUrl.trim() || null,
        deliveryType,
        reusableContent: reusableContent.trim() || undefined,
        useManualSoldCount,
        manualSoldCount: safeManualSold,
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
      setNotice(`${data.added} item stok ditambahkan.`);
      await loadProducts();
      if (detailTarget && detailTarget.id === targetId) {
        setDetailNotice(`${data.added} item stok ditambahkan.`);
        await loadDetailStocks(targetId);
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
    if (detailTarget?.id === p.id) setDetailTarget(null);
    setNotice('Produk dihapus.');
    await loadProducts();
  };

  const handleToggleActive = async (p: AdminProduct) => {
    const nextActive = !p.isActive;
    setTogglingProductId(p.id);
    setError('');
    setProducts((prev) =>
      prev.map((item) => (item.id === p.id ? { ...item, isActive: nextActive } : item)),
    );
    setDetailTarget((prev) =>
      prev && prev.id === p.id ? { ...prev, isActive: nextActive } : prev,
    );
    try {
      const res = await fetch(`/api/admin/products/${p.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ isActive: nextActive }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        throw new Error(data.error?.message ?? 'Gagal mengubah status produk.');
      }
    } catch (err) {
      setProducts((prev) =>
        prev.map((item) => (item.id === p.id ? { ...item, isActive: p.isActive } : item)),
      );
      setDetailTarget((prev) =>
        prev && prev.id === p.id ? { ...prev, isActive: p.isActive } : prev,
      );
      setError(err instanceof Error ? err.message : 'Gagal mengubah status produk.');
    } finally {
      setTogglingProductId(null);
    }
  };

  const stockCounts =
    detailTarget && detailTarget.deliveryType === 'unique_stock'
      ? detailStocks.length > 0 || !loadingDetailStocks
        ? detailStocks.reduce(
            (acc, item) => {
              acc.all += 1;
              acc[item.status] += 1;
              return acc;
            },
            { all: 0, available: 0, reserved: 0, sold: 0 },
          )
        : {
            all:
              detailTarget.stocks.available +
              detailTarget.stocks.reserved +
              detailTarget.stocks.sold,
            available: detailTarget.stocks.available,
            reserved: detailTarget.stocks.reserved,
            sold: detailTarget.stocks.sold,
          }
      : { all: 0, available: 0, reserved: 0, sold: 0 };

  const filteredDetailStocks = detailStocks
    .map((item, idx) => ({ item, displayIndex: idx + 1 }))
    .filter(({ item }) => detailFilter === 'all' || item.status === detailFilter);

  const productCategoryTabs = useMemo(() => {
    const set = new Set<string>(['Semua']);
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const catOk = categoryFilter === 'Semua' || p.category === categoryFilter;
      if (!catOk) return false;
      return matchesProductQuery(searchQuery, [
        p.name,
        p.category,
        p.description,
        p.slug,
        p.price,
      ]);
    });
  }, [products, categoryFilter, searchQuery]);

  const isFiltering = searchQuery.trim().length > 0 || categoryFilter !== 'Semua';

  const hasCurrentCategoryInList = categories.some(
    (c) => c.toLowerCase() === category.trim().toLowerCase(),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Produk &amp; Stok</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openCategoryModal}
            className="btn btn-ghost btn-sm gap-1.5 border border-base-300 bg-base-100"
          >
            <IconTag size={15} stroke={1.75} aria-hidden="true" />
            <span>Kategori</span>
          </button>
          <button type="button" onClick={openCreate} className="btn btn-primary btn-sm gap-1.5">
            <IconPlus size={16} stroke={1.75} aria-hidden="true" />
            <span>Tambah Produk</span>
          </button>
        </div>
      </div>

      {/* Instant Live Search & Category Filter (no search button required) */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <label className="input input-sm flex w-full items-center gap-2 border-base-300 bg-base-100 sm:max-w-sm">
          <IconSearch size={15} stroke={1.75} className="shrink-0 opacity-55" aria-hidden="true" />
          <input
            type="text"
            inputMode="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Ketik nama produk, kategori, atau harga..."
            aria-label="Cari produk secara langsung"
            className="w-full text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Hapus pencarian"
              className="btn btn-ghost btn-xs btn-circle h-5 min-h-0 w-5 opacity-70 hover:opacity-100"
            >
              <IconX size={13} stroke={1.75} aria-hidden="true" />
            </button>
          )}
        </label>

        {productCategoryTabs.length > 1 && (
          <div className="th-scroll-pills flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {productCategoryTabs.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`btn btn-xs shrink-0 rounded-full ${
                  categoryFilter === cat
                    ? 'btn-primary'
                    : 'btn-ghost border border-base-300 bg-base-100'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {isFiltering && !loading && (
        <div className="flex items-center justify-between text-xs text-base-content/65">
          <span>
            Menampilkan <strong className="text-base-content">{filteredProducts.length}</strong> dari{' '}
            {products.length} produk
          </span>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setCategoryFilter('Semua');
            }}
            className="link link-primary font-medium"
          >
            Reset filter
          </button>
        </div>
      )}

      {notice && <div className="alert alert-success text-xs">{notice}</div>}
      {error && <div className="alert alert-error text-xs">{error}</div>}

      <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
        <table className="table table-sm">
          <thead>
            <tr>
              <th>Produk</th>
              <th>Harga</th>
              <th>Stok</th>
              <th>Status</th>
              <th className="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="py-8 text-center">
                  <span className="loading loading-spinner loading-sm text-primary" />
                </td>
              </tr>
            ) : filteredProducts.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-base-content/60">
                  {products.length === 0 ? (
                    'Belum ada produk. Klik "Tambah Produk" untuk mulai berjualan.'
                  ) : (
                    <div className="space-y-2">
                      <p>Produk tidak ditemukan untuk pencarian saat ini.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCategoryFilter('Semua');
                        }}
                        className="btn btn-ghost btn-xs text-primary"
                      >
                        Reset pencarian
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              filteredProducts.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-[11px] text-base-content/55">{p.category}</div>
                  </td>
                  <td className="font-semibold tabular-nums">{formatRp(p.price)}</td>
                  <td className="text-xs">
                    {p.deliveryType === 'reusable_link' ? (
                      <button
                        type="button"
                        onClick={() => openDetailModal(p)}
                        className="cursor-pointer"
                      >
                        <span
                          className={`badge badge-xs ${
                            p.hasReusableContent ? 'badge-success badge-soft' : 'badge-warning'
                          }`}
                        >
                          {p.hasReusableContent ? 'Siap Kirim' : 'Kosong'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openDetailModal(p)}
                        className="cursor-pointer"
                        title="Lihat detail & kelola stok"
                      >
                        <span
                          className={`badge badge-sm font-semibold tabular-nums ${
                            p.stocks.available > 0
                              ? 'badge-primary badge-soft'
                              : 'badge-error badge-soft'
                          }`}
                        >
                          {p.stocks.available}
                        </span>
                      </button>
                    )}
                  </td>
                  <td>
                    <span
                      className="tooltip tooltip-top"
                      data-tip={p.isActive ? 'Aktif — klik untuk nonaktifkan' : 'Nonaktif — klik untuk aktifkan'}
                    >
                      <input
                        type="checkbox"
                        checked={p.isActive}
                        disabled={togglingProductId === p.id}
                        onChange={() => void handleToggleActive(p)}
                        aria-label={p.isActive ? `Nonaktifkan ${p.name}` : `Aktifkan ${p.name}`}
                        className="toggle toggle-success toggle-sm"
                      />
                    </span>
                  </td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1">
                      <span className="tooltip tooltip-left" data-tip="Detail Barang">
                        <button
                          type="button"
                          onClick={() => openDetailModal(p)}
                          aria-label={`Detail ${p.name}`}
                          className="btn btn-ghost btn-xs btn-square text-primary"
                        >
                          <IconEye size={16} stroke={1.75} aria-hidden="true" />
                        </button>
                      </span>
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

      {/* Create / Edit Product Modal */}
      <BottomSheetModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Edit Produk' : 'Tambah Produk Baru'}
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
            <div className="form-control">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="admin-product-category" className="label-text text-xs font-semibold">
                  Kategori
                </label>
                <button
                  type="button"
                  onClick={openCategoryModal}
                  className="link link-primary inline-flex items-center gap-1 text-[11px] font-medium"
                >
                  <IconTag size={12} stroke={1.75} aria-hidden="true" />
                  <span>Kelola</span>
                </button>
              </div>
              <select
                id="admin-product-category"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="select select-sm mt-1 w-full"
              >
                {!hasCurrentCategoryInList && category.trim() && (
                  <option value={category}>{category} (saat ini)</option>
                )}
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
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
            <span className="label-text text-xs font-semibold">Deskripsi (opsional)</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="textarea textarea-sm mt-1 w-full"
              placeholder="Keterangan singkat produk..."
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
                Link / Konten Digital {editingId ? '(kosongkan jika tidak diubah)' : ''}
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

          {/* Sold Count Control: Manual Override vs Real Paid Sales */}
          <div className="space-y-2.5 rounded-xl border border-base-300 bg-base-200/35 p-3">
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold">Atur Jumlah Terjual Manual</div>
                <div className="text-[11px] text-base-content/60">
                  {useManualSoldCount
                    ? 'Angka manual ditampilkan dan otomatis bertambah tiap ada transaksi lunas baru.'
                    : `Otomatis dari transaksi lunas (${editingRealSoldCount.toLocaleString('id-ID')} terjual).`}
                </div>
              </div>
              <input
                type="checkbox"
                checked={useManualSoldCount}
                onChange={(e) => setUseManualSoldCount(e.target.checked)}
                className="toggle toggle-primary toggle-sm shrink-0"
              />
            </label>

            {useManualSoldCount && (
              <label className="form-control block pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="label-text text-xs font-semibold">Jumlah Terjual</span>
                  <span className="text-[11px] text-base-content/55 tabular-nums">
                    Penjualan riil: {editingRealSoldCount.toLocaleString('id-ID')}
                  </span>
                </div>
                <input
                  type="number"
                  min={0}
                  max={10000000}
                  step={1}
                  required
                  value={manualSoldCount}
                  onChange={(e) => setManualSoldCount(e.target.value)}
                  className="input input-sm mt-1 w-full tabular-nums"
                  placeholder="0"
                />
              </label>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 pt-1">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="toggle toggle-success toggle-sm"
            />
            <span className="text-xs font-medium">Tampilkan di Katalog</span>
          </label>
        </form>
      </BottomSheetModal>

      {/* Category Manager Modal (stacks above Product Form when opened from inside it) */}
      <BottomSheetModal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        title="Kelola Kategori"
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconTag size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="md"
        closeLabel="Tutup kelola kategori"
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setCategoryModalOpen(false)}
              className="btn btn-ghost btn-sm"
            >
              Selesai
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <form onSubmit={handleAddCategoryChoice} className="join w-full">
            <input
              type="text"
              maxLength={48}
              value={newCategoryInput}
              onChange={(e) => setNewCategoryInput(e.target.value)}
              placeholder="Tambah kategori baru (mis. AI Tools)..."
              className="input input-sm join-item w-full"
            />
            <button
              type="submit"
              disabled={savingCategories}
              className="btn btn-primary btn-sm join-item gap-1"
            >
              <IconPlus size={15} stroke={1.75} aria-hidden="true" />
              <span>Tambah</span>
            </button>
          </form>

          {categoryNotice && <div className="alert alert-success py-2 text-xs">{categoryNotice}</div>}
          {categoryError && <div className="alert alert-error py-2 text-xs">{categoryError}</div>}

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-base-content/60">
              Daftar Pilihan ({categories.length})
            </div>
            <ul className="divide-y divide-base-200 rounded-box border border-base-300 bg-base-100">
              {categories.map((cat) => (
                <li
                  key={cat}
                  className="flex items-center justify-between gap-2 px-3.5 py-2 text-sm"
                >
                  <span className="truncate font-medium">{cat}</span>
                  <span
                    className="tooltip tooltip-left shrink-0"
                    data-tip={categories.length <= 1 ? 'Minimal 1 kategori' : `Hapus ${cat}`}
                  >
                    <button
                      type="button"
                      disabled={savingCategories || categories.length <= 1}
                      onClick={() => void handleRemoveCategoryChoice(cat)}
                      aria-label={`Hapus kategori ${cat}`}
                      className="btn btn-ghost btn-xs btn-square text-error"
                    >
                      <IconTrash size={14} stroke={1.75} aria-hidden="true" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-base-content/55">
              Menghapus kategori dari daftar hanya menghapus opsi di dropdown; produk lama tetap menyimpan label kategorinya.
            </p>
          </div>
        </div>
      </BottomSheetModal>

      {/* Unified Detail Barang & Stok Modal */}
      <BottomSheetModal
        open={detailTarget !== null}
        onClose={() => {
          setDetailTarget(null);
          setEditingStockId(null);
        }}
        title={detailTarget ? detailTarget.name : 'Detail Barang'}
        subtitle={detailTarget ? `${detailTarget.category} · ${formatRp(detailTarget.price)}` : undefined}
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconEye size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="xl"
        closeLabel="Tutup detail barang"
        footer={
          detailTarget ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = detailTarget;
                  setDetailTarget(null);
                  setEditingStockId(null);
                  openEdit(target);
                }}
                className="btn btn-ghost btn-sm gap-1.5"
              >
                <IconPencil size={15} stroke={1.75} aria-hidden="true" />
                <span>Edit Produk</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDetailTarget(null);
                    setEditingStockId(null);
                  }}
                  className="btn btn-ghost btn-sm"
                >
                  Tutup
                </button>
                {detailTarget.deliveryType === 'unique_stock' && (
                  <button
                    type="button"
                    onClick={() => {
                      setStockTarget(detailTarget);
                      setStockLines('');
                    }}
                    className="btn btn-primary btn-sm gap-1.5"
                  >
                    <IconStackPush size={15} stroke={1.75} aria-hidden="true" />
                    <span>Tambah Stok</span>
                  </button>
                )}
              </div>
            </div>
          ) : undefined
        }
      >
        {detailTarget && (
          <div className="space-y-4">
            {/* Product Summary Card */}
            <div className="rounded-box border border-base-300 bg-base-200/40 p-3.5 sm:p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                {detailTarget.imageUrl && (
                  <img
                    src={detailTarget.imageUrl}
                    alt={detailTarget.name}
                    className="size-16 shrink-0 rounded-xl border border-base-300 object-cover"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="badge badge-primary badge-soft badge-xs">
                      {detailTarget.category}
                    </span>
                    <span className="badge badge-outline badge-xs border-base-300">
                      {detailTarget.deliveryType === 'reusable_link'
                        ? 'Link / File Instan'
                        : 'Kode / Akun Unik'}
                    </span>
                    <span
                      className={`badge badge-xs ${
                        detailTarget.isActive ? 'badge-success badge-soft' : 'badge-ghost'
                      }`}
                    >
                      {detailTarget.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>

                  <div className="text-lg font-extrabold text-primary tabular-nums">
                    {formatRp(detailTarget.price)}
                  </div>

                  {detailTarget.description && (
                    <p className="text-xs leading-relaxed text-base-content/75">
                      {detailTarget.description}
                    </p>
                  )}
                </div>
              </div>

              {detailTarget.deliveryType === 'unique_stock' ? (
                <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-base-300/80 pt-3">
                  <div className="rounded-lg bg-base-100 px-3 py-2 text-center">
                    <div className="text-[11px] text-base-content/60">Tersedia</div>
                    <div className="text-base font-extrabold text-primary tabular-nums">
                      {stockCounts.available}
                    </div>
                  </div>
                  <div className="rounded-lg bg-base-100 px-3 py-2 text-center">
                    <div className="text-[11px] text-base-content/60">Reserved</div>
                    <div className="text-base font-extrabold text-warning tabular-nums">
                      {stockCounts.reserved}
                    </div>
                  </div>
                  <div className="rounded-lg bg-base-100 px-3 py-2 text-center">
                    <div className="text-[11px] text-base-content/60">
                      Terjual {detailTarget.useManualSoldCount ? '(Manual)' : ''}
                    </div>
                    <div className="text-base font-extrabold tabular-nums">
                      {detailTarget.soldCount.toLocaleString('id-ID')}
                    </div>
                    {detailTarget.useManualSoldCount && (
                      <div className="text-[10px] text-base-content/50 tabular-nums">
                        Riil: {detailTarget.realSoldCount.toLocaleString('id-ID')}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-3.5 space-y-2 border-t border-base-300/80 pt-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base-content/70">Status Konten Digital</span>
                    <span
                      className={`badge badge-xs ${
                        detailTarget.hasReusableContent ? 'badge-success badge-soft' : 'badge-warning'
                      }`}
                    >
                      {detailTarget.hasReusableContent ? 'Siap Kirim' : 'Kosong'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base-content/70">
                      Terjual {detailTarget.useManualSoldCount ? '(Manual)' : '(Riil)'}
                    </span>
                    <span className="font-bold tabular-nums">
                      {detailTarget.soldCount.toLocaleString('id-ID')}
                      {detailTarget.useManualSoldCount
                        ? ` (Riil: ${detailTarget.realSoldCount.toLocaleString('id-ID')})`
                        : ''}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Accordion Stock List (for unique_stock products) */}
            {detailTarget.deliveryType === 'unique_stock' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-base-content/60">
                    Daftar Kode / Kupon Stok
                  </h3>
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
                        onClick={() => setDetailFilter(tab.key)}
                        className={`btn btn-xs shrink-0 rounded-full ${
                          detailFilter === tab.key
                            ? 'btn-primary'
                            : 'btn-ghost border border-base-300'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {detailNotice && <div className="alert alert-success py-2 text-xs">{detailNotice}</div>}
                {detailError && <div className="alert alert-error py-2 text-xs">{detailError}</div>}

                {loadingDetailStocks ? (
                  <div className="py-8 text-center">
                    <span className="loading loading-spinner loading-md text-primary" />
                  </div>
                ) : filteredDetailStocks.length === 0 ? (
                  <div className="rounded-box border border-dashed border-base-300 bg-base-200/40 px-4 py-7 text-center text-xs text-base-content/60">
                    {detailStocks.length === 0
                      ? 'Belum ada kode / kupon stok terdaftar untuk produk ini. Klik "Tambah Stok" di bawah.'
                      : 'Tidak ada item stok pada filter status ini.'}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredDetailStocks.map(({ item, displayIndex }) => {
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
                                {item.decryptionError
                                  ? '[Gagal dekripsi]'
                                  : maskStockContent(item.content)}
                              </span>
                            </button>

                            <div className="collapse-content px-3.5 text-xs">
                              {isEditing ? (
                                <div className="space-y-2.5 pt-1">
                                  {item.status !== 'available' && (
                                    <div className="alert alert-warning py-2 text-[11px]">
                                      <span>
                                        Item berstatus{' '}
                                        <strong>
                                          {item.status === 'sold' ? 'Terjual' : 'Reserved'}
                                        </strong>{' '}
                                        — perubahan akan langsung memperbarui data stok.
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
                                          onClick={() =>
                                            void copyStockContent(item.id, item.content)
                                          }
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
            )}
          </div>
        )}
      </BottomSheetModal>

      {/* Bulk Add Stock Modal (stacks above Detail Barang modal) */}
      <BottomSheetModal
        open={stockTarget !== null}
        onClose={() => setStockTarget(null)}
        title={stockTarget ? `Tambah Stok: ${stockTarget.name}` : 'Tambah Stok'}
        subtitle="1 item per baris"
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
              <span>{savingStock ? 'Menyimpan...' : 'Simpan Stok'}</span>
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
