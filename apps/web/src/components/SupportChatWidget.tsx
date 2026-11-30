import {
  IconArrowLeft,
  IconCheck,
  IconMessageCircle,
  IconPlus,
  IconSend,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [sendingReply, setSendingReply] = useState(false);
  const [closingTicket, setClosingTicket] = useState(false);

  // Create ticket form state
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<'pembayaran' | 'produk' | 'lainnya'>('pembayaran');
  const [invoiceCode, setInvoiceCode] = useState('');
  const [initialMessage, setInitialMessage] = useState('');
  const [creating, setCreating] = useState(false);

  const [error, setError] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);
  const lastPrefillKeyRef = useRef<number | null>(null);
  const lastOpenTicketKeyRef = useRef<number | null>(null);

  const fetchTickets = useCallback(async (silent = false) => {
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
  }, [user]);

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
      chatEndRef.current?.scrollIntoView({ behavior: prevMsgCountRef.current === 0 ? 'auto' : 'smooth' });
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
    setView('create');
    onEnsureOrders();
  };

  const handleCreateTicket = async (e: React.SyntheticEvent) => {
    e.preventDefault();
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
      setView('chat');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat tiket.');
    } finally {
      setCreating(false);
    }
  };

  const handleSendReply = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyInput.trim()) return;
    const text = replyInput.trim();
    setSendingReply(true);
    setError('');
    try {
      const res = await fetch(`/api/tickets/${activeTicket.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ message: text }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: SupportMessage;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.message) {
        throw new Error(data.error?.message ?? 'Gagal mengirim pesan.');
      }
      setReplyInput('');
      setMessages((prev) => [...prev, data.message!]);
      setTickets((prev) =>
        prev.map((t) =>
          t.id === activeTicket.id
            ? { ...t, lastMessagePreview: text.slice(0, 120), lastMessageAt: data.message!.createdAt }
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
              className="btn btn-primary w-full gap-1.5"
            >
              <IconPlus size={17} stroke={1.75} aria-hidden="true" />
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
                className="btn btn-ghost btn-sm"
              >
                Batal
              </button>
              <button
                type="submit"
                form="buyer-create-ticket-form"
                disabled={creating}
                className="btn btn-primary btn-sm gap-1.5"
              >
                <IconSend size={15} stroke={1.75} aria-hidden="true" />
                <span>{creating ? 'Mengirim...' : 'Kirim Tiket'}</span>
              </button>
            </div>
          ) : view === 'chat' && activeTicket ? (
            activeTicket.status === 'open' ? (
              <form onSubmit={handleSendReply} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyInput}
                  onChange={(e) => setReplyInput(e.target.value)}
                  placeholder="Tulis balasan..."
                  maxLength={2000}
                  className="input input-sm flex-1"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyInput.trim()}
                  aria-label="Kirim pesan"
                  className="btn btn-primary btn-sm btn-square shrink-0"
                >
                  <IconSend size={16} stroke={1.75} aria-hidden="true" />
                </button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-base-content/60">Tiket ini sudah selesai.</span>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="btn btn-primary btn-xs gap-1"
                >
                  <IconPlus size={14} stroke={1.75} aria-hidden="true" />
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
                  className="input input-sm mt-1 w-full"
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
                    className="select select-sm mt-1 w-full"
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
                    className="select select-sm mt-1 w-full"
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
                  required
                  maxLength={2000}
                  value={initialMessage}
                  onChange={(e) => setInitialMessage(e.target.value)}
                  placeholder="Tuliskan pertanyaan atau kendala Anda..."
                  className="textarea textarea-sm mt-1 w-full"
                />
              </label>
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
              <div className="space-y-1.5">
                {messages.map((m) => {
                  const isMine = m.senderRole === 'user';
                  return (
                    <div key={m.id} className={`chat ${isMine ? 'chat-end' : 'chat-start'}`}>
                      <div className="chat-header mb-0.5 text-[11px] text-base-content/55">
                        {isMine ? 'Anda' : 'Admin'}
                        <time className="ml-1.5 opacity-75">{formatTime(m.createdAt)}</time>
                      </div>
                      <div
                        className={`chat-bubble max-w-[85%] whitespace-pre-wrap break-words text-xs leading-relaxed ${
                          isMine
                            ? 'chat-bubble-primary'
                            : 'bg-base-200 text-base-content'
                        }`}
                      >
                        {m.message}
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
    </>
  );
}
