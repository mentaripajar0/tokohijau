<p align="center">
  <img src="apps/web/public/favicon.svg" alt="Logo TokoHijau" width="64" height="64" />
</p>

<h1 align="center">TokoHijau</h1>

<p align="center">
  TokoHijau adalah aplikasi web toko produk digital untuk menjual kode lisensi, voucher, dan tautan unduhan dengan pembayaran QRIS. Seluruh alur mulai dari pencarian produk, pembayaran, pengiriman konten, hingga pengelolaan stok dijalankan dalam satu aplikasi.
</p>

## Fitur Utama

- **Katalog & Detail Produk** — Pencarian langsung saat mengetik, filter kategori beserta jumlah produk, pengurutan harga, dan halaman detail tersendiri untuk tiap item.
- **Pembayaran QRIS** — Pembuatan kode QRIS dinamis sesuai nominal transaksi, pemantauan status pembayaran berkala, dan verifikasi webhook otomatis.
- **Riwayat Pesanan & Invoice** — Pembeli dapat memantau pesanan yang sedang berjalan, menyalin kode produk yang sudah lunas, serta mencetak atau menyimpan invoice ke PDF.
- **Tiket Bantuan & Notifikasi** — Obrolan per tiket antara pembeli dan admin dilengkapi notifikasi dalam aplikasi untuk pembaruan pesanan, balasan pesan, dan pengingat stok.
- **Panel Admin** — Pengelolaan produk, kategori, stok per item, kupon diskon, daftar pesanan, tiket bantuan, log audit, dan notifikasi Telegram.

## Tech Stack

| Bagian | Teknologi |
| --- | --- |
| Framework & UI | Astro, React, Tailwind CSS, DaisyUI, Tabler Icons |
| Backend & API | Hono, Zod |
| Autentikasi | Better Auth (Google OAuth) |
| Database & ORM | Cloudflare D1 (SQLite), Drizzle ORM |
| Infrastruktur & CI/CD | Cloudflare Workers, GitHub Actions |
| Pengujian | Vitest |
