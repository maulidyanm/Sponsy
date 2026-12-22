# Sponsy — Agentic AI Sponsorship Strategist & Deal Orchestrator

**Sponsy** adalah aplikasi web berbasis *Agentic AI* yang membantu tim *partnership* dan *sponsorship* pada *Event Organizer* (EO) festival independen, promotor lokal, serta acara komunitas/kampus merancang penawaran sponsor berbasis data audiens secara terukur—lengkap dengan mekanisme eksekusi *tool calling* otonom dan gerbang persetujuan manusia (*human-in-the-loop*).

Proyek ini dikembangkan untuk cabang **Software Development — Tech League 2026** (GDG on Campus IPB University) dengan tema *"Agentic Era: Human-AI Collaboration in the Digital Economy"*.

---

## 2. Key Features
- **Profiling Audiens & Valuasi Berbasis Data:** Menganalisis data pembeli tiket sintetis dan menghitung nilai wajar paket sponsor secara deterministik (CPM/CPA + nilai aset fisik), bukan perkiraan subjektif.
- **Pencocokan Merek Lokal (*Hybrid Geo + Registry*):** Memadukan pemetaan lokasi bisnis sekitar *venue* (OpenStreetMap Overpass API dengan *fallback cache* lokal) dan *B2B Sponsorship Registry* sintetis untuk menghitung *fit score*.
- **Siklus Agen Otonom & *Self-Correction Loop*:** Memecah instruksi tingkat tinggi menjadi 5+1 *tool calling* terprogram, dilengkapi penyesuaian ulang otomatis saat target dana belum terpenuhi dan panel **Live Agent Reasoning Trace**.
- **Gerbang Kendali Manusia (*Human-in-the-Loop Approval Gate*):** Menghentikan eksekusi pada status `AWAITING_HUMAN_AUTHORIZATION` agar tim EO dapat memvalidasi konflik eksklusivitas kategori merek dan meninjau draf MoU sebelum penawaran dikirim.
- **Kompilasi PDF & *Trackable ROI*:** Menghasilkan draf proposal dan MoU berformat PDF secara otomatis, mengirimkannya ke *Mock Sponsor Inbox*, dan mendukung simulasi klaim kupon digital terlacak.

---

## 3. Tech Stack
- **Frontend:** Next.js *(isi versi dari `frontend/package.json`)*, TypeScript, Tailwind CSS
- **Backend & Agent Orchestrator:** Python *(isi versi)*, FastAPI, Uvicorn, SDK LLM *(Gemini/OpenAI — isi nama & versi dari `backend/requirements.txt`)*
- **Database & Storage:** PostgreSQL & Object Storage (Supabase)
- **Geospatial API:** OpenStreetMap Overpass API *(dengan fallback cache lokal)*
- **PDF Generator:** *(isi pustaka yang dipakai, mis. ReportLab / WeasyPrint)*

---

## 4. System Prerequisites
Pastikan perangkat lokal sudah terpasang:
- **Git** (terbaru)
- **Node.js** versi **LTS** (beserta `npm`)
- **Python** versi **3.10+** (centang *Add Python to PATH* saat instalasi di Windows)
- Akses ke proyek **Supabase** dan **API Key LLM** (Gemini / OpenAI)

---

## 5. Environment Variables
Salin berkas `.env.example` menjadi `.env` pada masing-masing folder (`backend/` dan `frontend/`). **Jangan pernah mengunggah file `.env` ke GitHub.**

