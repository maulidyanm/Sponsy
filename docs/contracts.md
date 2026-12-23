# Kontrak Data, Skema Bersama, Formula, & Endpoint API — Sponsy

Dokumen ini menjadi acuan bersama agar perancangan file SQL (`docs/schemas/01`–`04`) serta implementasi kode Modul 1–4 tetap sinkron dan tidak bentrok *Foreign Key* maupun nama *field*.

> **Catatan Revisi (Sinkronisasi Kode & Modul 4):**
> - Rumus `fit_score` dan output **Tool 3** disamakan dengan implementasi aktual `backend/tools/brand_tool.py`.
> - Output **Tool 2** dilengkapi field dan angka aktual (`included_assets`, `awareness_value`, `conversion_value`, `asset_value`, `exclusive_price`) dari `backend/tools/audience_tool.py`.
> - **ROI tetap wajib ada di setiap paket** melalui proyeksi *Awareness / Media Value* (`estimated_impressions`, `awareness_value`, `asset_value`). Yang bersifat **opsional** adalah **Kode Aktivasi / Kupon** (`include_coupon`) untuk pelacakan **ROI Konversi** tambahan (`redeemed_count`).
> - Bila suatu paket tidak mengaktifkan kode aktivasi (`include_coupon = false`), komponen **`conversion_value` dinolkan** (*Cara 1*) agar sponsor tidak dikenai biaya fitur konversi yang tidak dipakai.
> - Struktur kolom minimal tabel `04_documents_and_inbox.sql` dikunci agar **Tool 5** & **Tool 6** langsung terhubung.

---

## 0. Kesepakatan Nama Tabel, Kolom Kunci, & Pemetaan `docs/schemas/`

Semua anggota wajib mengikuti aturan berikut:
- **Primary Key:** wajib `UUID PRIMARY KEY DEFAULT gen_random_uuid()` (ekstensi `pgcrypto` diaktifkan di `01_audiences.sql`).
- **Privasi Data:** seluruh data audiens dan merek wajib sintetis/anonim (tanpa nama asli, email pribadi, no HP, atau gender).
- **Bucket Storage:** `sponsy-documents` (publik, menyimpan PDF proposal & MoU; database cukup menyimpan URL).
- **Nilai Enum/Status Wajib:**
  - `agent_runs.status`: `'PENDING'`, `'RUNNING'`, `'REPLANNING'`, `'AWAITING_HUMAN_AUTHORIZATION'`, `'APPROVED_DISPATCHING'`, `'COMPLETED'`, `'FAILED'`
  - `activation_bundles.status`: `'PROPOSED'`, `'APPROVED'`, `'REJECTED'`, `'DISPATCHED'`
  - `proposals.status`: `'DRAFT'`, `'DISPATCHED'`, `'ACCEPTED'`, `'DECLINED'`
  - `mock_inbox.status`: `'UNREAD'`, `'OPENED'`, `'ACCEPTED'`, `'DECLINED'`
  - `geo_cache.source`: `'openstreetmap_overpass'`, `'local_cache_fallback'` *(catatan: jika kode `brand_tool.py` mengirim `'overpass_live'`, selaraskan ke `'openstreetmap_overpass'` atau tambahkan `'overpass_live'` ke constraint DB)*

| Urutan Eksekusi | File Skema | Pemilik | Nama Tabel Wajib | Ketergantungan (FK) |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `docs/schemas/01_audiences.sql` | Anggota 1 | `events`, `audiences`, `pricing_rules` | Tidak ada (mandiri) |
| 2 | `docs/schemas/02_brands.sql` | Anggota 2 | `brands`, `geo_cache` | Tidak ada (mandiri) |
| 3 | `docs/schemas/03_agent_and_assets.sql` | Anggota 3 | `venue_assets`, `agent_runs`, `agent_logs`, `activation_bundles` | `events(id)`, `brands(id)` |
| 4 | `docs/schemas/04_documents_and_inbox.sql` | Anggota 4 | `proposals`, `mock_inbox`, `coupons` | `events(id)`, `brands(id)`, `agent_runs(id)`, `activation_bundles(id)` |

