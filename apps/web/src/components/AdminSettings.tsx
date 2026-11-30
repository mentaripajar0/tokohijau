import {
  IconBrandTelegram,
  IconBuildingStore,
  IconCircleCheck,
  IconDeviceFloppy,
  IconPhoto,
  IconPlugConnected,
  IconQrcode,
  IconSend,
  IconShieldCheck,
} from '@tabler/icons-react';
import { useEffect, useState } from 'react';

interface SettingsState {
  storeName: string;
  tagline: string;
  supportEmail: string;
  supportWhatsapp: string;
  qrisConfigured: boolean;
  qrisMerchantName: string | null;
  payhookSecretConfigured: boolean;
  cloudinaryCloudName: string;
  cloudinaryUploadPreset: string;
  telegramBotConfigured: boolean;
  telegramWebhookActive: boolean;
  telegramChatIds: string;
  telegramAdminUserIds: string;
}

export default function AdminSettings() {
  const [tab, setTab] = useState<'umum' | 'qris' | 'telegram' | 'media' | 'keamanan'>('umum');
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [adminEmails, setAdminEmails] = useState<string[]>([]);
  const [appUrl, setAppUrl] = useState('');

  const [storeName, setStoreName] = useState('');
  const [tagline, setTagline] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportWhatsapp, setSupportWhatsapp] = useState('');
  const [qrisStaticPayload, setQrisStaticPayload] = useState('');
  const [payhookWebhookSecret, setPayhookWebhookSecret] = useState('');
  const [cloudinaryCloudName, setCloudinaryCloudName] = useState('');
  const [cloudinaryUploadPreset, setCloudinaryUploadPreset] = useState('');
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatIds, setTelegramChatIds] = useState('');
  const [telegramAdminUserIds, setTelegramAdminUserIds] = useState('');

  const [saving, setSaving] = useState(false);
  const [connectingTg, setConnectingTg] = useState(false);
  const [testingTg, setTestingTg] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/settings', { credentials: 'same-origin' })
      .then(
        (r) =>
          r.json() as Promise<{
            ok?: boolean;
            settings?: SettingsState;
            adminEmails?: string[];
            appUrl?: string;
          }>,
      )
      .then((res) => {
        if (res.ok && res.settings) {
          setSettings(res.settings);
          setStoreName(res.settings.storeName);
          setTagline(res.settings.tagline);
          setSupportEmail(res.settings.supportEmail);
          setSupportWhatsapp(res.settings.supportWhatsapp);
          setCloudinaryCloudName(res.settings.cloudinaryCloudName);
          setCloudinaryUploadPreset(res.settings.cloudinaryUploadPreset);
          setTelegramChatIds(res.settings.telegramChatIds);
          setTelegramAdminUserIds(res.settings.telegramAdminUserIds);
          setAdminEmails(res.adminEmails ?? []);
          setAppUrl(res.appUrl ?? '');
        }
      });
  }, []);

  const handleSave = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice('');
    setError('');
    try {
      const payload: Record<string, string> = {
        storeName,
        tagline,
        supportEmail,
        supportWhatsapp,
        cloudinaryCloudName,
        cloudinaryUploadPreset,
        telegramChatIds,
        telegramAdminUserIds,
      };
      if (qrisStaticPayload.trim()) payload.qrisStaticPayload = qrisStaticPayload.trim();
      if (payhookWebhookSecret.trim()) payload.payhookWebhookSecret = payhookWebhookSecret.trim();
      if (telegramBotToken.trim()) payload.telegramBotToken = telegramBotToken.trim();

      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        settings?: SettingsState;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.settings) {
        throw new Error(data.error?.message ?? 'Gagal menyimpan pengaturan.');
      }
      setSettings(data.settings);
      setQrisStaticPayload('');
      setPayhookWebhookSecret('');
      setTelegramBotToken('');
      setNotice('Pengaturan berhasil disimpan dan dienkripsi.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  const handleConnectTelegram = async () => {
    setConnectingTg(true);
    setNotice('');
    setError('');
    try {
      const res = await fetch('/api/admin/telegram/connect', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        webhookUrl?: string;
        settings?: SettingsState;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error?.message ?? 'Gagal menghubungkan webhook Telegram.');
      }
      if (data.settings) setSettings(data.settings);
      setNotice(`Webhook Bot Telegram aktif di ${data.webhookUrl}. Kirim /id ke bot untuk melihat Chat ID & User ID Anda.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghubungkan webhook Telegram.');
    } finally {
      setConnectingTg(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTg(true);
    setNotice('');
    setError('');
    try {
      const res = await fetch('/api/admin/telegram/test', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        sentCount?: number;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error?.message ?? 'Gagal mengirim pesan tes Telegram.');
      }
      setNotice(`Pesan tes berhasil dikirim ke ${data.sentCount} chat Telegram!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim pesan tes Telegram.');
    } finally {
      setTestingTg(false);
    }
  };

  if (!settings) {
    return <div className="skeleton h-64 rounded-box" />;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Pengaturan Toko</h1>
        <p className="text-xs text-base-content/60">
          Konfigurasi identitas toko, QRIS DANA Bisnis, Payhook, Bot Telegram 1-klik, media, dan keamanan.
        </p>
      </div>

      {notice && <div className="alert alert-success text-xs">{notice}</div>}
      {error && <div className="alert alert-error text-xs">{error}</div>}

      <div role="tablist" className="tabs tabs-box flex-wrap overflow-visible border border-base-300 bg-base-100 p-1">
        {(
          [
            ['umum', 'Umum', IconBuildingStore],
            ['qris', 'Payhook & QRIS', IconQrcode],
            ['telegram', 'Bot Telegram', IconBrandTelegram],
            ['media', 'Media Cloudinary', IconPhoto],
            ['keamanan', 'Keamanan', IconShieldCheck],
          ] as const
        ).map(([key, label, TabIcon]) => (
          <span key={key} className="tooltip tooltip-bottom th-tip-mobile-only" data-tip={label}>
            <button
              type="button"
              role="tab"
              aria-label={label}
              onClick={() => setTab(key)}
              className={`tab gap-1.5 text-xs font-medium ${tab === key ? 'tab-active' : ''}`}
            >
              <TabIcon size={15} stroke={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          </span>
        ))}
      </div>

      <form onSubmit={handleSave} className="rounded-box border border-base-300 bg-base-100 p-6 space-y-4">
        {tab === 'umum' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Nama Toko</span>
              <input
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="input input-sm mt-1 w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Email Bantuan</span>
              <input
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="input input-sm mt-1 w-full"
              />
            </label>
            <label className="form-control sm:col-span-2">
              <span className="label-text text-xs font-semibold">Tagline Singkat</span>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                className="input input-sm mt-1 w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-xs font-semibold">WhatsApp Bantuan (opsional)</span>
              <input
                type="text"
                value={supportWhatsapp}
                onChange={(e) => setSupportWhatsapp(e.target.value)}
                placeholder="62812xxxxxxx"
                className="input input-sm mt-1 w-full"
              />
            </label>
          </div>
        )}

        {tab === 'qris' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`badge badge-sm ${settings.qrisConfigured ? 'badge-success badge-soft' : 'badge-warning'}`}>
                {settings.qrisConfigured
                  ? `QRIS Aktif${settings.qrisMerchantName ? ` · ${settings.qrisMerchantName}` : ''}`
                  : 'QRIS Statis Belum Diisi'}
              </span>
              <span className={`badge badge-sm ${settings.payhookSecretConfigured ? 'badge-success badge-soft' : 'badge-warning'}`}>
                {settings.payhookSecretConfigured ? 'Payhook Secret Aktif' : 'Payhook Secret Belum Diisi'}
              </span>
            </div>

            <label className="form-control block">
              <span className="label-text text-xs font-semibold">
                String Payload QRIS Statis DANA Bisnis {settings.qrisConfigured ? '(kosongkan jika tidak diganti)' : ''}
              </span>
              <textarea
                rows={3}
                value={qrisStaticPayload}
                onChange={(e) => setQrisStaticPayload(e.target.value)}
                placeholder="00020101021126610014COM.GO-JEK.WWW...6304XXXX"
                className="textarea mt-1 w-full font-mono text-xs"
              />
              <span className="mt-1 block text-[11px] text-base-content/60">
                Scan gambar QRIS DANA Bisnis Anda dengan QR scanner teks lalu tempel string yang diawali <code>000201</code> di sini. Server akan memvalidasi checksum CRC16 dan mengenkripsinya dengan AES-256-GCM.
              </span>
            </label>

            <label className="form-control block">
              <span className="label-text text-xs font-semibold">
                Payhook Webhook Secret (HMAC-SHA256) {settings.payhookSecretConfigured ? '(kosongkan jika tetap)' : ''}
              </span>
              <input
                type="password"
                value={payhookWebhookSecret}
                onChange={(e) => setPayhookWebhookSecret(e.target.value)}
                placeholder="Minimal 16 karakter acak"
                className="input input-sm mt-1 w-full font-mono"
              />
              <span className="mt-1 block text-[11px] text-base-content/60">
                Samakan secret ini dengan pengaturan Payhook Anda agar setiap notifikasi DANA Bisnis terverifikasi kriptografis.
              </span>
            </label>
          </div>
        )}

        {tab === 'telegram' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`badge badge-sm ${settings.telegramBotConfigured ? 'badge-success badge-soft' : 'badge-warning'}`}>
                {settings.telegramBotConfigured ? 'Bot Token Tersimpan (Terenkripsi)' : 'Bot Token Belum Diisi'}
              </span>
              <span className={`badge badge-sm ${settings.telegramWebhookActive ? 'badge-success badge-soft' : 'badge-ghost'}`}>
                {settings.telegramWebhookActive ? 'Webhook Telegram Aktif' : 'Webhook Belum Diaktifkan'}
              </span>
            </div>

            <div className="rounded-box bg-base-200 p-3.5 text-xs space-y-1">
              <div className="font-bold">Cara Setup Cepat (Gratis 1 Menit):</div>
              <ol className="list-decimal pl-4 space-y-1 text-base-content/75">
                <li>Buat bot baru di <code>@BotFather</code> (kirim <code>/newbot</code>), salin <strong>Bot Token</strong> ke kolom di bawah lalu klik <strong>Simpan Pengaturan</strong>.</li>
                <li>Klik tombol <strong>Aktifkan Webhook Telegram</strong> di bawah.</li>
                <li>Buka bot Anda (atau masukkan ke grup admin) lalu kirim <code>/id</code> — bot akan membalas <strong>Chat ID</strong> dan <strong>User ID</strong> Anda.</li>
                <li>Tempel <strong>Chat ID</strong> &amp; <strong>Whitelist User ID Admin</strong>, klik <strong>Simpan Pengaturan</strong>, lalu klik <strong>Kirim Pesan Tes</strong>.</li>
              </ol>
            </div>

            <label className="form-control block">
              <span className="label-text text-xs font-semibold">
                Bot Token dari @BotFather {settings.telegramBotConfigured ? '(kosongkan jika tidak diganti)' : ''}
              </span>
              <input
                type="password"
                value={telegramBotToken}
                onChange={(e) => setTelegramBotToken(e.target.value)}
                placeholder="1234567890:AAHxxxxxxxxxxxxxxxxxxxxxxxx"
                className="input input-sm mt-1 w-full font-mono"
              />
            </label>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="form-control">
                <span className="label-text text-xs font-semibold">Chat / Group ID Tujuan Notifikasi</span>
                <input
                  type="text"
                  value={telegramChatIds}
                  onChange={(e) => setTelegramChatIds(e.target.value)}
                  placeholder="Contoh: 123456789 atau -1001234567890"
                  className="input input-sm mt-1 w-full font-mono"
                />
                <span className="mt-1 text-[11px] text-base-content/60">
                  Pisahkan koma jika ingin kirim ke beberapa chat/grup sekaligus.
                </span>
              </label>

              <label className="form-control">
                <span className="label-text text-xs font-semibold">Whitelist User ID Admin (Wajib untuk 1-Klik)</span>
                <input
                  type="text"
                  value={telegramAdminUserIds}
                  onChange={(e) => setTelegramAdminUserIds(e.target.value)}
                  placeholder="Contoh: 123456789, 987654321"
                  className="input input-sm mt-1 w-full font-mono"
                />
                <span className="mt-1 text-[11px] text-base-content/60">
                  Hanya User ID Telegram di daftar ini yang bisa menekan tombol Konfirmasi Lunas / Batalkan.
                </span>
              </label>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={connectingTg || !settings.telegramBotConfigured}
                onClick={handleConnectTelegram}
                className="btn btn-outline btn-primary btn-xs gap-1.5"
              >
                <IconPlugConnected size={15} stroke={1.75} aria-hidden="true" />
                <span>{connectingTg ? 'Menghubungkan...' : 'Aktifkan Webhook Telegram'}</span>
              </button>
              <button
                type="button"
                disabled={testingTg || !settings.telegramBotConfigured}
                onClick={handleTestTelegram}
                className="btn btn-outline btn-xs gap-1.5"
              >
                <IconSend size={14} stroke={1.75} aria-hidden="true" />
                <span>{testingTg ? 'Mengirim...' : 'Kirim Pesan Tes'}</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'media' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Cloudinary Cloud Name (opsional)</span>
              <input
                type="text"
                value={cloudinaryCloudName}
                onChange={(e) => setCloudinaryCloudName(e.target.value)}
                placeholder="contoh-cloud"
                className="input input-sm mt-1 w-full"
              />
            </label>
            <label className="form-control">
              <span className="label-text text-xs font-semibold">Cloudinary Unsigned Upload Preset</span>
              <input
                type="text"
                value={cloudinaryUploadPreset}
                onChange={(e) => setCloudinaryUploadPreset(e.target.value)}
                placeholder="tokohijau_products"
                className="input input-sm mt-1 w-full"
              />
            </label>
            <p className="text-xs text-base-content/60 sm:col-span-2">
              Opsional: jika dikosongkan, Anda tetap bisa mengisi URL gambar produk langsung menggunakan link <code>https://</code>.
            </p>
          </div>
        )}

        {tab === 'keamanan' && (
          <div className="space-y-3 text-xs">
            <div className="rounded-box bg-base-200 p-4 space-y-2">
              <div className="font-bold text-sm">Status Hardening Produksi</div>
              <ul className="space-y-2">
                {[
                  'Zero-Trust Admin Guard 2 Lapis (Astro Middleware + Hono API) — tanpa preview bypass',
                  'Enkripsi AES-256-GCM untuk stok lisensi digital, QRIS, Payhook secret, & Telegram Bot Token di D1',
                  'Verifikasi HMAC-SHA256 (Payhook) & Secret Token + User ID Whitelist (Bot Telegram)',
                  'Proteksi CSRF/Origin, HSTS, strict CSP, X-Frame-Options: DENY, dan Cache-Control: no-store',
                  'Anti-oversell atomic stock reservation & D1 rate limiting per user/IP/order',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <IconCircleCheck size={15} stroke={1.75} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-box border border-base-300 p-4 space-y-1.5">
              <div className="font-semibold">URL Produksi: <code className="text-primary">{appUrl}</code></div>
              <div className="font-semibold">Daftar Email Admin Terdaftar (Google SSO):</div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {adminEmails.map((em) => (
                  <span key={em} className="badge badge-primary badge-soft badge-sm font-mono">
                    {em}
                  </span>
                ))}
              </div>
              <p className="pt-1 text-[11px] text-base-content/60">
                Untuk menambah atau menghapus email admin, ubah Cloudflare Worker secret <code>ADMIN_EMAILS</code> (dipisah koma).
              </p>
            </div>
          </div>
        )}

        {tab !== 'keamanan' && (
          <div className="pt-2">
            <button type="submit" disabled={saving} className="btn btn-primary btn-sm gap-1.5">
              <IconDeviceFloppy size={16} stroke={1.75} aria-hidden="true" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
