import {
  IconArrowRight,
  IconMinus,
  IconPackage,
  IconPlus,
  IconShoppingCart,
  IconTrash,
} from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { readStoredCart, writeStoredCart } from '../lib/cartStorage';
import type { PublicProduct } from '../types';
import BottomSheetModal from './BottomSheetModal';

interface HydratedCartItem {
  product: PublicProduct;
  quantity: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onCartChange?: (totalQty: number) => void;
}

function formatRp(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

export default function CartDrawerModal({ open, onClose, onCartChange }: Props) {
  const [items, setItems] = useState<HydratedCartItem[]>([]);
  const [loading, setLoading] = useState(false);

  const loadCart = useCallback(async () => {
    const stored = readStoredCart();
    if (stored.length === 0) {
      setItems([]);
      onCartChange?.(0);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/products', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { products?: PublicProduct[] };
      const byId = new Map((data.products ?? []).map((p) => [p.id, p]));

      const hydrated: HydratedCartItem[] = [];
      for (const entry of stored) {
        const prod = byId.get(entry.productId);
        if (!prod) continue;
        const maxQty =
          prod.deliveryType === 'reusable_link'
            ? 1
            : prod.availableStock < 0
              ? 20
              : Math.min(20, prod.availableStock);
        if (maxQty <= 0) continue;
        hydrated.push({
          product: prod,
          quantity: Math.min(maxQty, Math.max(1, entry.quantity)),
        });
      }

      setItems(hydrated);
      const nextStored = hydrated.map((h) => ({ productId: h.product.id, quantity: h.quantity }));
      writeStoredCart(nextStored);
      onCartChange?.(hydrated.reduce((sum, h) => sum + h.quantity, 0));
    } catch {
      // keep existing items on transient network error
    } finally {
      setLoading(false);
    }
  }, [onCartChange]);

  useEffect(() => {
    if (open) {
      void loadCart();
    }
  }, [open, loadCart]);

  const updateQty = (productId: string, delta: number) => {
    setItems((prev) => {
      const next = prev
        .map((entry) => {
          if (entry.product.id !== productId) return entry;
          const maxQty =
            entry.product.deliveryType === 'reusable_link'
              ? 1
              : entry.product.availableStock < 0
                ? 20
                : Math.min(20, entry.product.availableStock);
          const nextQty = entry.quantity + delta;
          if (nextQty <= 0) return null;
          return { ...entry, quantity: Math.min(maxQty, nextQty) };
        })
        .filter((x): x is HydratedCartItem => x !== null);

      writeStoredCart(next.map((n) => ({ productId: n.product.id, quantity: n.quantity })));
      onCartChange?.(next.reduce((sum, n) => sum + n.quantity, 0));
      return next;
    });
  };

  const cartCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = items.reduce((sum, i) => sum + i.product.price * i.quantity, 0);

  return (
    <BottomSheetModal
      open={open}
      onClose={onClose}
      title={`Keranjang (${cartCount})`}
      subtitle={cartCount > 0 ? `${cartCount} produk siap checkout` : 'Pilih produk dari katalog'}
      icon={
        <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
          <IconShoppingCart size={19} stroke={1.75} aria-hidden="true" />
        </span>
      }
      size="md"
      closeLabel="Tutup keranjang"
      footer={
        items.length > 0 ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-sm font-bold">
              <span>Subtotal</span>
              <span className="text-primary tabular-nums">{formatRp(subtotal)}</span>
            </div>
            <a
              href="/checkout"
              className="btn btn-primary h-12 w-full gap-2 text-base font-semibold"
            >
              <span>Lanjut Checkout</span>
              <IconArrowRight size={18} stroke={1.85} aria-hidden="true" />
            </a>
          </div>
        ) : undefined
      }
    >
      {loading && items.length === 0 ? (
        <div className="py-10 text-center">
          <span className="loading loading-spinner loading-md text-primary" />
        </div>
      ) : items.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-sm text-base-content/60">Keranjang masih kosong.</p>
          <a href="/" className="btn btn-outline btn-sm mt-4 h-10 gap-1.5 border-base-300 px-4 text-xs font-semibold">
            <IconPackage size={16} stroke={1.8} aria-hidden="true" />
            <span>Lihat Katalog</span>
          </a>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((entry) => {
            const maxQty =
              entry.product.deliveryType === 'reusable_link'
                ? 1
                : entry.product.availableStock < 0
                  ? 20
                  : Math.min(20, entry.product.availableStock);
            return (
              <div
                key={entry.product.id}
                className="flex items-center gap-3 rounded-xl border border-base-300 bg-base-200/50 p-3"
              >
                <a
                  href={`/produk/${entry.product.slug}`}
                  className="aspect-square size-14 shrink-0 overflow-hidden rounded-lg border border-base-300 bg-base-100"
                >
                  {entry.product.imageUrl ? (
                    <img
                      src={entry.product.imageUrl}
                      alt={entry.product.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-base-content/30">
                      <IconPackage size={20} stroke={1.5} aria-hidden="true" />
                    </div>
                  )}
                </a>

                <div className="min-w-0 flex-1">
                  <a
                    href={`/produk/${entry.product.slug}`}
                    className="block truncate text-sm font-semibold hover:text-primary"
                  >
                    {entry.product.name}
                  </a>
                  <div className="mt-0.5 text-xs font-medium text-primary tabular-nums">
                    {formatRp(entry.product.price)}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateQty(entry.product.id, -1)}
                    aria-label={
                      entry.quantity <= 1
                        ? `Hapus ${entry.product.name}`
                        : `Kurangi jumlah ${entry.product.name}`
                    }
                    className={`btn btn-ghost btn-square h-9 w-9 border border-base-300 bg-base-100 ${
                      entry.quantity <= 1 ? 'text-error' : ''
                    }`}
                  >
                    {entry.quantity <= 1 ? (
                      <IconTrash size={15} stroke={1.85} aria-hidden="true" />
                    ) : (
                      <IconMinus size={15} stroke={2} aria-hidden="true" />
                    )}
                  </button>
                  <span className="min-w-7 text-center text-sm font-bold tabular-nums">
                    {entry.quantity}
                  </span>
                  <button
                    type="button"
                    disabled={entry.quantity >= maxQty}
                    onClick={() => updateQty(entry.product.id, 1)}
                    aria-label={`Tambah jumlah ${entry.product.name}`}
                    className="btn btn-ghost btn-square h-9 w-9 border border-base-300 bg-base-100"
                  >
                    <IconPlus size={15} stroke={2} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </BottomSheetModal>
  );
}