### Penyesuaian `activation_bundles` (`03_agent_and_assets.sql`)
- Kolom `discount_offer` dan `coupon_code` wajib **nullable** (boleh `NULL` saat `include_coupon = FALSE`).
- Tambahkan kolom `include_coupon BOOLEAN NOT NULL DEFAULT TRUE`.

### Kolom Wajib `04_documents_and_inbox.sql` (Acuan Anggota 4 & Tool 6)
- **`proposals`**: `id`, `run_id` (FK `agent_runs`), `event_id` (FK `events`), `brand_id` (FK `brands`), `bundle_id` (FK `activation_bundles`), `proposal_pdf_url`, `mou_pdf_url`, `status`, `dispatched_at`, `responded_at`, `response_note`, `created_at`.
- **`mock_inbox`**: `id`, `proposal_id` (FK `proposals`), `brand_id` (FK `brands`), `recipient_email` (diambil dari `brands.sandbox_email`), `subject`, `body_preview`, `status`, `created_at`.
- **`coupons`** *(opsional: 0 atau 1 baris per bundle)*: `id`, `bundle_id` (FK `activation_bundles`), `event_id` (FK `events`), `brand_id` (FK `brands`), `coupon_code` (`UNIQUE` atau `UNIQUE (event_id, coupon_code)`), `offer_text`, `estimated_claims`, `redeemed_count` (default `0`), `created_at`. Hanya dibuat ketika `activation_bundles.include_coupon = TRUE` dan `coupon_code IS NOT NULL`.

---

## 1. Rumus Deterministik & Model ROI (Dihitung Backend Python, Bukan LLM)

### A. Valuasi Paket Sponsorship & Aturan Penyesuaian Kupon (Cara 1)
Rumus dasar **Tool 2** (`audience_tool.py` — estimasi paket penuh termasuk opsi kode aktivasi):
```text
awareness_value  = (Impresi Efektif / 1000) * CPM_kategori
conversion_value = Estimasi Klaim Aktivasi * CPA_target
asset_value      = Nilai Aset Fisik & Digital

Valuasi Penuh (include_coupon = true)  = awareness_value + conversion_value + asset_value
Valuasi Awareness Only (false)         = awareness_value + asset_value   (conversion_value = 0)
```
- Jika merek memilih eksklusivitas sub-kategori (`is_exclusive = true`): kalikan hasil di atas dengan `exclusivity_multiplier` (default `1.25`).
- Rentang negosiasi normal dihitung dari harga yang berlaku: `floor_price = Harga * min_floor_ratio` (default `0.90`), `cap_price = Harga * max_cap_ratio` (default `1.15`).
- Penyesuaian `conversion_value = 0` untuk paket tanpa kode aktivasi dilakukan di **Tool 4** (`agent_tool.py`), tanpa mengubah `audience_tool.py`. Di UI, beri label jelas pada tabel Tool 2 sebagai *"Estimasi Paket Penuh (termasuk opsi kode aktivasi)"*, dan beri keterangan potongan komponen CPA pada kartu brand yang memilih *Awareness Only*.
- Bila tabel `audiences` belum terisi (acara belum membuka penjualan tiket), perhitungan otomatis menggunakan `events.capacity` sebagai proyeksi awal.

### B. Ringkasan ROI Wajib per Paket
| Jenis Paket | ROI Wajib yang Dilaporkan | Metrik Utama |
| :--- | :--- | :--- |
| **Awareness Only (`include_coupon = false`)** | **ROI Eksposur / *Media Value*** | `estimated_impressions`, `awareness_value`, `asset_value`, rasio `(awareness_value + asset_value) / package_price`, serta eksposur booth/panggung/ad-libs/banner |
| **Lengkap (`include_coupon = true`)** | **ROI Eksposur + ROI Konversi** | Semua metrik di atas **ditambah** `estimated_claims`, `conversion_value`, jumlah klaim aktual (`redeemed_count` dari `/api/coupons/redeem`), dan estimasi CPA riil |

