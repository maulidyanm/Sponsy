# Panduan Internal Tim — Setelah Cloning Repo Sponsy

> Tenggat Pengumpulan Preliminary: **6 Januari 2027, 23.59 WIB**  
> Target Skema Database (`docs/schemas/`): **23 Desember 2026**  
> Target *Code Freeze* Tim: **3–4 Januari 2027**  
> Batas Pendaftaran Reguler: **4 Januari 2027**

## 1. Checklist Wajib Setelah Cloning (Semua Anggota)
1. Terima undangan kolaborator **GitHub** dan **Supabase** di email masing-masing.
2. Ikuti langkah **Section 6 (Getting Started)** di `README.md` sampai `localhost:8000` dan `localhost:3000` berjalan di laptopmu. *(Catatan: database Supabase masih sengaja kosong sampai kita menyelesaikan file SQL di `docs/schemas/`.)*
3. Minta nilai `.env` (`backend/.env` dan `frontend/.env.local`) ke ketua tim via jalur privat (**jangan** pernah kirim/commit `.env` ke GitHub).
4. Baca `docs/contracts.md` dan komentar panduan pada file SQL bagianmu di `docs/schemas/` agar nama tabel, tipe `UUID`, dan format JSON tiap modul seragam.
5. **Buat branch sendiri sebelum mulai mengubah kode** (dilarang langsung push ke `main`):
   - Anggota 1: `git checkout -b fitur/audiens`
   - Anggota 2: `git checkout -b fitur/merek`
   - Anggota 3: `git checkout -b fitur/agen`
   - Anggota 4: `git checkout -b fitur/dokumen`

---

## 2. Urutan Eksekusi Skema Database di Supabase (`docs/schemas/`)
Setelah semua anggota selesai menulis DDL (`CREATE TABLE` & `CREATE INDEX`) di file SQL masing-masing dan lolos cek singkat tim, jalankan di **Supabase → SQL Editor** dengan urutan berikut agar *Foreign Key* tidak *error*:

1. **`01_audiences.sql`** (Anggota 1) — wajib memuat `CREATE EXTENSION IF NOT EXISTS pgcrypto;` di baris atas. *(Mandiri)*
2. **`02_brands.sql`** (Anggota 2) — boleh jalan bareng atau tepat setelah `01`. *(Mandiri)*
3. **`03_agent_and_assets.sql`** (Anggota 3) — butuh `events(id)` dan `brands(id)`.
4. **`04_documents_and_inbox.sql`** (Anggota 4) — butuh `events(id)`, `brands(id)`, `agent_runs(id)`, dan `activation_bundles(id)`.

> **Aturan Seragam:** Primary key semua tabel wajib `UUID PRIMARY KEY DEFAULT gen_random_uuid()`, dan nama tabel utama tidak boleh diganti sepihak. Pastikan *bucket* publik Storage **`sponsy-documents`** sudah dibuat di Supabase.

---

## 3. Pembagian Tugas Per Anggota (Skema DB, Dataset, Coding, Proposal, & Luaran)

### Anggota 1 — Modul Audiens & Valuasi (`branch: fitur/audiens`)
- **Skema Database (`docs/schemas/01_audiences.sql`):** Rancang DDL untuk tabel `events`, `audiences`, dan `pricing_rules` (tambahkan `CREATE EXTENSION IF NOT EXISTS pgcrypto;` di baris atas, `CHECK` usia/kapasitas/dana, dan *index* `event_id`).
- **Dataset (`backend/seeds/seed_audiences.py`):** Buat skrip generator **1.500 profil audiens sintetis** terklaster (bukan acak rata—misalnya mayoritas usia 21–25 di Semarang, minat kopi/musik indie/streetwear) dan data acuan `pricing_rules` (tarif CPM/CPA).
- **Coding Python (`backend/tools/audience_tool.py`):** Implementasikan `query_audience_db`, `calculate_sponsorship_tiers`, serta endpoint `POST /api/events`, upload CSV audiens, dan ringkasan audiens sesuai `docs/contracts.md`.
- **Coding Next.js (`frontend/components/AudienceCard.tsx`):** Bangun form input misi acara + unggah CSV, serta kartu ringkasan profil penonton & rentang harga paket.
- **Proposal Teknis:** Tulis Bagian **B (Latar Belakang Masalah)**, **C (Solusi yang Ditawarkan)**, dan penjelasan formula valuasi di Bagian **D**.
- **Luaran Lomba:** Desain **Poster Karya** (4:5, 1080×1350 px, JPG/PNG maks. 5 MB, wajib memuat QR Code *preview* tanpa *login* aktif min. s.d. 19 Januari 2027).

