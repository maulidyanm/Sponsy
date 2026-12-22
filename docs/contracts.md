# Kontrak Data, Skema Bersama, Formula, & Endpoint API — Sponsy

Dokumen ini menjadi acuan bersama agar perancangan file SQL (`docs/schemas/01`–`04`) serta implementasi kode Modul 1–4 dapat dikerjakan secara paralel tanpa saling menunggu atau bentrok *Foreign Key*.

## 0. Kesepakatan Nama Tabel & Pemetaan `docs/schemas/`

Semua anggota wajib mengikuti aturan berikut saat merancang DDL masing-masing:
- **Primary Key:** wajib `UUID PRIMARY KEY DEFAULT gen_random_uuid()` (ekstensi `pgcrypto` diaktifkan di `01_audiences.sql`).
- **Bucket Storage:** `sponsy-documents` (publik, menyimpan PDF proposal & MoU; database cukup menyimpan URL).
- **Nilai Enum/Status Wajib:**
  - `agent_runs.status`: `'PENDING'`, `'RUNNING'`, `'REPLANNING'`, `'AWAITING_HUMAN_AUTHORIZATION'`, `'APPROVED_DISPATCHING'`, `'COMPLETED'`, `'FAILED'`
  - `proposals.status`: `'DRAFT'`, `'DISPATCHED'`, `'ACCEPTED'`, `'DECLINED'`
  - `mock_inbox.status`: `'UNREAD'`, `'OPENED'`, `'ACCEPTED'`, `'DECLINED'`

| Urutan Eksekusi | File Skema | Pemilik | Nama Tabel Wajib | Ketergantungan (FK) |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `docs/schemas/01_audiences.sql` | Anggota 1 | `events`, `audiences`, `pricing_rules` | Tidak ada (mandiri) |
| 2 | `docs/schemas/02_brands.sql` | Anggota 2 | `brands`, `geo_cache` | Tidak ada (mandiri) |
| 3 | `docs/schemas/03_agent_and_assets.sql` | Anggota 3 | `venue_assets`, `agent_runs`, `agent_logs`, `activation_bundles` | `events(id)`, `brands(id)` |
| 4 | `docs/schemas/04_documents_and_inbox.sql` | Anggota 4 | `proposals`, `mock_inbox`, `coupons` | `events(id)`, `brands(id)`, `agent_runs(id)`, `activation_bundles(id)` |

---

## 1. Rumus Deterministik (Dihitung Backend Python, Bukan LLM)

### A. Valuasi Paket Sponsorship
```text
Valuasi Paket = ((Impresi Efektif / 1000) * CPM_kategori)
              + (Estimasi Klaim Kupon * CPA_target)
              + Nilai Aset Fisik
```
- Rentang negosiasi normal: `floor_price = Valuasi * 0.90`, `cap_price = Valuasi * 1.15`.
- Jika merek memilih eksklusivitas sub-kategori: kalikan dengan `exclusivity_multiplier` (default `1.25`).

### B. Fit Score Merek (Skala 0–100)
```text
Fit Score = (0.35 * S_demografi) + (0.25 * S_kategori) + (0.20 * S_anggaran) + (0.20 * S_radius)
```
Setiap komponen bernilai `0` sampai `100`.

---

## 2. Kontrak 6 Tool Calling Agen AI

