import {
  IconAlertTriangle,
  IconBell,
  IconChecks,
  IconCircleCheck,
  IconClockExclamation,
  IconMessageCircle,
  IconQrcode,
  IconReceipt,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type NotificationType =
  | 'order_created'
  | 'order_paid'
  | 'order_expired'
  | 'order_cancelled'
  | 'payment_check'
  | 'ticket_created'
  | 'ticket_reply'
  | 'ticket_closed'
  | 'stock_low';

export interface AppNotification {
  id: string;
  recipientScope: 'buyer' | 'admin';
  type: NotificationType;
  title: string;
  message: string;
  linkUrl: string | null;
  referenceId: string | null;
  isRead: boolean;
  createdAt: number;
}

export interface NotificationCounts {
  unreadCount: number;
  activeOrderCount: number;
  openTicketCount: number;
}

interface Props {
  scope: 'buyer' | 'admin';
  enabled?: boolean;
  refreshTrigger?: number;
  onCountsChange?: (counts: NotificationCounts) => void;
  onNewNotification?: (item: AppNotification) => void;
}

function formatRelativeTime(unixSec: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return 'Baru saja';
  if (diff < 3600) return `${Math.floor(diff / 60)} mnt lalu`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} jam lalu`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} hari lalu`;
  return new Date(unixSec * 1000).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
  });
}

function formatBadgeCount(n: number): string {
  return n > 99 ? '99+' : String(n);
}

function NotificationIcon({ type }: { type: NotificationType }) {
  switch (type) {
    case 'order_paid':
      return (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-success/15 text-success">
          <IconCircleCheck size={17} stroke={1.9} aria-hidden="true" />
        </span>
      );
    case 'order_created':
      return (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
          <IconReceipt size={17} stroke={1.85} aria-hidden="true" />
        </span>
      );
    case 'payment_check':
      return (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-warning/20 text-warning-content">
          <IconQrcode size={17} stroke={1.85} aria-hidden="true" />
        </span>
      );
    case 'order_expired':
    case 'order_cancelled':
      return (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-base-300/70 text-base-content/65">
          <IconClockExclamation size={17} stroke={1.85} aria-hidden="true" />
        </span>
      );
    case 'stock_low':
      return (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-error/15 text-error">
          <IconAlertTriangle size={17} stroke={1.85} aria-hidden="true" />
        </span>
      );
    case 'ticket_created':
    case 'ticket_reply':
    case 'ticket_closed':
      return (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-info/15 text-info">
          <IconMessageCircle size={17} stroke={1.85} aria-hidden="true" />
        </span>
      );
    default:
      return (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
          <IconBell size={17} stroke={1.85} aria-hidden="true" />
        </span>
      );
  }
}

function updateAdminSidebarBadge(key: 'pesanan' | 'tiket', count: number) {
  if (typeof document === 'undefined') return;
  const nodes = document.querySelectorAll<HTMLElement>(`[data-admin-badge="${key}"]`);
  for (const el of nodes) {
    if (count > 0) {
      el.textContent = formatBadgeCount(count);
      el.classList.remove('hidden');
    } else {
      el.textContent = '';
      el.classList.add('hidden');
    }
  }
}