### `backend/.env`
```env
GEMINI_API_KEY=your_gemini_api_key_here
SUPABASE_URL=your_supabase_project_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

### `frontend/.env.local`
```env
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
```

---

## 6. Getting Started (Cloning & Menjalankan Lokal)

### A. Clone Repositori
```bash
git clone [https://github.com/maulidyanm/Sponsy.git](https://github.com/maulidyanm/Sponsy.git)
cd Sponsy
```

### B. Setup Database & Storage (Supabase)
*(Untuk setup proyek baru / reproduksi lokal setelah skema di `docs/schemas/` terisi lengkap)*
1. Buka **SQL Editor** di proyek Supabase dan jalankan berkas pada `docs/schemas/` secara berurutan:
   - `01_audiences.sql` dan `02_brands.sql` terlebih dahulu *(keduanya mandiri)*
   - `03_agent_and_assets.sql`
   - `04_documents_and_inbox.sql`
2. Buat *bucket* publik di **Storage** dengan nama **`sponsy-documents`** untuk menyimpan file PDF proposal dan MoU.
3. *(Opsional)* Jalankan skrip *seeder* data sintetis di `backend/seeds/` setelah tabel terbentuk.

### C. Setup & Jalankan Backend (Terminal 1)
```bash
cd backend
python -m venv .venv
```
Aktifkan *virtual environment*:
- **Windows (PowerShell):** `.venv\Scripts\Activate.ps1`
- **Windows (CMD):** `.venv\Scripts\activate.bat`
- **macOS / Linux:** `source .venv/bin/activate`

Lalu pasang dependensi, buat file `.env`, dan nyalakan server:
```bash
pip install -r requirements.txt
# Salin .env.example menjadi .env lalu isi nilai kredensial dari ketua tim
uvicorn main:app --reload --port 8000
```
Cek `http://localhost:8000` — seharusnya muncul `{"status":"ok","app":"Sponsy API ready"}`.

### D. Setup & Jalankan Frontend (Terminal 2)
Buka terminal baru dari folder utama `Sponsy`:
```bash
cd frontend
npm install
# Salin .env.example menjadi .env.local lalu isi nilai kredensial
npm run dev
```
Buka `http://localhost:3000` di peramban.

*(Catatan internal tim: setelah instalasi berhasil, baca panduan pembagian tugas dan urutan pengisian `docs/schemas/` di [`docs/TEAM_GUIDE.md`](docs/TEAM_GUIDE.md) serta kesepakatan data di [`docs/contracts.md`](docs/contracts.md).)*

---

## 7. Usage Example
1. Pilih skenario demo (misalnya **Festival Musik Indie Semarang — 1.500 penonton**) atau unggah berkas CSV audiens sintetis.
2. Masukkan target dana sponsor (mis. **Rp25.000.000**) dan kategori merek (**F&B**, **Gaya Hidup**), lalu jalankan agen.
3. Pantau eksekusi *tool calling* secara langsung pada panel **Live Agent Reasoning Trace**.
4. Saat sistem berhenti di **`AWAITING_HUMAN_AUTHORIZATION`**, selesaikan konflik eksklusivitas merek (mis. pilih satu di antara dua kedai kopi lokal) dan tinjau draf PDF proposal/MoU.
5. Klik **Approve & Dispatch** untuk mengirim penawaran ke **Mock Sponsor Inbox**, lalu uji simulasi penerimaan sponsor dan klaim kode kupon unik.

---

## 8. Demo Credentials & Live Deployment
- **Live URL:** *(akan diperbarui saat deployment selesai)*
- **Akses Demo:** Aplikasi menyediakan mode skenario demo siap pakai tanpa hambatan *login* *(atau isi kredensial akun demo jika menggunakan login)*.

---

## 9. License & Acknowledgments
- **Lisensi Kode:** MIT License *(sesuaikan jika tim memilih lisensi lain)*.
- **Data & Privasi:** Seluruh data audiens, profil anggaran merek, dan alamat email pada aplikasi ini merupakan **data sintetis/fiktif** untuk keperluan simulasi dan penjurian Tech League 2026.
- **Atribusi Data Terbuka:** Pemetaan lokasi bisnis sekitar *venue* memanfaatkan data **OpenStreetMap** melalui Overpass API (© kontributor OpenStreetMap, berlisensi ODbL).
- **Deklarasi Alat Bantu AI:** *(tuliskan daftar asisten AI yang dipakai selama pengembangan sesuai Surat Pernyataan Orisinalitas)*.