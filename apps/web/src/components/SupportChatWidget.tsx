import {
  IconArrowLeft,
  IconCheck,
  IconMessageCircle,
  IconPhotoPlus,
  IconPlus,
  IconSend,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { compressTicketImage } from '../lib/ticketImage';
import type { SessionUser } from '../types';
import BottomSheetModal from './BottomSheetModal';

interface SupportTicket {
  id: string;
  ticketCode: string;
  subject: string;
  category: 'pembayaran' | 'produk' | 'lainnya';
  invoiceCode: string | null;
  status: 'open' | 'closed';
  lastMessagePreview: string;
  lastMessageAt: number;
  unreadByUser: number;
  createdAt: number;
}

interface SupportMessage {
  id: string;
  ticketId: string;
  senderRole: 'user' | 'admin';
  senderName: string;
  message: string;
  imageUrl?: string | null;
  createdAt: number;
}

interface OrderSummary {
  id: string;
  invoiceCode: string;
  status: string;
  totalAmount: number;
}

interface Props {
  user: SessionUser | null;
  cartCount: number;
  orders: OrderSummary[];
  onEnsureOrders: () => void;
  onRequireLogin: () => void;
  prefillRequest?: {
    key: number;
    subject: string;
    category?: 'pembayaran' | 'produk' | 'lainnya';
    invoiceCode?: string;
  } | null;
  openTicketRequest?: {
    key: number;
    ticketId?: string;
  } | null;
  bottomOffsetClass?: string;
}

const CATEGORY_LABELS: Record<SupportTicket['category'], string> = {
  pembayaran: 'Pembayaran',
  produk: 'Produk',
  lainnya: 'Lainnya',
};

function formatTime(ts: number) {
  const d = new Date(ts * 1000);
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function SupportChatWidget({
  user,
  cartCount,
  orders,
  onEnsureOrders,
  onRequireLogin,
  prefillRequest,
  openTicketRequest,
  bottomOffsetClass,
}: Props) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'list' | 'create' | 'chat'>('list');

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [totalUnread, setTotalUnread] = useState(0);
  const [loadingTickets, setLoadingTickets] = useState(false);

  // Active chat state
  const [activeTicket, setActiveTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [replyInput, setReplyInput] = useState('');
  const [replyImage, setReplyImage] = useState<string | null>(null);
  const [compressingReplyImg, setCompressingReplyImg] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [closingTicket, setClosingTicket] = useState(false);

  // Create ticket form state
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<'pembayaran' | 'produk' | 'lainnya'>('pembayaran');
  const [invoiceCode, setInvoiceCode] = useState('');
  const [initialMessage, setInitialMessage] = useState('');
  const [createImage, setCreateImage] = useState<string | null>(null);
  const [compressingCreateImg, setCompressingCreateImg] = useState(false);
  const [creating, setCreating] = useState(false);

  // Fullscreen image viewer
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const [error, setError] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);
  const createFileInputRef = useRef<HTMLInputElement | null>(null);
  const prevMsgCountRef = useRef(0);
  const lastPrefillKeyRef = useRef<number | null>(null);
  const lastOpenTicketKeyRef = useRef<number | null>(null);

  const fetchTickets = useCallback(
    async (silent = false) => {
      if (!user) return;
      if (!silent) setLoadingTickets(true);
      try {
        const res = await fetch('/api/tickets', { credentials: 'same-origin' });
        const data = (await res.json()) as {
          ok?: boolean;
          tickets?: SupportTicket[];
          totalUnread?: number;
        };
        if (res.ok && data.ok && data.tickets) {
          setTickets(data.tickets);
          setTotalUnread(data.totalUnread ?? 0);
        }
      } finally {
        if (!silent) setLoadingTickets(false);
      }
    },
    [user],
  );

  const fetchMessages = useCallback(async (ticketId: string, silent = false) => {
    if (!silent) setLoadingMessages(true);
    try {
      const res = await fetch(`/api/tickets/${ticketId}/messages`, {
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        ticket?: SupportTicket;
        messages?: SupportMessage[];
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        if (!silent) setError(data.error?.message ?? 'Gagal memuat percakapan.');
        return;
      }
      if (data.ticket) {
        setActiveTicket(data.ticket);
        setTickets((prev) =>
          prev.map((t) => (t.id === data.ticket!.id ? { ...data.ticket!, unreadByUser: 0 } : t)),
        );
      }
      if (data.messages) {
        setMessages(data.messages);
      }
    } finally {
      if (!silent) setLoadingMessages(false);
    }
  }, []);

  // Poll unread ticket count periodically for logged-in buyer
  useEffect(() => {
    if (!user) {
      setTickets([]);
      setTotalUnread(0);
      return;
    }
    void fetchTickets(true);
    const interval = window.setInterval(() => {
      void fetchTickets(true);
    }, 20000);
    return () => window.clearInterval(interval);
  }, [user, fetchTickets]);

  // Poll active ticket messages every 4s while chat view is open
  useEffect(() => {
    if (!open || view !== 'chat' || !activeTicket) return;
    const ticketId = activeTicket.id;
    const interval = window.setInterval(() => {
      void fetchMessages(ticketId, true);
    }, 4000);
    return () => window.clearInterval(interval);
  }, [open, view, activeTicket?.id, fetchMessages]);

  // Auto-scroll to newest chat bubble when messages grow
  useEffect(() => {
    if (view !== 'chat') {
      prevMsgCountRef.current = 0;
      return;
    }
    if (messages.length > prevMsgCountRef.current) {
      chatEndRef.current?.scrollIntoView({
        behavior: prevMsgCountRef.current === 0 ? 'auto' : 'smooth',
      });
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length, view]);

  const handleOpenWidget = () => {
    if (!user) {
      onRequireLogin();
      return;
    }
    setError('');
    setView('list');
    setActiveTicket(null);
    setOpen(true);
    void fetchTickets(false);
  };

  const openTicketChat = (ticket: SupportTicket) => {
    setError('');
    setActiveTicket(ticket);
    setMessages([]);
    setReplyInput('');
    setReplyImage(null);
    setView('chat');
    if (ticket.unreadByUser > 0) {
      setTotalUnread((prev) => Math.max(0, prev - ticket.unreadByUser));
    }
    void fetchMessages(ticket.id, false);
  };

  const openCreateForm = () => {
    setError('');
    setSubject('');
    setCategory('pembayaran');
    setInvoiceCode('');
    setInitialMessage('');
    setCreateImage(null);
    setView('create');
    onEnsureOrders();
  };

  const processImageFile = async (file: File, target: 'create' | 'reply') => {
    setError('');
    if (target === 'create') setCompressingCreateImg(true);
    else setCompressingReplyImg(true);

    try {
      const dataUrl = await compressTicketImage(file);
      if (target === 'create') setCreateImage(dataUrl);
      else setReplyImage(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      if (target === 'create') setCompressingCreateImg(false);
      else setCompressingReplyImg(false);
    }
  };

  const handlePasteImage = (
    e: React.ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    target: 'create' | 'reply',
  ) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void processImageFile(file, target);
          return;
        }
      }
    }
  };

  const handleCreateTicket = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (!initialMessage.trim() && !createImage) {
      setError('Tulis pesan atau lampirkan gambar terlebih dahulu.');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const res = await fetch('/api/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          subject: subject.trim(),
          category,
          invoiceCode: invoiceCode.trim() || null,
          message: initialMessage.trim(),
          imageUrl: createImage,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        ticket?: SupportTicket;
        message?: SupportMessage;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.ticket) {
        throw new Error(data.error?.message ?? 'Gagal membuat tiket.');
      }
      setTickets((prev) => [data.ticket!, ...prev]);
      setActiveTicket(data.ticket);
      setMessages(data.message ? [data.message] : []);
      setReplyInput('');
      setReplyImage(null);
      setCreateImage(null);
      setView('chat');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat tiket.');
    } finally {
      setCreating(false);
    }
  };

  const handleSendReply = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    const text = replyInput.trim();
    if (!activeTicket || (!text && !replyImage)) return;
    setSendingReply(true);
    setError('');
    try {
      const res = await fetch(`/api/tickets/${activeTicket.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ message: text, imageUrl: replyImage }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: SupportMessage;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.message) {
        throw new Error(data.error?.message ?? 'Gagal mengirim pesan.');
      }
      const preview = replyImage
        ? (text ? `[Gambar] ${text}` : '[Gambar]').slice(0, 120)
        : text.slice(0, 120);
      setReplyInput('');
      setReplyImage(null);
      setMessages((prev) => [...prev, data.message!]);
      setTickets((prev) =>
        prev.map((t) =>
          t.id === activeTicket.id
            ? { ...t, lastMessagePreview: preview, lastMessageAt: data.message!.createdAt }
            : t,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim pesan.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleCloseTicket = async () => {
    if (!activeTicket) return;
    if (!window.confirm('Tandai tiket ini sudah selesai?')) return;
    setClosingTicket(true);
    setError('');
    try {
      const res = await fetch(`/api/tickets/${activeTicket.id}/close`, {
        method: 'PATCH',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        ticket?: SupportTicket;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.ticket) {
        throw new Error(data.error?.message ?? 'Gagal menutup tiket.');
      }
      setActiveTicket(data.ticket);
      setTickets((prev) => prev.map((t) => (t.id === data.ticket!.id ? data.ticket! : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menutup tiket.');
    } finally {
      setClosingTicket(false);
    }
  };

  // Handle external prefill trigger (e.g., "Tanya Admin" from product detail or orders page)
  useEffect(() => {
    if (!prefillRequest || prefillRequest.key === lastPrefillKeyRef.current) return;
    lastPrefillKeyRef.current = prefillRequest.key;
    if (!user) {
      onRequireLogin();
      return;
    }
    setError('');
    setSubject(prefillRequest.subject.slice(0, 120));
    setCategory(prefillRequest.category ?? 'produk');
    setInvoiceCode(prefillRequest.invoiceCode ?? '');
    setInitialMessage('');
    setCreateImage(null);
    setActiveTicket(null);
    setView('create');
    setOpen(true);
    onEnsureOrders();
    void fetchTickets(true);
  }, [prefillRequest, user, onRequireLogin, onEnsureOrders, fetchTickets]);

  // Handle external request to open a specific ticket thread or the ticket list
  useEffect(() => {
    if (!openTicketRequest || openTicketRequest.key === lastOpenTicketKeyRef.current) return;
    lastOpenTicketKeyRef.current = openTicketRequest.key;
    if (!user) {
      onRequireLogin();
      return;
    }
    setError('');
    setOpen(true);
    if (openTicketRequest.ticketId) {
      setMessages([]);
      setReplyInput('');
      setReplyImage(null);
      setView('chat');
      void fetchMessages(openTicketRequest.ticketId, false);
      void fetchTickets(true);
    } else {
      setActiveTicket(null);
      setView('list');
      void fetchTickets(false);
    }
  }, [openTicketRequest, user, onRequireLogin, fetchMessages, fetchTickets]);

  const modalTitle =
    view === 'create'
      ? 'Buat Tiket Bantuan'
      : view === 'chat' && activeTicket
        ? activeTicket.subject
        : 'Bantuan Admin';

  const modalSubtitle =
    view === 'chat' && activeTicket
      ? `${activeTicket.ticketCode} · ${CATEGORY_LABELS[activeTicket.category]}${
          activeTicket.invoiceCode ? ` · ${activeTicket.invoiceCode}` : ''
        }`
      : view === 'list'
        ? `${tickets.filter((t) => t.status === 'open').length} tiket terbuka`
        : undefined;

  return (
    <>
      {/* Floating Support Chat Button (automatically lifts above floating cart bar) */}
      <div
        className={`fixed right-4 z-30 transition-all duration-200 sm:right-6 ${
          bottomOffsetClass ?? (cartCount > 0 ? 'bottom-22' : 'bottom-5')
        }`}
      >
        <span className="tooltip tooltip-left" data-tip="Bantuan Admin">
          <button
            type="button"
            onClick={handleOpenWidget}
            aria-label="Buka chat bantuan admin"
            className="btn btn-primary btn-circle relative size-12 shadow-lg sm:size-13"
          >
            <IconMessageCircle size={23} stroke={1.85} aria-hidden="true" />
            {totalUnread > 0 && (
              <span className="badge badge-error badge-xs absolute -right-0.5 -top-0.5 min-w-5 font-bold tabular-nums shadow-xs">
                {totalUnread > 9 ? '9+' : totalUnread}
              </span>
            )}
          </button>
        </span>
      </div>

      {/* Support Tickets & Chat Modal */}
      <BottomSheetModal
        open={open}
        onClose={() => setOpen(false)}
        title={modalTitle}
        subtitle={modalSubtitle}
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconMessageCircle size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="lg"
        closeLabel="Tutup bantuan"
        footer={
          view === 'list' ? (
            <button
              type="button"
              onClick={openCreateForm}
              className="btn btn-primary h-11 w-full gap-1.5 text-sm font-semibold"
            >
              <IconPlus size={18} stroke={1.85} aria-hidden="true" />
              <span>Buat Tiket Baru</span>
            </button>
          ) : view === 'create' ? (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setView('list');
                }}
                className="btn btn-ghost h-10 px-4 text-sm"
              >
                Batal
              </button>
              <button
                type="submit"
                form="buyer-create-ticket-form"
                disabled={creating || compressingCreateImg}
                className="btn btn-primary h-10 gap-1.5 px-5 text-sm font-semibold"
              >
                <IconSend size={16} stroke={1.85} aria-hidden="true" />
                <span>{creating ? 'Mengirim...' : 'Kirim Tiket'}</span>
              </button>
            </div>
          ) : view === 'chat' && activeTicket ? (
            activeTicket.status === 'open' ? (
              <div className="space-y-2">
                {replyImage && (
                  <div className="flex items-center gap-2.5 rounded-xl border border-base-300 bg-base-200/70 p-2">
                    <img
                      src={replyImage}
                      alt="Lampiran gambar"
                      className="size-12 shrink-0 rounded-lg border border-base-300 object-cover"
                    />
                    <span className="flex-1 truncate text-xs font-medium text-base-content/75">
                      Gambar siap dikirim
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyImage(null)}
                      aria-label="Hapus lampiran gambar"
                      className="btn btn-ghost btn-square h-8 w-8 text-error"
                    >
                      <IconX size={16} stroke={1.9} aria-hidden="true" />
                    </button>
                  </div>
                )}

                <form onSubmit={handleSendReply} className="flex items-center gap-2">
                  <input
                    ref={replyFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void processImageFile(file, 'reply');
                    }}
                  />
                  <button
                    type="button"
                    disabled={compressingReplyImg || sendingReply}
                    onClick={() => replyFileInputRef.current?.click()}
                    aria-label="Lampirkan gambar"
                    title="Kirim gambar"
                    className="btn btn-ghost btn-square h-10 w-10 shrink-0 border border-base-300 text-base-content/80"
                  >
                    {compressingReplyImg ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <IconPhotoPlus size={19} stroke={1.8} aria-hidden="true" />
                    )}
                  </button>
                  <input
                    type="text"
                    value={replyInput}
                    onChange={(e) => setReplyInput(e.target.value)}
                    onPaste={(e) => handlePasteImage(e, 'reply')}
                    placeholder={replyImage ? 'Tambah keterangan (opsional)...' : 'Tulis balasan atau tempel gambar...'}
                    maxLength={2000}
                    className="input h-10 flex-1 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={sendingReply || compressingReplyImg || (!replyInput.trim() && !replyImage)}
                    aria-label="Kirim pesan"
                    className="btn btn-primary btn-square h-10 w-10 shrink-0"
                  >
                    {sendingReply ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <IconSend size={18} stroke={1.85} aria-hidden="true" />
                    )}
                  </button>
                </form>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-base-content/60">Tiket ini sudah selesai.</span>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="btn btn-primary btn-sm gap-1.5"
                >
                  <IconPlus size={15} stroke={1.85} aria-hidden="true" />
                  <span>Buat Tiket Baru</span>
                </button>
              </div>
            )
          ) : undefined
        }
      >
        {error && <div className="alert alert-error mb-3 py-2 text-xs">{error}</div>}

        {/* VIEW 1: Ticket List */}
        {view === 'list' && (
          <div className="space-y-2.5">
            {loadingTickets ? (
              <div className="py-10 text-center">
                <span className="loading loading-spinner loading-md text-primary" />
              </div>
            ) : tickets.length === 0 ? (
              <div className="rounded-box border border-dashed border-base-300 bg-base-200/40 px-4 py-10 text-center">
                <p className="text-sm font-semibold">Belum ada tiket</p>
                <p className="mt-1 text-xs text-base-content/60">
                  Buat tiket baru untuk menghubungi admin.
                </p>
              </div>
            ) : (
              tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => openTicketChat(t)}
                  className="flex w-full items-start justify-between gap-3 rounded-box border border-base-300 bg-base-100 p-3.5 text-left transition-colors hover:border-primary/40 hover:bg-base-200/40"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-bold text-primary">
                        {t.ticketCode}
                      </span>
                      <span
                        className={`badge badge-xs ${
                          t.status === 'open' ? 'badge-success badge-soft' : 'badge-ghost'
                        }`}
                      >
                        {t.status === 'open' ? 'Terbuka' : 'Selesai'}
                      </span>
                      <span className="badge badge-outline badge-xs border-base-300">
                        {CATEGORY_LABELS[t.category]}
                      </span>
                    </div>
                    <div className="truncate text-sm font-semibold">{t.subject}</div>
                    {t.lastMessagePreview && (
                      <p className="truncate text-xs text-base-content/60">
                        {t.lastMessagePreview}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className="text-[11px] text-base-content/50">
                      {formatTime(t.lastMessageAt)}
                    </span>
                    {t.unreadByUser > 0 && (
                      <span className="badge badge-primary badge-xs font-bold tabular-nums">
                        {t.unreadByUser}
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {/* VIEW 2: Create New Ticket */}
        {view === 'create' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => {
                setError('');
                setView('list');
              }}
              className="btn btn-ghost btn-xs -ml-2 gap-1 text-base-content/70"
            >
              <IconArrowLeft size={14} stroke={1.75} aria-hidden="true" />
              <span>Kembali ke Daftar Tiket</span>
            </button>

            <form id="buyer-create-ticket-form" onSubmit={handleCreateTicket} className="space-y-3">
              <label className="form-control block">
                <span className="label-text text-xs font-semibold">Subjek</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={120}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Contoh: Pembayaran QRIS belum masuk"
                  className="input mt-1 h-10 w-full text-sm"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="form-control">
                  <span className="label-text text-xs font-semibold">Kategori</span>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as 'pembayaran' | 'produk' | 'lainnya')
                    }
                    className="select mt-1 h-10 w-full text-sm"
                  >
                    <option value="pembayaran">Pembayaran</option>
                    <option value="produk">Produk</option>
                    <option value="lainnya">Lainnya</option>
                  </select>
                </label>

                <label className="form-control">
                  <span className="label-text text-xs font-semibold">Pesanan / Invoice (opsional)</span>
                  <select
                    value={invoiceCode}
                    onChange={(e) => setInvoiceCode(e.target.value)}
                    className="select mt-1 h-10 w-full text-sm"
                  >
                    <option value="">Tidak terkait pesanan</option>
                    {orders.map((ord) => (
                      <option key={ord.id} value={ord.invoiceCode}>
                        {ord.invoiceCode} — Rp {ord.totalAmount.toLocaleString('id-ID')}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="form-control block">
                <span className="label-text text-xs font-semibold">Pesan</span>
                <textarea
                  rows={4}
                  required={!createImage}
                  maxLength={2000}
                  value={initialMessage}
                  onChange={(e) => setInitialMessage(e.target.value)}
                  onPaste={(e) => handlePasteImage(e, 'create')}
                  placeholder="Tuliskan pertanyaan atau kendala Anda..."
                  className="textarea mt-1 w-full text-sm"
                />
              </label>

              {/* Optional Image Attachment on Create */}
              <div>
                <input
                  ref={createFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void processImageFile(file, 'create');
                  }}
                />
                {createImage ? (
                  <div className="flex items-center gap-3 rounded-xl border border-base-300 bg-base-200/60 p-2.5">
                    <img
                      src={createImage}
                      alt="Pratinjau lampiran"
                      className="size-16 shrink-0 rounded-lg border border-base-300 object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold">Lampiran gambar siap</div>
                      <div className="text-[11px] text-base-content/60">
                        Otomatis dikompres agar cepat terkirim
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCreateImage(null)}
                      aria-label="Hapus lampiran"
                      className="btn btn-ghost btn-square h-9 w-9 text-error"
                    >
                      <IconX size={17} stroke={1.9} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={compressingCreateImg}
                    onClick={() => createFileInputRef.current?.click()}
                    className="btn btn-outline h-10 w-full gap-2 border-dashed border-base-300 text-xs font-semibold text-base-content/75"
                  >
                    {compressingCreateImg ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <IconPhotoPlus size={18} stroke={1.8} aria-hidden="true" />
                    )}
                    <span>
                      {compressingCreateImg
                        ? 'Memproses gambar...'
                        : 'Lampirkan Screenshot / Bukti Bayar (opsional)'}
                    </span>
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        {/* VIEW 3: Chat Room */}
        {view === 'chat' && activeTicket && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-300/70 pb-2.5">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setActiveTicket(null);
                  setReplyImage(null);
                  setView('list');
                  void fetchTickets(true);
                }}
                className="btn btn-ghost btn-xs -ml-2 gap-1 text-base-content/75"
              >
                <IconArrowLeft size={14} stroke={1.75} aria-hidden="true" />
                <span>Daftar Tiket</span>
              </button>

              <div className="flex items-center gap-1.5">
                <span
                  className={`badge badge-xs ${
                    activeTicket.status === 'open' ? 'badge-success badge-soft' : 'badge-ghost'
                  }`}
                >
                  {activeTicket.status === 'open' ? 'Terbuka' : 'Selesai'}
                </span>
                {activeTicket.status === 'open' && (
                  <button
                    type="button"
                    disabled={closingTicket}
                    onClick={() => void handleCloseTicket()}
                    className="btn btn-ghost btn-xs gap-1 text-base-content/75 hover:text-success"
                  >
                    <IconCheck size={14} stroke={1.75} aria-hidden="true" />
                    <span>Tutup Tiket</span>
                  </button>
                )}
              </div>
            </div>

            {loadingMessages ? (
              <div className="py-10 text-center">
                <span className="loading loading-spinner loading-md text-primary" />
              </div>
            ) : messages.length === 0 ? (
              <p className="py-10 text-center text-xs text-base-content/60">Belum ada pesan.</p>
            ) : (
              <div className="space-y-2">
                {messages.map((m) => {
                  const isMine = m.senderRole === 'user';
                  return (
                    <div key={m.id} className={`chat ${isMine ? 'chat-end' : 'chat-start'}`}>
                      <div className="chat-header mb-0.5 text-[11px] text-base-content/55">
                        {isMine ? 'Anda' : 'Admin'}
                        <time className="ml-1.5 opacity-75">{formatTime(m.createdAt)}</time>
                      </div>
                      <div
                        className={`chat-bubble max-w-[85%] space-y-2 whitespace-pre-wrap break-words text-xs leading-relaxed ${
                          isMine
                            ? 'chat-bubble-primary'
                            : 'bg-base-200 text-base-content'
                        }`}
                      >
                        {m.imageUrl && (
                          <button
                            type="button"
                            onClick={() => setLightboxImage(m.imageUrl ?? null)}
                            aria-label="Perbesar gambar"
                            className="block overflow-hidden rounded-lg focus:outline-none"
                          >
                            <img
                              src={m.imageUrl}
                              alt="Lampiran chat"
                              loading="lazy"
                              className="max-h-56 w-auto max-w-full cursor-zoom-in rounded-lg object-cover"
                            />
                          </button>
                        )}
                        {m.message && <div>{m.message}</div>}
                      </div>
                    </div>
                  );
                })}
                <div ref={chatEndRef} />
              </div>
            )}
          </div>
        )}
      </BottomSheetModal>

      {/* Fullscreen Image Lightbox */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau gambar"
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Tutup pratinjau gambar"
            className="btn btn-circle btn-sm fixed right-4 top-4 border-none bg-base-100/90 text-base-content shadow-lg"
          >
            <IconX size={18} stroke={2} aria-hidden="true" />
          </button>
          <img
            src={lightboxImage}
            alt="Lampiran gambar ukuran penuh"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85dvh] max-w-full rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}
    </>
  );
}
