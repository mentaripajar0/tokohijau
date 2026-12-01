export interface StoredCartItem {
  productId: string;
  quantity: number;
}

const CART_STORAGE_KEY = 'aevin_cart_v1';
const LEGACY_CART_STORAGE_KEY = 'tokohijau_cart_v1';

export function readStoredCart(): StoredCartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw =
      window.localStorage.getItem(CART_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is StoredCartItem =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as StoredCartItem).productId === 'string' &&
          typeof (item as StoredCartItem).quantity === 'number' &&
          Number.isFinite((item as StoredCartItem).quantity) &&
          (item as StoredCartItem).quantity > 0,
      )
      .map((item) => ({
        productId: item.productId,
        quantity: Math.min(20, Math.max(1, Math.floor(item.quantity))),
      }));
  } catch {
    return [];
  }
}

export function writeStoredCart(items: StoredCartItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = items
      .filter((i) => i.productId && i.quantity > 0)
      .map((i) => ({ productId: i.productId, quantity: Math.min(20, Math.floor(i.quantity)) }));
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
}

export function addStoredCartItem(
  productId: string,
  addQty: number,
  maxStock: number,
): StoredCartItem[] {
  const current = readStoredCart();
  const limit = maxStock < 0 ? 20 : Math.min(20, Math.max(0, maxStock));
  if (limit <= 0) return current;

  const existing = current.find((i) => i.productId === productId);
  const next = existing
    ? current.map((i) =>
        i.productId === productId
          ? { ...i, quantity: Math.min(limit, i.quantity + Math.max(1, addQty)) }
          : i,
      )
    : [...current, { productId, quantity: Math.min(limit, Math.max(1, addQty)) }];

  writeStoredCart(next);
  return next;
}
