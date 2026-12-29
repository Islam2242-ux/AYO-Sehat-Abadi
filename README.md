# Ayo Sehat Abadi — Sistem Manajemen Operasional Klinik Terapi Multi-Cabang

Aplikasi web manajemen operasional klinik terapi multi-cabang dengan kontrol akses 4 peran (Owner, Admin Cabang, Karyawan, Pasien), validasi SOP klinis, keuangan berbasis ledger, dan deteksi anomali berbasis aturan.

## Modul Utama

- **Multi-Cabang & Perangkat**: Pengelolaan jam operasional, jeda sholat, batas kapasitas perangkat 21.000 jam, dan status Play/Pause payroll terpisah dari sesi aktif.
- **Booking Online & Walk-in**: Validasi jeda kesehatan minimal 4 jam lintas cabang, cooldown alat 20 menit, penguncian harga QRIS (webhook idempoten), kebijakan no-cancel, dan kompensasi otomatis 2× sesi saat penutupan cabang.
- **Timer Sesi & Absensi**: Timer sesi berbasis timestamp server dengan tombol STOP SESSION menonjol, cooldown otomatis, dan absensi barcode harian.
- **Keuangan, Amortisasi Opsi B & Payroll Pool**: Pemisahan kas tunai vs QRIS, perhitungan amortisasi pengeluaran cabang (tidak tercampur biaya pusat GCP), pembagian pool harian (`PresentStaff + 1`), dan Top-Up QRIS Pusat pembayaran penuh.
- **Anomaly Detection, Audit & Auto-Merge**: 12 aturan deteksi anomali, auto-pause payroll, System Card non-PII, audit trail lengkap, chat multi-cabang, penggabungan identitas pasien (Auto-Merge), dan draf Dynamic Pricing Advisory.

## Penyimpanan Data

Saat ini seluruh data tersimpan secara lokal di browser (`localStorage`) dan siap dihubungkan ke backend API / database PostgreSQL melalui variabel lingkungan di `.env.example`.

## Perintah Pengembangan

- `npm run dev` — Menjalankan server pengembangan Vite pada port 3000.
- `npm run build` — Membangun bundle produksi.
- `npm run lint` — Memeriksa tipe TypeScript (`tsc --noEmit`).
- `npm test` — Menjalankan unit test aturan bisnis (`node:test`).