### C. Fit Score Merek — Skala 0–100 (`brand_tool.py`)
```text
Fit Score = Minat Audiens (maks 30)
          + Rentang Usia (maks 20)
          + Daya Beli / Spending Tier (maks 20)
          + Kesesuaian Kategori (maks 15)
          + Kedekatan Jarak / Radius (maks 15)
```
- Kecocokan anggaran **tidak** digabung ke angka `fit_score`, melainkan dievaluasi terpisah melalui field `budget_fit` (di Tool 3 memakai acuan harga tier penuh dari `valuation_result["tiers"]` sebagai penyaring konservatif):
  - `'cocok'`: `budget_max >= recommended_price` dan `budget_min <= cap_price`
  - `'bisa_nego'`: `budget_max >= floor_price`
  - `'di_bawah_tier'`: di bawah `floor_price` tier terendah
  - `'perlu_cek'`: `valuation_result` belum tersedia

---

## 2. Kontrak 6 Tool Calling Agen AI

### Tool 1: `query_audience_db` (Anggota 1)
> *Sumber data merupakan agregasi tabel `audiences` (simulasi data historis edisi sebelumnya / proyeksi early bird, anonim tanpa PII dan tanpa gender). Wajib diberi label transparan apakah angka bersumber dari data aktual atau proyeksi kapasitas.*

**Input:**
```json
{
  "event_id": "uuid-event"
}
```
**Output:**
```json
{
  "event_id": "uuid-event",
  "total_attendees": 1500,
  "age_distribution": { "17-20": 0.25, "21-25": 0.55, "26-35": 0.20 },
  "top_cities": [{ "city": "Semarang", "percentage": 78.4 }],
  "spending_tier_ratio": { "low": 0.20, "mid": 0.58, "high": 0.22 },
  "top_interests": [
    { "interest": "kopi", "percentage": 64.0 },
    { "interest": "musik_indie", "percentage": 89.2 },
    { "interest": "streetwear", "percentage": 41.5 }
  ],
  "dominant_persona": "Mahasiswa & pekerja muda di Semarang (21-25 thn), daya beli menengah"
}
```

### Tool 2: `calculate_sponsorship_tiers` (Anggota 1)
> *Menghasilkan valuasi paket penuh (termasuk komponen `conversion_value`).*

**Input:**
```json
{
  "event_id": "uuid-event",
  "target_fund": 25000000,
  "categories": ["F&B", "Gaya Hidup"],
  "audience_summary": {},
  "is_exclusive": false
}
```
**Output:**
```json
{
  "target_fund": 25000000,
  "total_attendees_used": 1500,
  "applied_pricing": {
    "categories": ["F&B", "Gaya Hidup"],
    "avg_cpm": 52500,
    "avg_cpa": 11000,
    "min_floor_ratio": 0.90,
    "max_cap_ratio": 1.15,
    "exclusivity_multiplier": 1.25,
    "is_exclusive": false,
    "source": "supabase_pricing_rules"
  },
  "estimated_total_funding": 25642500,
  "target_coverage_pct": 102.6,
  "tiers": [
    {
      "tier_name": "Title Partner",
      "recommended_slots": 1,
      "recommended_price": 10192500,
      "floor_price": 9173250,
      "cap_price": 11721375,
      "estimated_impressions": 45000,
      "estimated_claims": 180,
      "awareness_value": 2362500,
      "conversion_value": 1980000,
      "asset_value": 5850000,
      "exclusive_price": 12740625,
      "included_assets": [
        "1x Booth Utama (3x3m)",
        "1x Branding Panggung Utama",
        "1x Slot Ad-Libs MC",
        "1x Banner E-Ticket Digital"
      ]
    },
    {
      "tier_name": "Activation Partner",
      "recommended_slots": 2,
      "recommended_price": 5300000,
      "floor_price": 4770000,
      "cap_price": 6095000,
      "estimated_impressions": 20000,
      "estimated_claims": 100,
      "awareness_value": 1050000,
      "conversion_value": 1100000,
      "asset_value": 3150000,
      "exclusive_price": 6625000,
      "included_assets": [
        "1x Booth Standar (2x2m)",
        "1x Slot Ad-Libs MC",
        "1x Banner E-Ticket Digital"
      ]
    },
    {
      "tier_name": "Community Supporter",
      "recommended_slots": 2,
      "recommended_price": 2425000,
      "floor_price": 2182500,
      "cap_price": 2788750,
      "estimated_impressions": 10000,
      "estimated_claims": 50,
      "awareness_value": 525000,
      "conversion_value": 550000,
      "asset_value": 1350000,
      "exclusive_price": 3031250,
      "included_assets": [
        "1x Slot Ad-Libs MC",
        "1x Banner E-Ticket Digital"
      ]
    }
  ]
}
```

