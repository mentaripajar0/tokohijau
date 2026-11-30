import { IconCode, IconHistory, IconRefresh, IconSearch } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import BottomSheetModal from './BottomSheetModal';

interface AuditLogEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string | null;
  meta: string | null;
  ipAddress: string | null;
  createdAt: number;
}

type TargetFilter = 'all' | 'product' | 'product_stock' | 'order' | 'coupon' | 'settings';

const TARGET_LABELS: Record<string, { label: string; badgeClass: string }> = {
  product: { label: 'Produk', badgeClass: 'badge-primary badge-soft' },
  product_stock: { label: 'Stok', badgeClass: 'badge-info badge-soft' },
  order: { label: 'Pesanan', badgeClass: 'badge-success badge-soft' },
  coupon: { label: 'Kupon', badgeClass: 'badge-warning badge-soft' },
  settings: { label: 'Pengaturan', badgeClass: 'badge-neutral badge-soft' },
};

function formatTimestamp(ts: number) {
  return new Date(ts * 1000).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatMetaPretty(raw: string | null): string {
  if (!raw) return '{}';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export default function AdminAuditLogs() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [targetFilter, setTargetFilter] = useState<TargetFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);

  const load = useCallback(async (filter: TargetFilter) => {
    setLoading(true);
    setError('');
    try {
      const qs = filter === 'all' ? '' : `?targetType=${encodeURIComponent(filter)}`;
      const res = await fetch(`/api/admin/audit-logs${qs}`, { credentials: 'same-origin' });
      const data = (await res.json()) as {
        ok?: boolean;
        logs?: AuditLogEntry[];
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error?.message ?? 'Gagal memuat log audit.');
      }
      setLogs(data.logs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat log audit.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(targetFilter);
  }, [load, targetFilter]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (entry) =>
        entry.action.toLowerCase().includes(q) ||
        entry.actorEmail.toLowerCase().includes(q) ||
        entry.targetType.toLowerCase().includes(q) ||
        (entry.targetId ?? '').toLowerCase().includes(q) ||
        (entry.ipAddress ?? '').toLowerCase().includes(q),
    );
  }, [logs, query]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Log Audit Admin</h1>
          <p className="text-xs text-base-content/60">
            Riwayat perubahan produk, stok terenkripsi, pesanan, kupon, dan konfigurasi sistem.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void load(targetFilter)}
          className="btn btn-ghost btn-sm gap-1.5 border border-base-300 bg-base-100"
        >
          <IconRefresh size={15} stroke={1.75} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="th-scroll-pills flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { key: 'all', label: 'Semua' },
              { key: 'product', label: 'Produk' },
              { key: 'product_stock', label: 'Stok' },
              { key: 'order', label: 'Pesanan' },
              { key: 'coupon', label: 'Kupon' },
              { key: 'settings', label: 'Pengaturan' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setTargetFilter(tab.key)}
              className={`btn btn-xs shrink-0 rounded-full ${
                targetFilter === tab.key
                  ? 'btn-primary'
                  : 'btn-ghost border border-base-300 bg-base-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <label className="input input-sm flex w-full items-center gap-2 bg-base-100 sm:w-64">
          <IconSearch size={15} stroke={1.75} className="opacity-60" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari aksi, email, IP..."
            className="w-full text-xs"
          />
        </label>
      </div>

      {error && <div className="alert alert-error text-xs">{error}</div>}

      <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
        <table className="table table-sm">
          <thead>
            <tr>
              <th>Aksi</th>
              <th>Admin</th>
              <th>Kategori &amp; Target</th>
              <th>IP</th>
              <th>Waktu</th>
              <th className="text-right">Detail</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="py-8 text-center">
                  <span className="loading loading-spinner loading-sm text-primary" />
                </td>
              </tr>
            ) : filteredLogs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-xs text-base-content/60">
                  {logs.length === 0
                    ? 'Belum ada aktivitas audit yang tercatat.'
                    : 'Tidak ada log audit yang cocok dengan pencarian Anda.'}
                </td>
              </tr>
            ) : (
              filteredLogs.map((entry) => {
                const targetMeta = TARGET_LABELS[entry.targetType] ?? {
                  label: entry.targetType,
                  badgeClass: 'badge-ghost',
                };
                return (
                  <tr key={entry.id}>
                    <td className="font-mono text-xs font-semibold text-primary">
                      {entry.action}
                    </td>
                    <td className="text-xs">{entry.actorEmail}</td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`badge badge-xs ${targetMeta.badgeClass}`}>
                          {targetMeta.label}
                        </span>
                        {entry.targetId && (
                          <span
                            className="max-w-32 truncate font-mono text-[11px] text-base-content/60"
                            title={entry.targetId}
                          >
                            {entry.targetId}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="font-mono text-[11px] text-base-content/65">
                      {entry.ipAddress ?? '-'}
                    </td>
                    <td className="whitespace-nowrap text-xs text-base-content/60">
                      {formatTimestamp(entry.createdAt)}
                    </td>
                    <td className="text-right">
                      {entry.meta ? (
                        <span className="tooltip tooltip-left" data-tip="Lihat Metadata">
                          <button
                            type="button"
                            onClick={() => setSelectedLog(entry)}
                            aria-label={`Lihat detail audit ${entry.action}`}
                            className="btn btn-ghost btn-xs btn-square text-primary"
                          >
                            <IconCode size={16} stroke={1.75} aria-hidden="true" />
                          </button>
                        </span>
                      ) : (
                        <span className="text-xs text-base-content/40">-</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Metadata Detail Modal */}
      <BottomSheetModal
        open={selectedLog !== null}
        onClose={() => setSelectedLog(null)}
        title={selectedLog ? selectedLog.action : 'Detail Audit'}
        subtitle={
          selectedLog
            ? `${selectedLog.actorEmail} · ${formatTimestamp(selectedLog.createdAt)}`
            : undefined
        }
        icon={
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <IconHistory size={19} stroke={1.75} aria-hidden="true" />
          </span>
        }
        size="lg"
        closeLabel="Tutup detail audit"
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setSelectedLog(null)}
              className="btn btn-ghost btn-sm"
            >
              Tutup
            </button>
          </div>
        }
      >
        {selectedLog && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-2 rounded-box border border-base-300 bg-base-200/50 p-3 sm:grid-cols-2">
              <div>
                <div className="text-[11px] text-base-content/55">Target</div>
                <div className="font-mono font-semibold">
                  {selectedLog.targetType}
                  {selectedLog.targetId ? ` / ${selectedLog.targetId}` : ''}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-base-content/55">Alamat IP</div>
                <div className="font-mono">{selectedLog.ipAddress ?? '-'}</div>
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-base-content/65">
                Metadata JSON
              </div>
              <pre className="overflow-x-auto rounded-box border border-base-300 bg-base-200 p-3.5 font-mono text-xs">
                {formatMetaPretty(selectedLog.meta)}
              </pre>
            </div>
          </div>
        )}
      </BottomSheetModal>
    </div>
  );
}
