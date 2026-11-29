# TokoHijau

Toko produk digital otomatis dengan **Google SSO (Better Auth)** dan **QRIS Dinamis DANA Bisnis + Payhook (HMAC-SHA256)**, dibangun di atas **Astro SSR + React + DaisyUI v5 + Hono + Cloudflare Workers & D1**.

## Fitur Produksi & Keamanan

- **Zero-Trust Admin 2 Lapis**: Astro Middleware + Hono API Guard dengan daftar multi-admin (`ADMIN_EMAILS`) dan tanpa preview bypass di produksi.
- **Enkripsi AES-256-GCM**: Semua kode lisensi, akun digital, konten link, payload QRIS statis, dan secret Payhook dienkripsi di database D1.
- **QRIS Dinamis DANA Bisnis**: Konversi otomatis QRIS statis menjadi EMVCo QRIS dinamis dengan nominal tepat + kode unik 3 digit dan CRC16-CCITT valid (QR dirender sebagai SVG lokal tanpa API pihak ketiga).
- **Verifikasi Payhook HMAC-SHA256**: Constant-time signature verification, replay protection window ±5 menit, dan deduplikasi event idempoten.
- **Bot Telegram 1-Klik Anti-Gagal**: Pembeli dapat menekan *"Cek Status Sekarang"* atau *"Sudah Bayar? Minta Cek Admin"* (aktif setelah 30 detik, rate-limited) untuk mengirim tombol 1-klik Konfirmasi Lunas / Batalkan ke Telegram Admin (terproteksi `X-Telegram-Bot-Api-Secret-Token` & whitelist User ID admin).
- **Anti-Oversell Atomic Stock Locking**: Reservasi stok atomik pada D1 selama 15 menit dan otomatis dilepas jika pembayaran kedaluwarsa.
- **Hardening HTTP**: HSTS, strict CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` untuk rute sensitif, CSRF/Origin guard, D1 rate limiting, dan audit log admin.

## Struktur Proyek

```text
apps/web/                   Website TokoHijau (Storefront + Panel Admin + Hono API + D1)
.github/workflows/deploy.yml  CI/CD GitHub Actions (check, test, migrasi D1, deploy Workers)
```

## Perintah Utama

- `npm run dev` — Jalankan server pengembangan Astro (`http://localhost:4321`)
- `npm run build` — Build produksi untuk Cloudflare Workers
- `npm run check` — Cek tipe TypeScript & Astro
- `npm test` — Jalankan pengujian keamanan & fungsional (Vitest)
- `npm run db:generate --workspace=apps/web` — Generate migrasi Drizzle D1
- `npm run db:migrate:remote --workspace=apps/web` — Terapkan migrasi ke D1 produksi
- `npm run deploy` — Build & deploy ke Cloudflare Workers
