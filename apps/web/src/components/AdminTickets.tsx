import {
  IconArrowLeft,
  IconCheck,
  IconMessageCircle,
  IconPhotoPlus,
  IconRefresh,
  IconRotateClockwise,
  IconSearch,
  IconSend,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compressTicketImage } from '../lib/ticketImage';

interface AdminTicket {
  id: string;
  ticketCode: string;
  userId: string;
  userEmail: string;
  userName: string;
  subject: string;
  category: 'pembayaran' | 'produk' | 'lainnya';
  invoiceCode: string | null;
  status: 'open' | 'closed';
  lastMessagePreview: string;
  lastMessageAt: number;
  unreadByUser: number;
  unreadByAdmin: number;
  createdAt: number;
}

interface TicketMessage {
  id: string;
  ticketId: string;
  senderRole: 'user' | 'admin';
  senderName: string;
  senderEmail: string;
  message: string;
  imageUrl?: string | null;
  createdAt: number;
}

const CATEGORY_LABELS: Record<AdminTicket['category'], string> = {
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

export default function AdminTickets() {
  const [tickets, setTickets] = useState<AdminTicket[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'open' | 'closed' | 'all'>('open');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedTicket, setSelectedTicket] = useState<AdminTicket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [replyInput, setReplyInput] = useState('');
  const [replyImage, setReplyImage] = useState<string | null>(null);
  const [compressingImg, setCompressingImg] = useState(false);
  const [sending, setSending] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [error, setError] = useState('');

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prevMsgCountRef = useRef(0);

  const loadTickets = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const qs = statusFilter === 'all' ? '' : `?status=${encodeURIComponent(statusFilter)}`;
        const res = await fetch(`/api/admin/tickets${qs}`, { credentials: 'same-origin' });
        const data = (await res.json()) as {
          ok?: boolean;
          tickets?: AdminTicket[];
          openCount?: number;
          error?: { message?: string };
        };
        if (!res.ok || !data.ok) {
          if (!silent) setError(data.error?.message ?? 'Gagal memuat daftar tiket.');
          return;
        }
        setTickets(data.tickets ?? []);
        setOpenCount(data.openCount ?? 0);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [statusFilter],
  );

  const loadMessages = useCallback(async (ticketId: string, silent = false) => {
    if (!silent) setLoadingMessages(true);
    try {
      const res = await fetch(`/api/admin/tickets/${ticketId}/messages`, {
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        ticket?: AdminTicket;
        messages?: TicketMessage[];
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        if (!silent) setError(data.error?.message ?? 'Gagal memuat pesan.');
        return;
      }
      if (data.ticket) {
        setSelectedTicket(data.ticket);
        setTickets((prev) =>
          prev.map((t) => (t.id === data.ticket!.id ? { ...data.ticket!, unreadByAdmin: 0 } : t)),
        );
      }
      if (data.messages) {
        setMessages(data.messages);
      }
    } finally {
      if (!silent) setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    void loadTickets(false);
    const interval = window.setInterval(() => {
      void loadTickets(true);
    }, 8000);
    return () => window.clearInterval(interval);
  }, [loadTickets]);

  useEffect(() => {
    if (!selectedTicket) return;
    const ticketId = selectedTicket.id;
    const interval = window.setInterval(() => {
      void loadMessages(ticketId, true);
    }, 4000);
    return () => window.clearInterval(interval);
  }, [selectedTicket?.id, loadMessages]);

  useEffect(() => {
    if (!selectedTicket) {
      prevMsgCountRef.current = 0;
      return;
    }
    if (messages.length > prevMsgCountRef.current) {
      chatEndRef.current?.scrollIntoView({
        behavior: prevMsgCountRef.current === 0 ? 'auto' : 'smooth',
      });
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length, selectedTicket?.id]);

  const handleSelectTicket = (t: AdminTicket) => {
    setError('');
    setSelectedTicket(t);
    setMessages([]);
    setReplyInput('');
    setReplyImage(null);
    prevMsgCountRef.current = 0;
    void loadMessages(t.id, false);
  };

  const processImageFile = async (file: File) => {
    setError('');
    setCompressingImg(true);
    try {
      const dataUrl = await compressTicketImage(file);
      setReplyImage(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      setCompressingImg(false);
    }
  };

  const handlePasteImage = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void processImageFile(file);
          return;
        }
      }
    }
  };

  const handleSendReply = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    const text = replyInput.trim();
    if (!selectedTicket || (!text && !replyImage)) return;
    setSending(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/tickets/${selectedTicket.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ message: text, imageUrl: replyImage }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: TicketMessage;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.message) {
        throw new Error(data.error?.message ?? 'Gagal mengirim balasan.');
      }
      const preview = replyImage
        ? (text ? `[Gambar] ${text}` : '[Gambar]').slice(0, 120)
        : text.slice(0, 120);
      setReplyInput('');
      setReplyImage(null);
      setMessages((prev) => [...prev, data.message!]);
      setTickets((prev) =>
        prev.map((t) =>
          t.id === selectedTicket.id
            ? {
                ...t,
                lastMessagePreview: preview,
                lastMessageAt: data.message!.createdAt,
                unreadByAdmin: 0,
              }
            : t,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim balasan.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleStatus = async (nextStatus: 'open' | 'closed') => {
    if (!selectedTicket) return;
    setUpdatingStatus(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/tickets/${selectedTicket.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        ticket?: AdminTicket;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.ticket) {
        throw new Error(data.error?.message ?? 'Gagal mengubah status tiket.');
      }
      setSelectedTicket(data.ticket);
      await loadTickets(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status tiket.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const filteredTickets = useMemo(() => {
    const tokens = searchQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return tickets;
    return tickets.filter((t) => {
      const hay = `${t.ticketCode} ${t.subject} ${t.userName} ${t.userEmail} ${t.invoiceCode ?? ''} ${t.category}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [tickets, searchQuery]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Tiket Bantuan</h1>
          {openCount > 0 && (
            <span className="badge badge-primary badge-soft badge-sm font-semibold tabular-nums">
              {openCount} terbuka
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadTickets(false)}
          className="btn btn-ghost btn-sm gap-1.5 border border-base-300 bg-base-100"
        >
          <IconRefresh size={15} stroke={1.75} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          <span>Muat Ulang</span>
        </button>
      </div>

      {error && <div className="alert alert-error py-2 text-xs">{error}</div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Ticket List */}
        <div
          className={`flex flex-col rounded-box border border-base-300 bg-base-100 lg:col-span-5 xl:col-span-4 ${
            selectedTicket ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="space-y-2.5 border-b border-base-300/80 p-3.5">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { key: 'open', label: 'Terbuka' },
                  { key: 'closed', label: 'Selesai' },
                  { key: 'all', label: 'Semua' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`btn btn-xs rounded-full ${
                    statusFilter === tab.key
                      ? 'btn-primary'
                      : 'btn-ghost border border-base-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <label className="input input-sm flex w-full items-center gap-2 bg-base-100">
              <IconSearch size={14} stroke={1.75} className="shrink-0 opacity-55" aria-hidden="true" />
              <input
                type="text"
                inputMode="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari tiket, nama, email, invoice..."
                className="w-full text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="btn btn-ghost btn-xs btn-circle h-5 min-h-0 w-5 opacity-70"
                >
                  <IconX size={12} stroke={1.75} aria-hidden="true" />
                </button>
              )}
            </label>
          </div>

          <div className="max-h-[65dvh] divide-y divide-base-200 overflow-y-auto">
            {loading ? (
              <div className="py-10 text-center">
                <span className="loading loading-spinner loading-sm text-primary" />
              </div>
            ) : filteredTickets.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-base-content/60">
                Tidak ada tiket pada filter ini.
              </div>
            ) : (
              filteredTickets.map((t) => {
                const isSelected = selectedTicket?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelectTicket(t)}
                    className={`flex w-full items-start justify-between gap-2.5 px-3.5 py-3 text-left transition-colors ${
                      isSelected ? 'bg-primary/10' : 'hover:bg-base-200/60'
                    }`}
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
                      <div className="truncate text-[11px] text-base-content/60">
                        {t.userName} ({t.userEmail})
                      </div>
                      {t.lastMessagePreview && (
                        <p className="truncate text-xs text-base-content/70">
                          {t.lastMessagePreview}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="text-[11px] text-base-content/50">
                        {formatTime(t.lastMessageAt)}
                      </span>
                      {t.unreadByAdmin > 0 && (
                        <span className="badge badge-primary badge-xs font-bold tabular-nums">
                          {t.unreadByAdmin}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Chat Room */}
        <div
          className={`flex min-h-[65dvh] max-h-[75dvh] flex-col overflow-hidden rounded-box border border-base-300 bg-base-100 lg:col-span-7 xl:col-span-8 ${
            selectedTicket ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!selectedTicket ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-base-content/55">
              <IconMessageCircle size={36} stroke={1.5} className="mb-2 opacity-40" aria-hidden="true" />
              <p className="text-sm font-medium">Pilih tiket untuk melihat percakapan</p>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-base-300 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedTicket(null)}
                    aria-label="Kembali ke daftar tiket"
                    className="btn btn-ghost btn-xs btn-square lg:hidden"
                  >
                    <IconArrowLeft size={16} stroke={1.75} aria-hidden="true" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-primary">
                        {selectedTicket.ticketCode}
                      </span>
                      <span className="badge badge-outline badge-xs border-base-300">
                        {CATEGORY_LABELS[selectedTicket.category]}
                      </span>
                      {selectedTicket.invoiceCode && (
                        <span className="badge badge-ghost badge-xs font-mono">
                          {selectedTicket.invoiceCode}
                        </span>
                      )}
                    </div>
                    <h2 className="truncate text-sm font-bold">{selectedTicket.subject}</h2>
                    <div className="truncate text-[11px] text-base-content/60">
                      {selectedTicket.userName} · {selectedTicket.userEmail}
                    </div>
                  </div>
                </div>

                {selectedTicket.status === 'open' ? (
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => void handleToggleStatus('closed')}
                    className="btn btn-outline btn-success btn-xs gap-1"
                  >
                    <IconCheck size={14} stroke={1.75} aria-hidden="true" />
                    <span>Tandai Selesai</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => void handleToggleStatus('open')}
                    className="btn btn-outline btn-xs gap-1"
                  >
                    <IconRotateClockwise size={14} stroke={1.75} aria-hidden="true" />
                    <span>Buka Kembali</span>
                  </button>
                )}
              </div>

              {/* Chat Messages */}
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
                {loadingMessages ? (
                  <div className="py-12 text-center">
                    <span className="loading loading-spinner loading-md text-primary" />
                  </div>
                ) : messages.length === 0 ? (
                  <p className="py-12 text-center text-xs text-base-content/55">Belum ada pesan.</p>
                ) : (
                  messages.map((m) => {
                    const isAdminMsg = m.senderRole === 'admin';
                    return (
                      <div key={m.id} className={`chat ${isAdminMsg ? 'chat-end' : 'chat-start'}`}>
                        <div className="chat-header mb-0.5 text-[11px] text-base-content/55">
                          {isAdminMsg ? 'Admin' : m.senderName}
                          <time className="ml-1.5 opacity-75">{formatTime(m.createdAt)}</time>
                        </div>
                        <div
                          className={`chat-bubble max-w-[85%] space-y-2 whitespace-pre-wrap break-words text-xs leading-relaxed ${
                            isAdminMsg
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
                                className="max-h-60 w-auto max-w-full cursor-zoom-in rounded-lg object-cover"
                              />
                            </button>
                          )}
                          {m.message && <div>{m.message}</div>}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Chat Composer */}
              <div className="shrink-0 space-y-2 border-t border-base-300 bg-base-100 p-3">
                {selectedTicket.status === 'open' ? (
                  <>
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
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void processImageFile(file);
                        }}
                      />
                      <button
                        type="button"
                        disabled={compressingImg || sending}
                        onClick={() => fileInputRef.current?.click()}
                        aria-label="Lampirkan gambar"
                        title="Kirim gambar"
                        className="btn btn-ghost btn-square h-10 w-10 shrink-0 border border-base-300 text-base-content/80"
                      >
                        {compressingImg ? (
                          <span className="loading loading-spinner loading-xs" />
                        ) : (
                          <IconPhotoPlus size={19} stroke={1.8} aria-hidden="true" />
                        )}
                      </button>
                      <input
                        type="text"
                        value={replyInput}
                        onChange={(e) => setReplyInput(e.target.value)}
                        onPaste={handlePasteImage}
                        placeholder={
                          replyImage
                            ? 'Tambah keterangan (opsional)...'
                            : 'Tulis balasan atau tempel gambar...'
                        }
                        maxLength={2000}
                        className="input h-10 flex-1 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={sending || compressingImg || (!replyInput.trim() && !replyImage)}
                        className="btn btn-primary h-10 gap-1.5 px-4 text-sm font-semibold"
                      >
                        {sending ? (
                          <span className="loading loading-spinner loading-xs" />
                        ) : (
                          <IconSend size={17} stroke={1.85} aria-hidden="true" />
                        )}
                        <span className="hidden sm:inline">Kirim</span>
                      </button>
                    </form>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-xs text-base-content/60">
                    <span>Tiket ini sudah ditutup.</span>
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => void handleToggleStatus('open')}
                      className="btn btn-ghost btn-xs text-primary"
                    >
                      Buka Kembali untuk Membalas
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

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
    </div>
  );
}