### Tool 3: `search_brand_directory` (Anggota 2)
**Input:**
```json
{
  "city": "Semarang",
  "categories": ["F&B", "Gaya Hidup"],
  "radius_meters": 5000,
  "venue_lat": -6.9932,
  "venue_lng": 110.4203,
  "audience_summary": {},
  "valuation_result": {},
  "strict_category": true,
  "prefer_cache": true,
  "min_candidates": 5,
  "limit": 15
}
```
**Output:**
```json
{
  "city": "Semarang",
  "center_coords": { "lat": -6.9932, "lng": 110.4203, "source": "event_coordinates" },
  "radius_meters": 5000,
  "categories": ["F&B", "Gaya Hidup"],
  "brands_source": "supabase_brands",
  "geo_source": "openstreetmap_overpass | overpass_live | local_cache_fallback | local_seed_cache_fallback | brand_directory_only",
  "osm_places_count": 24,
  "total_matched": 6,
  "total_available_in_radius": 6,
  "needs_replan": false,
  "suggested_radius_meters": 5000,
  "candidate_brands": [
    {
      "id": "uuid-brand-1",
      "brand_code": "BRD-001",
      "name": "Kopi Senja Nusantara (Sintetis)",
      "category": "F&B",
      "sub_category": "kedai_kopi",
      "city": "Semarang",
      "lat": -6.9891,
      "lng": 110.4152,
      "distance_km": 1.4,
      "budget_min": 4000000,
      "budget_max": 8000000,
      "budget_fit": "cocok",
      "matched_tier": "Activation Partner",
      "target_age_min": 20,
      "target_age_max": 26,
      "target_interests": ["kopi", "musik_indie"],
      "target_spending_tiers": ["mid", "high"],
      "sandbox_email": "sponsor.kopisenja@example.invalid",
      "is_synthetic": true,
      "fit_score": 88.5,
      "score_breakdown": {
        "interest": 27.0,
        "age": 18.0,
        "spending": 16.0,
        "category": 15.0,
        "distance": 12.5
      },
      "osm_verified": true,
      "has_conflict": true,
      "conflict_with_codes": ["BRD-002"],
      "conflict_sub_category": "kedai_kopi",
      "exclusivity_note": "Bersaing pada sub_category 'kedai_kopi' dengan BRD-002."
    }
  ],
  "conflict_groups": [
    {
      "sub_category": "kedai_kopi",
      "category": "F&B",
      "brand_count": 2,
      "brand_ids": ["uuid-brand-1", "uuid-brand-2"],
      "brand_codes": ["BRD-001", "BRD-002"],
      "brand_names": ["Kopi Senja Nusantara (Sintetis)", "Kopi Pagi Kota (Sintetis)"],
      "recommended_brand_id": "uuid-brand-1",
      "recommended_brand_name": "Kopi Senja Nusantara (Sintetis)",
      "reason": "Terdeteksi 2 merek pesaing pada sub_category 'kedai_kopi'. Pilih salah satu untuk menjaga eksklusivitas kategori."
    }
  ]
}
```
> **Aturan Self-Correction Loop (Anggota 3):** Jika `needs_replan == true` atau total potensi harga paket kandidat terpilih (setelah memperhitungkan grup konflik dan penyesuaian harga `include_coupon`) masih kurang dari `target_fund`, agen mengubah status menjadi `REPLANNING`, menaikkan `radius_meters` (mis. `5000` → `10000` → `20000` atau mengikuti `suggested_radius_meters`), mencatat alasannya di `agent_logs`, lalu memanggil `search_brand_directory` ulang (maks. 2 iterasi, `replan_count <= 2`).