export default function NotificationBell({
  scope,
  enabled = true,
  refreshTrigger = 0,
  onCountsChange,
  onNewNotification,
}: Props) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [toasts, setToasts] = useState<AppNotification[]>([]);
  const [portalReady, setPortalReady] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const onCountsChangeRef = useRef(onCountsChange);
  const onNewNotificationRef = useRef(onNewNotification);
  onCountsChangeRef.current = onCountsChange;
  onNewNotificationRef.current = onNewNotification;

  const basePath = scope === 'admin' ? '/api/admin/notifications' : '/api/notifications';

  useEffect(() => {
    setPortalReady(true);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const fetchNotifications = useCallback(
    async (silent = true) => {
      if (!enabled) return;
      if (!silent) setLoading(true);
      try {
        const res = await fetch(basePath, { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          notifications?: AppNotification[];
          unreadCount?: number;
          activeOrderCount?: number;
          openTicketCount?: number;
          pendingOrderCount?: number;
          unreadTicketCount?: number;
        };
        if (!data.ok || !Array.isArray(data.notifications)) return;

        const list = data.notifications;
        const nextUnread = Number(data.unreadCount ?? 0);
        setItems(list);
        setUnreadCount(nextUnread);

        const activeOrderCount =
          scope === 'admin'
            ? Number(data.pendingOrderCount ?? 0)
            : Number(data.activeOrderCount ?? 0);
        const openTicketCount =
          scope === 'admin'
            ? Number(data.unreadTicketCount ?? 0)
            : Number(data.openTicketCount ?? 0);

        onCountsChangeRef.current?.({
          unreadCount: nextUnread,
          activeOrderCount,
          openTicketCount,
        });

        if (scope === 'admin') {
          updateAdminSidebarBadge('pesanan', activeOrderCount);
          updateAdminSidebarBadge('tiket', openTicketCount);
        }

        if (!initializedRef.current) {
          for (const item of list) seenIdsRef.current.add(item.id);
          initializedRef.current = true;
          return;
        }

        // Detect newly arrived unread notifications since previous poll
        const newlyArrived = list.filter((item) => !seenIdsRef.current.has(item.id) && !item.isRead);
        for (const item of list) seenIdsRef.current.add(item.id);

        if (newlyArrived.length > 0) {
          const newest = newlyArrived.slice(0, 2);
          setToasts((prev) => {
            const existingIds = new Set(prev.map((t) => t.id));
            const merged = [...newest.filter((n) => !existingIds.has(n.id)), ...prev];
            return merged.slice(0, 3);
          });
          for (const n of newest) {
            onNewNotificationRef.current?.(n);
            window.setTimeout(() => {
              setToasts((prev) => prev.filter((t) => t.id !== n.id));
            }, 5500);
          }
        }
      } catch {
        // ignore transient network errors
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [enabled, basePath, scope],
  );

  // Initial load + 15s polling + tab focus refresh
  useEffect(() => {
    if (!enabled) return;
    void fetchNotifications(true);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchNotifications(true);
      }
    }, 15000);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchNotifications(true);
      }
    };

    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, fetchNotifications]);

  // Refresh immediately when parent signals a state transition (e.g. checkout, cancel, paid)
  useEffect(() => {
    if (!enabled || refreshTrigger <= 0) return;
    void fetchNotifications(true);
  }, [enabled, refreshTrigger, fetchNotifications]);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!enabled) return null;

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) void fetchNotifications(items.length > 0);
      return next;
    });
  };

  const handleClickItem = async (item: AppNotification) => {
    dismissToast(item.id);
    if (!item.isRead) {
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, isRead: true } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
      try {
        await fetch(`${basePath}/${item.id}/read`, {
          method: 'PATCH',
          credentials: 'same-origin',
        });
      } catch {
        // ignore
      }
    }
    setOpen(false);
    if (item.linkUrl) {
      window.location.href = item.linkUrl;
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || busyAction) return;
    setBusyAction(true);
    try {
      await fetch(`${basePath}/read-all`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
      setUnreadCount(0);
    } finally {
      setBusyAction(false);
    }
  };

  const handleClearRead = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await fetch(`${basePath}/clear-read`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      setItems((prev) => prev.filter((x) => !x.isRead));
    } finally {
      setBusyAction(false);
    }
  };

  const hasReadItems = items.some((x) => x.isRead);

  return (
    <div ref={containerRef} className="relative">
      <span className="tooltip tooltip-bottom" data-tip="Notifikasi">
        <button
          type="button"
          onClick={handleToggle}
          aria-label={unreadCount > 0 ? `Notifikasi (${unreadCount} belum dibaca)` : 'Notifikasi'}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={`btn btn-ghost btn-sm btn-square relative ${open ? 'bg-base-200' : ''}`}
        >
          <IconBell size={18} stroke={1.75} aria-hidden="true" />
          {unreadCount > 0 && (
            <span
              key={unreadCount}
              className="th-pop badge badge-error badge-xs absolute -right-0.5 -top-0.5 min-w-4 px-1 font-bold tabular-nums"
            >
              {formatBadgeCount(unreadCount)}
            </span>
          )}
        </button>
      </span>

      {/* Notification Inbox Popover */}
      {open && (
        <div
          role="dialog"
          aria-label="Pusat Notifikasi"
          className="th-fade-up fixed inset-x-3 top-16 z-50 flex max-h-[76dvh] flex-col overflow-hidden rounded-2xl border border-base-300 bg-base-100 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-base-300 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight">Notifikasi</span>
              {unreadCount > 0 && (
                <span className="badge badge-error badge-soft badge-xs font-semibold tabular-nums">
                  {unreadCount} baru
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleMarkAllRead()}
                  className="btn btn-ghost btn-xs gap-1 text-[11px] font-medium text-primary"
                >
                  <IconChecks size={14} stroke={1.85} aria-hidden="true" />
                  <span>Tandai dibaca</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Tutup notifikasi"
                className="btn btn-ghost btn-xs btn-circle"
              >
                <IconX size={14} stroke={1.85} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* List */}
          <div className="th-sheet-scroll min-h-0 flex-1 overflow-y-auto divide-y divide-base-300/60">
            {loading && items.length === 0 ? (
              <div className="py-10 text-center">
                <span className="loading loading-spinner loading-sm text-primary" />
              </div>
            ) : items.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <div className="mx-auto mb-2.5 flex size-10 items-center justify-center rounded-2xl bg-base-200 text-base-content/45">
                  <IconBell size={20} stroke={1.6} aria-hidden="true" />
                </div>
                <p className="text-xs font-semibold">Belum ada notifikasi</p>
                <p className="mt-1 text-[11px] text-base-content/55">
                  {scope === 'admin'
                    ? 'Pesanan baru, pembayaran, dan tiket bantuan akan muncul di sini.'
                    : 'Pembaruan pesanan, pembayaran, dan balasan admin akan muncul di sini.'}
                </p>
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleClickItem(item)}
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-base-200/70 ${
                    !item.isRead ? 'bg-primary/5' : ''
                  }`}
                >
                  <NotificationIcon type={item.type} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`line-clamp-1 text-xs leading-snug ${
                          !item.isRead ? 'font-bold text-base-content' : 'font-medium text-base-content/80'
                        }`}
                      >
                        {item.title}
                      </span>
                      {!item.isRead && (
                        <span
                          className="mt-1 size-2 shrink-0 rounded-full bg-primary"
                          aria-label="Belum dibaca"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-base-content/65">
                      {item.message}
                    </p>
                    <div className="mt-1 text-[10.5px] text-base-content/45 tabular-nums">
                      {formatRelativeTime(item.createdAt)}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Footer */}
          {items.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-t border-base-300 bg-base-200/35 px-4 py-2">
              <a
                href={scope === 'admin' ? '/admin/pesanan' : '/pesanan'}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                {scope === 'admin' ? 'Buka Kelola Pesanan' : 'Lihat Riwayat Pesanan'}
              </a>
              {hasReadItems && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleClearRead()}
                  className="btn btn-ghost btn-xs h-6 min-h-0 gap-1 px-2 text-[11px] text-base-content/60 hover:text-error"
                >
                  <IconTrash size={12} stroke={1.75} aria-hidden="true" />
                  <span>Hapus yang dibaca</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Live Toast Notifications Portal (only for genuinely new unread alerts) */}
      {portalReady &&
        toasts.length > 0 &&
        createPortal(
          <div
            aria-live="polite"
            className="pointer-events-none fixed right-3 top-18 z-50 flex w-[calc(100vw-1.5rem)] max-w-sm flex-col gap-2 sm:right-5"
          >
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className="th-fade-up pointer-events-auto flex items-start gap-3 rounded-2xl border border-base-300 bg-base-100/95 p-3.5 shadow-lg backdrop-blur-md"
              >
                <button
                  type="button"
                  onClick={() => void handleClickItem(toast)}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left"
                >
                  <NotificationIcon type={toast.type} />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-1 text-xs font-bold">{toast.title}</div>
                    <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-base-content/65">
                      {toast.message}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Tutup pemberitahuan"
                  className="btn btn-ghost btn-xs btn-circle shrink-0 opacity-60 hover:opacity-100"
                >
                  <IconX size={13} stroke={1.85} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