### Anggota 2 — Modul Direktori Merek & Lokasi (`branch: fitur/merek`)
- **Skema Database (`docs/schemas/02_brands.sql`):** Rancang DDL untuk tabel `brands` dan `geo_cache` (tambahkan `CHECK` rentang anggaran & usia, serta *index* `(city, category)`).
- **Dataset (`backend/seeds/seed_brands.py`):** Buat skrip generator **40 merek lokal fiktif** (sisipkan minimal 2–3 merek dengan `sub_category` sama seperti `kedai_kopi` agar konflik eksklusivitas teruji) dan *snapshot* awal `geo_cache`.
- **Coding Python (`backend/tools/brand_tool.py`):** Implementasikan `search_brand_directory` (Overpass API + *fallback* otomatis ke `geo_cache`), rumus *fit score*, deteksi `conflict_groups`, dan endpoint `GET /api/brands/match/{run_id}`.
- **Coding Next.js (`frontend/components/BrandCompare.tsx`):** Bangun kartu/tabel perbandingan kandidat merek (*fit score*, rincian bobot, jarak ke *venue*, dan tanda bentrok kategori).
- **Proposal Teknis:** Tulis Bagian **D.1 (Diagram Arsitektur Sistem)**, **D.4 (Tech Stack & versi library)**, serta gabungkan keempat file di `docs/schemas/` menjadi diagram ERD/skema database untuk **I (Lampiran)**.
- **Luaran Lomba:** Lengkapi 9 bagian `README.md` (termasuk versi *library* & *env vars*), kelola *merge* PR di repo publik, dan jalankan **deployment** (`frontend` & `backend`).

### Anggota 3 — Modul Agen AI, Aktivasi & Persetujuan (`branch: fitur/agen`)
- **Skema Database (`docs/schemas/03_agent_and_assets.sql`):** Rancang DDL untuk tabel `venue_assets`, `agent_runs`, `agent_logs`, dan `activation_bundles` (termasuk `CHECK` status `agent_runs` dan *index* `(run_id, step_order)` di `agent_logs`).
- **Dataset (`backend/seeds/seed_assets.py`):** Buat data inventaris **8–12 aset venue** (slot *booth*, *ad-libs*, banner *e-ticket*, slot kupon) lengkap dengan kuota dan harga dasar.
- **Coding Python (`backend/tools/agent_activation.py`):** Bangun *orchestration loop* memakai SDK LLM (`google-genai` / `openai`), logika *self-correction* (maks. 2 iterasi bila target dana kurang), *tool* `generate_activation_bundle` & `dispatch_sponsorship_offer`, pencatatan `agent_logs`, serta jeda wajib `AWAITING_HUMAN_AUTHORIZATION`.
- **Coding Next.js (`frontend/components/AgentTraceGate.tsx`):** Bangun panel **Live Agent Reasoning Trace** (*polling* `/api/agent/{run_id}` tiap 1–2 detik) dan antarmuka **Approval Gate** (pilih eksklusivitas merek + tombol **Approve & Dispatch**).
- **Proposal Teknis:** Tulis Bagian **D.2 (Alur Kerja Pengguna & Agen)**, **D.3 (Spesifikasi Integrasi AI & daftar tool)**, dan **E (Rencana Pengerjaan)**.
- **Luaran Lomba:** Pimpin pengujian alur *end-to-end* dan rekam **Video Demonstrasi** (*one-take*, 90 detik–3 menit, min. 720p).

### Anggota 4 — Modul Dokumen PDF, Mock Inbox & Uji Coba (`branch: fitur/dokumen`)
- **Skema Database (`docs/schemas/04_documents_and_inbox.sql`):** Rancang DDL untuk tabel `proposals`, `mock_inbox`, dan `coupons` (gunakan `confirmation_token` unik, `CHECK` `redeemed_count <= max_quota`, dan *index* `coupon_code`).
- **Dataset (`backend/seeds/`):** Siapkan *template* teks narasi proposal & klausul MoU sintetis, daftar skenario uji tepi (*edge case* target dana besar / bentrok kategori), dan sampel skenario klaim kupon.
- **Coding Python (`backend/tools/document_tool.py`):** Implementasikan `compile_proposal_and_mou` (generate PDF & unggah ke bucket Supabase `sponsy-documents`), plus endpoint `/api/inbox`, `/api/inbox/{id}/respond`, dan `/api/coupons/redeem`.
- **Coding Next.js (`frontend/components/ProposalInbox.tsx`):** Bangun pratinjau/unduh PDF, tampilan **Mock Sponsor Inbox** (terima/tolak tawaran), dan simulasi penukaran kode kupon sederhana.
- **Proposal Teknis:** Tata **A (Sampul resmi)**, tulis **F (Dampak & Keberlanjutan)**, **G (Kesimpulan & Saran)**, **H (Daftar Pustaka IEEE maks. 1 hal)**, dan **I (Lampiran maks. 5 hal: 3–6 screenshot + potongan kode maks. 10 baris/blok)**; jadilah editor akhir format wajib.
- **Luaran Lomba:** Urus **Surat Pernyataan Orisinalitas** (PDF maks. 2 MB, meterai digital & deklarasi alat bantu AI).

---

## 4. Aturan Git Singkat
Sebelum mulai kerja tiap hari, tarik pembaruan terbaru dari `main`:
```bash
git checkout main
git pull origin main
git checkout fitur/nama-branch-kamu
git merge main
```
Saat satu bagian selesai dan tidak *error*:
```bash
git status        # pastikan .env tidak ikut masuk!
git add .
git commit -m "feat(modul): deskripsi singkat perubahan"
git push origin fitur/nama-branch-kamu
```
Buka **Pull Request** di GitHub setiap 2 hari sekali (dan khusus setelah file `docs/schemas/0X_...sql` masing-masing selesai) untuk digabung bersama ke `main`.