### Tool 4: `generate_activation_bundle` (Anggota 3)
> *Menyusun satu paket penawaran lengkap per merek: fasilitas utama (booth, panggung, ad-libs MC, banner e-ticket) ditambah item opsional **Kode Aktivasi / Kupon** (ramah margin: klaim sampel, bundling, belanja minimum, atau check-in undian).*
> *Jika `include_coupon = false`, maka `conversion_value = 0` (harga paket turun ke `awareness_value + asset_value` sebelum pengali eksklusivitas), `discount_offer = null`, `coupon_code = null`, dan `estimated_claims = 0` — namun `roi_summary` eksposur tetap wajib terisi. Field `roi_summary` disimpan pada respons API dan `agent_logs.metadata_json` / `pitch_rationale` (tanpa menambah kolom baru di tabel `activation_bundles`).*

**Input:**
```json
{
  "run_id": "uuid-run",
  "event_id": "uuid-event",
  "tiers": [],
  "candidate_brands": [],
  "include_coupon_default": true
}
```
**Output:**
```json
{
  "bundles": [
    {
      "bundle_id": "uuid-bundle",
      "brand_id": "uuid-brand-1",
      "tier_name": "Activation Partner",
      "package_price": 5300000,
      "is_exclusive": false,
      "allocated_assets": [
        { "asset_code": "BOOTH-STD-2X2", "asset_name": "Booth Standar (2x2m)", "qty": 1 },
        { "asset_code": "MC-ADLIBS", "asset_name": "Slot Ad-Libs MC", "qty": 1 },
        { "asset_code": "ETICKET-BANNER", "asset_name": "Banner E-Ticket Digital", "qty": 1 }
      ],
      "activation_idea": "Sudut seduh interaktif (mini tasting bar) dengan scan QR e-ticket untuk registrasi pengunjung.",
      "pitch_rationale": "Mayoritas audiens berusia 21-25 thn dengan minat kopi 64% dan lokasi merek berjarak 1,4 km dari venue.",
      "include_coupon": true,
      "discount_offer": "Gratis upsize khusus pemegang e-ticket (min. transaksi Rp30.000) — opsional",
      "coupon_code": "SPONSY-SENJA-20",
      "estimated_claims": 100,
      "roi_summary": {
        "roi_mode": "awareness_and_conversion",
        "estimated_impressions": 20000,
        "awareness_value": 1050000,
        "asset_value": 3150000,
        "conversion_value": 1100000,
        "estimated_claims": 100,
        "media_value_ratio": 0.79,
        "note": "Nilai eksposur Rp4.200.000 + potensi konversi Rp1.100.000."
      },
      "status": "PROPOSED"
    },
    {
      "bundle_id": "uuid-bundle-2",
      "brand_id": "uuid-brand-4",
      "tier_name": "Activation Partner",
      "package_price": 4200000,
      "is_exclusive": false,
      "allocated_assets": [
        { "asset_code": "BOOTH-STD-2X2", "asset_name": "Booth Standar (2x2m)", "qty": 1 },
        { "asset_code": "MC-ADLIBS", "asset_name": "Slot Ad-Libs MC", "qty": 1 },
        { "asset_code": "ETICKET-BANNER", "asset_name": "Banner E-Ticket Digital", "qty": 1 }
      ],
      "activation_idea": "Area pamer produk (showcase corner) & konsultasi singkat di booth tanpa program diskon.",
      "pitch_rationale": "Brand fokus pada citra premium dan eksposur audiens muda di sekitar venue; komponen CPA dinolkan.",
      "include_coupon": false,
      "discount_offer": null,
      "coupon_code": null,
      "estimated_claims": 0,
      "roi_summary": {
        "roi_mode": "awareness_only",
        "estimated_impressions": 20000,
        "awareness_value": 1050000,
        "asset_value": 3150000,
        "conversion_value": 0,
        "estimated_claims": 0,
        "media_value_ratio": 1.00,
        "note": "Tanpa Kode Aktivasi — komponen CPA (-Rp1.100.000) dinolkan; fokus ROI eksposur/media value."
      },
      "status": "PROPOSED"
    }
  ]
}
```

