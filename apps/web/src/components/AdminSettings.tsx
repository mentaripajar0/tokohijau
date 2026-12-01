import {
  IconBrandTelegram,
  IconBuildingStore,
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

type TabKey = 'umum' | 'qris' | 'telegram' | 'media' | 'keamanan';

const TABS: ReadonlyArray<{
  key: TabKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof IconBuildingStore;
}> = [
  {
    key: 'umum',
    label: 'Umum',
    shortLabel: 'Umum',
    description: 'Identitas toko, tagline, dan kontak bantuan',
    icon: IconBuildingStore,
  },
  {
    key: 'qris',
    label: 'Payhook & QRIS',
    shortLabel: 'QRIS',
    description: 'Payload QRIS statis dan verifikasi webhook',
    icon: IconQrcode,
  },
  {
    key: 'telegram',
    label: 'Bot Telegram',
    shortLabel: 'Telegram',
    description: 'Notifikasi pesanan & konfirmasi admin',
    icon: IconBrandTelegram,
  },
  {
    key: 'media',
    label: 'Media Cloudinary',
    shortLabel: 'Media',
    description: 'Upload gambar produk otomatis',
    icon: IconPhoto,
  },
  {
    key: 'keamanan',
    label: 'Keamanan',
    shortLabel: 'Keamanan',
    description: 'URL toko produksi & akses email admin',
    icon: IconShieldCheck,
  },
];

export default function AdminSettings() {
  const [tab, setTab] = useState<TabKey>('umum');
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
      setNotice(
        `Webhook Bot Telegram aktif di ${data.webhookUrl}. Kirim /id ke bot untuk melihat Chat ID & User ID Anda.`,
      );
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
    return (
      <div className="space-y-5">
        <div className="skeleton h-8 w-44 rounded-lg" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="skeleton h-64 rounded-2xl lg:col-span-4" />
          <div className="skeleton h-80 rounded-2xl lg:col-span-8" />
        </div>
      </div>
    );
  }

  const activeTabMeta = TABS.find((t) => t.key === tab) ?? TABS[0];
  const ActiveIcon = activeTabMeta.icon;

  const getTabStatusDot = (key: TabKey): 'ok' | 'warn' | null => {
    if (key === 'qris') {
      return settings.qrisConfigured && settings.payhookSecretConfigured ? 'ok' : 'warn';
    }
    if (key === 'telegram') {
      return settings.telegramBotConfigured && settings.telegramWebhookActive ? 'ok' : 'warn';
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Pengaturan</h1>
        <p className="mt-0.5 text-sm text-base-content/60">
          Kelola identitas toko, pembayaran QRIS, integrasi bot Telegram, media, dan keamanan.
        </p>
      </div>

      {notice && <div className="th-fade-up alert alert-success text-sm">{notice}</div>}
      {error && <div className="th-fade-up alert alert-error text-sm">{error}</div>}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Mobile & Tablet Navigation: Generous Grid/Pill Cards with Crisp 20px Icons + Labels */}
        <nav aria-label="Kategori pengaturan" className="lg:col-span-4">
          {/* Mobile horizontal scrollable spacious buttons (< lg) */}
          <div
            role="tablist"
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:hidden"
          >
            {TABS.map((item) => {
              const TabIcon = item.icon;
              const active = tab === item.key;
              const statusDot = getTabStatusDot(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setTab(item.key);
                    setNotice('');
                    setError('');
                  }}
                  className={`flex min-h-14 items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all ${
                    active
                      ? 'border-primary bg-primary/10 text-primary shadow-xs'
                      : 'border-base-300 bg-base-100 text-base-content/80 hover:border-primary/40 hover:bg-base-100'
                  }`}
                >
                  <span
                    className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                      active
                        ? 'bg-primary text-primary-content'
                        : 'bg-base-200 text-base-content/75'
                    }`}
                  >
                    <TabIcon size={20} stroke={1.85} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold">{item.shortLabel}</span>
                      {statusDot && (
                        <span
                          className={`size-2 shrink-0 rounded-full ${
                            statusDot === 'ok' ? 'bg-success' : 'bg-warning'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Desktop Vertical Sidebar Menu (>= lg) */}
          <div
            role="tablist"
            aria-orientation="vertical"
            className="hidden space-y-1.5 rounded-2xl border border-base-300 bg-base-100 p-2.5 lg:block"
          >
            {TABS.map((item) => {
              const TabIcon = item.icon;
              const active = tab === item.key;
              const statusDot = getTabStatusDot(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setTab(item.key);
                    setNotice('');
                    setError('');
                  }}
                  className={`flex w-full items-center gap-3.5 rounded-xl px-3.5 py-3 text-left transition-all ${
                    active
                      ? 'bg-primary/12 text-primary'
                      : 'text-base-content/80 hover:bg-base-200/70 hover:text-base-content'
                  }`}
                >
                  <span
                    className={`flex size-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                      active
                        ? 'bg-primary text-primary-content shadow-xs'
                        : 'bg-base-200 text-base-content/70'
                    }`}
                  >
                    <TabIcon size={20} stroke={1.85} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{item.label}</span>
                      {statusDot && (
                        <span
                          className={`size-2 shrink-0 rounded-full ${
                            statusDot === 'ok' ? 'bg-success' : 'bg-warning'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p
                      className={`mt-0.5 truncate text-xs ${
                        active ? 'text-primary/75' : 'text-base-content/55'
                      }`}
                    >
                      {item.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Right Content Panel */}
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-base-300 bg-base-100 p-5 sm:p-7 lg:col-span-8"
        >
          {/* Section Header */}
          <div className="mb-6 flex items-center gap-3.5 border-b border-base-300 pb-5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary">
              <ActiveIcon size={24} stroke={1.85} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight sm:text-lg">
                {activeTabMeta.label}
              </h2>
              <p className="text-xs text-base-content/60 sm:text-sm">
                {activeTabMeta.description}
              </p>
            </div>
          </div>

          {tab === 'umum' && (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <label className="form-control">
                <span className="label-text text-xs font-semibold text-base-content/80">
                  Nama Toko
                </span>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  className="input mt-1.5 h-11 w-full text-sm"
                />
              </label>
              <label className="form-control">
                <span className="label-text text-xs font-semibold text-base-content/80">
                  WhatsApp Bantuan (opsional)
                </span>
                <input
                  type="text"
                  value={supportWhatsapp}
                  onChange={(e) => setSupportWhatsapp(e.target.value)}
                  placeholder="62812xxxxxxx"
                  className="input mt-1.5 h-11 w-full text-sm"
                />
              </label>
              <label className="form-control sm:col-span-2">
                <span className="label-text text-xs font-semibold text-base-content/80">
                  Tagline (opsional)
                </span>
                <input
                  type="text"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Kosongkan jika tidak perlu tagline"
                  className="input mt-1.5 h-11 w-full text-sm"
                />
              </label>
              <label className="form-control sm:col-span-2">
                <span className="label-text text-xs font-semibold text-base-content/80">
                  Email Internal (opsional, tidak tampil publik)
                </span>
                <input
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  placeholder="Kosongkan jika tidak perlu"
                  className="input mt-1.5 h-11 w-full text-sm"
                />
              </label>
            </div>
          )}

          {tab === 'qris' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`badge h-7 px-3 text-xs font-medium ${
                    settings.qrisConfigured ? 'badge-success badge-soft' : 'badge-warning'
                  }`}
                >
                  {settings.qrisConfigured
                    ? `QRIS Aktif${settings.qrisMerchantName ? ` · ${settings.qrisMerchantName}` : ''}`
                    : 'QRIS Statis Belum Diisi'}
                </span>
                <span
                  className={`badge h-7 px-3 text-xs font-medium ${
                    settings.payhookSecretConfigured ? 'badge-success badge-soft' : 'badge-warning'
                  }`}
                >
                  {settings.payhookSecretConfigured
                    ? 'Payhook Secret Aktif'
                    : 'Payhook Secret Belum Diisi'}
                </span>
              </div>

              <label className="form-control block">
                <span className="label-text text-xs font-semibold text-base-content/80">
                  Payload QRIS Statis {settings.qrisConfigured ? '(kosongkan jika tidak diganti)' : ''}
                </span>
                <textarea
                  rows={4}
                  value={qrisStaticPayload}
                  onChange={(e) => setQrisStaticPayload(e.target.value)}
                  placeholder="00020101021126610014COM.GO-JEK.WWW...6304XXXX"
                  className="textarea mt-1.5 w-full font-mono text-xs leading-relaxed"
                />
                <span className="mt-1.5 block text-xs text-base-content/60">
                  Tempel teks QRIS yang diawali <code>000201</code>.
                </span>
              </label>

              <label className="form-control block">
                <span className="label-text text-xs font-semibold text-base-content/80">
                  Payhook Webhook Secret{' '}
                  {settings.payhookSecretConfigured ? '(kosongkan jika tetap)' : ''}
                </span>
                <input
                  type="password"
                  value={payhookWebhookSecret}
                  onChange={(e) => setPayhookWebhookSecret(e.target.value)}
                  placeholder="Minimal 16 karakter"
                  className="input mt-1.5 h-11 w-full font-mono text-sm"
                />
                <span className="mt-1.5 block text-xs text-base-content/60">
                  Samakan dengan secret di pengaturan Payhook.
                </span>
              </label>
            </div>
          )}

          {tab === 'telegram' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`badge h-7 px-3 text-xs font-medium ${
                    settings.telegramBotConfigured ? 'badge-success badge-soft' : 'badge-warning'
                  }`}
                >
                  {settings.telegramBotConfigured
                    ? 'Bot Token Tersimpan'
                    : 'Bot Token Belum Diisi'}
                </span>
                <span
                  className={`badge h-7 px-3 text-xs font-medium ${
                    settings.telegramWebhookActive ? 'badge-success badge-soft' : 'badge-ghost'
                  }`}
                >
                  {settings.telegramWebhookActive ? 'Webhook Aktif' : 'Webhook Belum Aktif'}
                </span>
              </div>

              <div className="space-y-1.5 rounded-xl border border-base-300/80 bg-base-200/60 p-4 text-xs leading-relaxed">
                <div className="font-bold text-base-content">Cara Setup:</div>
                <ol className="list-decimal space-y-1 pl-4 text-base-content/75">
                  <li>
                    Buat bot di <code>@BotFather</code>, salin <strong>Bot Token</strong> lalu klik{' '}
                    <strong>Simpan Pengaturan</strong>.
                  </li>
                  <li>
                    Klik <strong>Aktifkan Webhook Telegram</strong>.
                  </li>
                  <li>
                    Kirim <code>/id</code> ke bot untuk melihat <strong>Chat ID</strong> dan{' '}
                    <strong>User ID</strong>.
                  </li>
                  <li>
                    Tempel <strong>Chat ID</strong> &amp; <strong>User ID Admin</strong>, simpan,
                    lalu klik <strong>Kirim Pesan Tes</strong>.
                  </li>
                </ol>
              </div>

              <label className="form-control block">
                <span className="label-text text-xs font-semibold text-base-content/80">
                  Bot Token{' '}
                  {settings.telegramBotConfigured ? '(kosongkan jika tidak diganti)' : ''}
                </span>
                <input
                  type="password"
                  value={telegramBotToken}
                  onChange={(e) => setTelegramBotToken(e.target.value)}
                  placeholder="1234567890:AAHxxxxxxxxxxxxxxxxxxxxxxxx"
                  className="input mt-1.5 h-11 w-full font-mono text-sm"
                />
              </label>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <label className="form-control">
                  <span className="label-text text-xs font-semibold text-base-content/80">
                    Chat / Group ID
                  </span>
                  <input
                    type="text"
                    value={telegramChatIds}
                    onChange={(e) => setTelegramChatIds(e.target.value)}
                    placeholder="123456789 atau -1001234567890"
                    className="input mt-1.5 h-11 w-full font-mono text-sm"
                  />
                  <span className="mt-1.5 text-xs text-base-content/60">
                    Pisahkan koma untuk beberapa chat/grup.
                  </span>
                </label>

                <label className="form-control">
                  <span className="label-text text-xs font-semibold text-base-content/80">
                    User ID Admin
                  </span>
                  <input
                    type="text"
                    value={telegramAdminUserIds}
                    onChange={(e) => setTelegramAdminUserIds(e.target.value)}
                    placeholder="123456789, 987654321"
                    className="input mt-1.5 h-11 w-full font-mono text-sm"
                  />
                  <span className="mt-1.5 text-xs text-base-content/60">
                    Hanya User ID di daftar ini yang bisa konfirmasi pesanan.
                  </span>
                </label>
              </div>

              <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap">
                <button
                  type="button"
                  disabled={connectingTg || !settings.telegramBotConfigured}
                  onClick={handleConnectTelegram}
                  className="btn btn-outline btn-primary h-11 gap-2 px-4 text-sm font-semibold"
                >
                  <IconPlugConnected size={18} stroke={1.85} aria-hidden="true" />
                  <span>{connectingTg ? 'Menghubungkan...' : 'Aktifkan Webhook Telegram'}</span>
                </button>
                <button
                  type="button"
                  disabled={testingTg || !settings.telegramBotConfigured}
                  onClick={handleTestTelegram}
                  className="btn btn-outline h-11 gap-2 border-base-300 px-4 text-sm font-semibold"
                >
                  <IconSend size={18} stroke={1.85} aria-hidden="true" />
                  <span>{testingTg ? 'Mengirim...' : 'Kirim Pesan Tes'}</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'media' && (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <label className="form-control">
                <span className="label-text text-xs font-semibold text-base-content/80">
                  Cloudinary Cloud Name (opsional)
                </span>
                <input
                  type="text"
                  value={cloudinaryCloudName}
                  onChange={(e) => setCloudinaryCloudName(e.target.value)}
                  placeholder="contoh-cloud"
                  className="input mt-1.5 h-11 w-full text-sm"
                />
              </label>
              <label className="form-control">
                <span className="label-text text-xs font-semibold text-base-content/80">
                  Unsigned Upload Preset
                </span>
                <input
                  type="text"
                  value={cloudinaryUploadPreset}
                  onChange={(e) => setCloudinaryUploadPreset(e.target.value)}
                  placeholder="aevin_products"
                  className="input mt-1.5 h-11 w-full text-sm"
                />
              </label>
              <p className="text-xs leading-relaxed text-base-content/60 sm:col-span-2">
                Jika dikosongkan, URL gambar produk tetap bisa diisi langsung dengan link{' '}
                <code>https://</code>.
              </p>
            </div>
          )}

          {tab === 'keamanan' && (
            <div className="space-y-4 text-sm">
              <div className="space-y-3 rounded-xl border border-base-300 bg-base-200/40 p-4 sm:p-5">
                <div>
                  <div className="text-xs font-semibold text-base-content/60">URL Toko Aktif</div>
                  <code className="mt-1 inline-block text-sm font-semibold text-primary">
                    {appUrl}
                  </code>
                </div>
                <div className="border-t border-base-300 pt-3">
                  <div className="text-xs font-semibold text-base-content/60">Email Admin</div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {adminEmails.map((em) => (
                      <span
                        key={em}
                        className="badge badge-primary badge-soft h-7 px-3 font-mono text-xs"
                      >
                        {em}
                      </span>
                    ))}
                  </div>
                  <p className="mt-2.5 text-xs text-base-content/60">
                    Ubah melalui secret <code>ADMIN_EMAILS</code> pada Cloudflare Worker (dipisah
                    koma).
                  </p>
                </div>
              </div>
            </div>
          )}

          {tab !== 'keamanan' && (
            <div className="mt-6 flex justify-end border-t border-base-300 pt-5">
              <button
                type="submit"
                disabled={saving}
                className="btn btn-primary h-11 w-full gap-2 px-6 text-sm font-semibold sm:w-auto"
              >
                <IconDeviceFloppy size={19} stroke={1.85} aria-hidden="true" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
