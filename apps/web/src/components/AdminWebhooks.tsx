import { useCallback, useEffect, useState } from 'react';

interface WebhookLog {
  id: string;
  eventId: string | null;
  eventType: string;
  invoiceCode: string | null;
  amount: number | null;
  signatureValid: boolean;
  httpStatus: number;
  processingMs: number;
  rawPayload: string;
  note: string | null;
  createdAt: number;
}

export default function AdminWebhooks() {
  const [webhookUrl, setWebhookUrl] = useState('');
  const [secretConfigured, setSecretConfigured] = useState(false);
  const [logs, setLogs] = useState<WebhookLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [selectedPayload, setSelectedPayload] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/webhooks', { credentials: 'same-origin' });
      const data = (await res.json()) as {
        ok?: boolean;
        webhookUrl?: string;
        secretConfigured?: boolean;
        logs?: WebhookLog[];
      };
      if (data.ok) {
        setWebhookUrl(data.webhookUrl ?? '');
        setSecretConfigured(Boolean(data.secretConfigured));
        setLogs(data.logs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTest = async () => {
    setTesting(true);
    setNotice('');
    try {
      const res = await fetch('/api/admin/webhooks/test', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as { ok?: boolean; status?: number; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        setNotice(data.error?.message ?? 'Uji webhook gagal.');
      } else {
        setNotice('Uji webhook HMAC-SHA256 berhasil diverifikasi (HTTP 200).');
      }
      await load();
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Payhook QRIS</h1>
          <p className="text-xs text-base-content/60">
            Pantau notifikasi pembayaran QRIS DANA Bisnis dengan verifikasi HMAC-SHA256.
          </p>
        </div>
        <button
          type="button"
          disabled={testing || !secretConfigured}
          onClick={handleTest}
          className="btn btn-primary btn-sm"
        >
          {testing ? 'Menguji...' : 'Uji Webhook HMAC-SHA256'}
        </button>
      </div>

      {notice && <div className="alert alert-info text-xs">{notice}</div>}

      <div className="rounded-box border border-base-300 bg-base-100 p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`badge badge-sm ${secretConfigured ? 'badge-success badge-soft' : 'badge-warning'}`}>
            {secretConfigured ? 'Verifikasi HMAC-SHA256 Aktif' : 'Webhook Secret Belum Diatur'}
          </span>
          <span className="text-xs text-base-content/60">Header: X-Payhook-Signature &amp; X-Payhook-Timestamp</span>
        </div>

        <div className="join w-full">
          <input
            type="text"
            readOnly
            value={webhookUrl}
            className="input input-sm join-item w-full font-mono text-xs"
          />
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(webhookUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="btn btn-neutral btn-sm join-item"
          >
            {copied ? 'Tersalin!' : 'Salin URL'}
          </button>
        </div>

        <p className="text-xs text-base-content/65">
          Arahkan aplikasi Payhook / forwarder notifikasi DANA Bisnis Anda ke endpoint di atas dengan metode <code>POST</code> dan signature HMAC-SHA256. Nominal pembayaran (termasuk 3 digit kode unik) akan dicocokkan otomatis dengan pesanan pending.
        </p>
      </div>

      <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
        <table className="table table-sm">
          <thead>
            <tr>
              <th>Event</th>
              <th>Invoice</th>
              <th>Nominal</th>
              <th>Signature</th>
              <th>HTTP</th>
              <th>Waktu</th>
              <th className="text-right">Payload</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="py-8 text-center">
                  <span className="loading loading-spinner loading-sm text-primary" />
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-base-content/60">
                  Belum ada log webhook masuk.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id}>
                  <td className="font-mono text-xs">{log.eventType}</td>
                  <td className="font-mono text-xs">{log.invoiceCode ?? '-'}</td>
                  <td className="text-xs">
                    {log.amount ? `Rp ${log.amount.toLocaleString('id-ID')}` : '-'}
                  </td>
                  <td>
                    <span className={`badge badge-xs ${log.signatureValid ? 'badge-success badge-soft' : 'badge-error badge-soft'}`}>
                      {log.signatureValid ? 'Valid' : 'Invalid'}
                    </span>
                  </td>
                  <td className="font-mono text-xs">
                    {log.httpStatus} ({log.processingMs}ms)
                  </td>
                  <td className="text-xs text-base-content/60">
                    {new Date(log.createdAt * 1000).toLocaleString('id-ID')}
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedPayload(log.rawPayload)}
                      className="btn btn-ghost btn-xs text-primary"
                    >
                      Lihat JSON
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedPayload !== null && (
        <dialog open className="modal modal-open">
          <div className="th-sheet-box modal-box max-w-2xl border border-base-300 p-6">
            <button
              type="button"
              onClick={() => setSelectedPayload(null)}
              className="btn btn-circle btn-ghost btn-sm absolute right-3 top-3"
            >
              ✕
            </button>
            <h3 className="text-base font-bold">Payload Webhook</h3>
            <pre className="mt-3 max-h-80 overflow-auto rounded-box bg-base-200 p-3 font-mono text-xs">
              {selectedPayload}
            </pre>
          </div>
          <div className="modal-backdrop" onClick={() => setSelectedPayload(null)} />
        </dialog>
      )}
    </div>
  );
}