### Tool 1: `query_audience_db` (Anggota 1)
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
  "dominant_persona": "Mahasiswa & pekerja muda Semarang (21-25 thn), daya beli menengah"
}
```

### Tool 2: `calculate_sponsorship_tiers` (Anggota 1)
**Input:**
```json
{
  "event_id": "uuid-event",
  "target_fund": 25000000,
  "categories": ["F&B", "Gaya Hidup"],
  "audience_summary": {}
}
```
**Output:**
```json
{
  "target_fund": 25000000,
  "tiers": [
    {
      "tier_name": "Title Partner",
      "recommended_slots": 1,
      "recommended_price": 10000000,
      "floor_price": 9000000,
      "cap_price": 11500000,
      "estimated_impressions": 45000,
      "estimated_claims": 180
    },
    {
      "tier_name": "Activation Partner",
      "recommended_slots": 2,
      "recommended_price": 5000000,
      "floor_price": 4500000,
      "cap_price": 5750000,
      "estimated_impressions": 20000,
      "estimated_claims": 100
    },
    {
      "tier_name": "Community Supporter",
      "recommended_slots": 2,
      "recommended_price": 2500000,
      "floor_price": 2250000,
      "cap_price": 2875000,
      "estimated_impressions": 10000,
      "estimated_claims": 50
    }
  ]
}
```

### Tool 3: `search_brand_directory` (Anggota 2)
**Input:**
```json
{
  "event_id": "uuid-event",
  "city": "Semarang",
  "lat": -6.9932,
  "lng": 110.4203,
  "radius_meters": 5000,
  "categories": ["F&B", "Gaya Hidup"],
  "audience_summary": {},
  "min_fit_score": 65,
  "limit": 8
}
```
**Output:**
```json
{
  "geo_source": "openstreetmap_overpass | local_cache_fallback",
  "total_matched": 6,
  "candidates": [
    {
      "brand_id": "uuid-brand-1",
      "name": "Kopi Senja Nusantara (Sintetis)",
      "category": "F&B",
      "sub_category": "kedai_kopi",
      "distance_km": 1.4,
      "budget_range": [4000000, 8000000],
      "fit_score": 88.5,
      "fit_breakdown": {
        "demografi": 92,
        "kategori": 90,
        "anggaran": 85,
        "radius": 82
      },
      "reason": "Target usia 20-26 tahun sesuai 72% pembeli tiket."
    }
  ],
  "conflict_groups": [
    {
      "sub_category": "kedai_kopi",
      "brand_ids": ["uuid-brand-1", "uuid-brand-2"],
      "message": "Terdeteksi 2 merek kedai kopi yang bersaing; perlu validasi eksklusivitas."
    }
  ]
}
```
> **Aturan Self-Correction Loop (Anggota 3):** Jika total potensi anggaran kandidat terpilih < `target_fund` (atau setelah dikurangi duplikat konflik masih kurang), agen menaikkan `radius_meters` (misal ke `10000`) atau menurunkan `min_fit_score` sedikit dan memanggil `search_brand_directory` ulang (maks. 2 iterasi, `replan_count <= 2`) sebelum berhenti di `AWAITING_HUMAN_AUTHORIZATION`.

### Tool 4: `generate_activation_bundle` (Anggota 3)
**Input:**
```json
{
  "run_id": "uuid-run",
  "event_id": "uuid-event",
  "tiers": [],
  "candidates": []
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
      "package_price": 5000000,
      "discount_offer": "Diskon 20% khusus pemegang e-ticket (min. Rp30.000)",
      "coupon_code": "SPONSY-SENJA-20",
      "estimated_claims": 100,
      "allocated_assets": [
        { "asset_code": "BOOTH-A", "qty": 1 },
        { "asset_code": "ETICKET-BANNER", "qty": 1 }
      ]
    }
  ]
}
```

### Tool 5: `compile_proposal_and_mou` (Anggota 4)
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
      "proposal_pdf_url": "https://<project>.supabase.co/storage/v1/object/public/sponsy-documents/...",
      "mou_pdf_url": "https://<project>.supabase.co/storage/v1/object/public/sponsy-documents/...",
      "status": "DRAFT"
    }
  ]
}
```

### Checkpoint Human-in-the-Loop (WAJIB)
Setelah Tool 5 selesai, `agent_runs.status` berhenti di **`AWAITING_HUMAN_AUTHORIZATION`**. Tool 6 **dilarang** berjalan sebelum endpoint persetujuan dipanggil manusia.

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
    { "proposal_id": "uuid-proposal", "brand_name": "Kopi Senja Nusantara (Sintetis)", "status": "DISPATCHED" }
  ]
}
```

---

## 3. Daftar Endpoint FastAPI Utama

| Method | Path | Pemilik | Fungsi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/events` | Anggota 1 | Simpan misi acara baru |
| `POST` | `/api/events/{event_id}/audiences/upload` | Anggota 1 | Unggah CSV pembeli tiket sintetis |
| `GET` | `/api/events/{event_id}/audience-summary` | Anggota 1 | Ambil ringkasan audiens & estimasi tier |
| `GET` | `/api/brands/match/{run_id}` | Anggota 2 | Ambil kandidat merek, fit score, & konflik |
| `POST` | `/api/agent/run` | Anggota 3 | Mulai orkestrasi agen (mengembalikan `run_id`) |
| `GET` | `/api/agent/{run_id}` | Anggota 3 | Status run + daftar `agent_logs` (*polling* UI) |
| `POST` | `/api/agent/{run_id}/approve` | Anggota 3 | Gerbang HITL: validasi & pemicu `dispatch_sponsorship_offer` |
| `GET` | `/api/inbox` | Anggota 4 | Daftar penawaran terkirim di *Mock Sponsor Inbox* |
| `POST` | `/api/inbox/{proposal_id}/respond` | Anggota 4 | Simulasi sponsor menerima/menolak tawaran |
| `POST` | `/api/coupons/redeem` | Anggota 4 | Simulasi penukaran kupon untuk *tracking* ROI |