### Tool 5: `compile_proposal_and_mou` (Anggota 4)
> *Mencetak Proposal PDF & MoU ke bucket `sponsy-documents` berdasarkan `package_price`, `allocated_assets`, `activation_idea`, dan `roi_summary` dari Tool 4 (tanpa menghitung ulang dari rumus penuh Tool 2).*
> *Seluruh fasilitas utama ditampilkan dalam satu tabel hak sponsor, disertai bagian **Proyeksi ROI**. Baris **Kode Aktivasi / Kupon** hanya dicetak aktif (dan hanya dicatat ke tabel `coupons`) apabila `include_coupon == true` dan `coupon_code != null`.*

**Input:**
```json
{
  "run_id": "uuid-run",
  "event_id": "uuid-event",
  "bundles": []
}
```
**Output:**
```json
{
  "proposals": [
    {
      "proposal_id": "uuid-proposal",
      "brand_id": "uuid-brand-1",
      "bundle_id": "uuid-bundle",
      "proposal_pdf_url": "https://<project>.supabase.co/storage/v1/object/public/sponsy-documents/...",
      "mou_pdf_url": "https://<project>.supabase.co/storage/v1/object/public/sponsy-documents/...",
      "status": "DRAFT"
    }
  ]
}
```

### Checkpoint Human-in-the-Loop (WAJIB)
Setelah Tool 5 selesai (atau dilewati sementara dengan stub bila modul 4 belum aktif), `agent_runs.status` berhenti di **`AWAITING_HUMAN_AUTHORIZATION`**. Tool 6 **dilarang** berjalan sebelum endpoint `POST /api/agent/{run_id}/approve` dipanggil manusia.

### Tool 6: `dispatch_sponsorship_offer` (Anggota 3 → tulis ke `proposals` & `mock_inbox`)
**Input:**
```json
{
  "run_id": "uuid-run",
  "approved_brand_ids": ["uuid-brand-1", "uuid-brand-3"],
  "approval_notes": "Prioritaskan Kopi Senja untuk eksklusivitas kedai kopi."
}
```
**Output:**
```json
{
  "dispatched_count": 2,
  "inbox_entries": [
    {
      "proposal_id": "uuid-proposal",
      "brand_id": "uuid-brand-1",
      "brand_name": "Kopi Senja Nusantara (Sintetis)",
      "status": "DISPATCHED"
    }
  ]
}
```

---

## 3. Daftar Endpoint FastAPI Utama

| Method | Path | Pemilik | Fungsi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/events` | Anggota 1 | Simpan misi acara baru |
| `POST` | `/api/events/{event_id}/audiences/upload` | Anggota 1 | Unggah CSV pembeli tiket sintetis / proyeksi historis |
| `GET` | `/api/events/{event_id}/audience-summary` | Anggota 1 | Ringkasan audiens & estimasi tier penuh (query opsional: `is_exclusive`) |
| `GET` | `/api/brands/match/{run_id}` | Anggota 2 | Kandidat merek, `fit_score`, `budget_fit`, & konflik (query opsional: `radius_meters`, `refresh`, `prefer_cache`, `strict_category`, `limit`) |
| `POST` | `/api/agent/run` | Anggota 3 | Mulai orkestrasi agen (mengembalikan `run_id`) |
| `GET` | `/api/agent/{run_id}` | Anggota 3 | Status run, `agent_logs`, & `activation_bundles` (*polling* UI) |
| `POST` | `/api/agent/{run_id}/approve` | Anggota 3 | Gerbang HITL: validasi & pemicu `dispatch_sponsorship_offer` |
| `GET` | `/api/inbox` | Anggota 4 | Daftar penawaran terkirim di *Mock Sponsor Inbox* |
| `POST` | `/api/inbox/{proposal_id}/respond` | Anggota 4 | Simulasi sponsor menerima/menolak tawaran |
| `POST` | `/api/coupons/redeem` | Anggota 4 | *(Opsional)* Simulasi klaim kode aktivasi / kupon untuk *tracking* ROI Konversi paket dengan `include_coupon = true` |