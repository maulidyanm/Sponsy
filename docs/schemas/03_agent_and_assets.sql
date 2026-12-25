-- =====================================================================
-- 03_agent_and_assets.sql | Pemilik: Anggota 3 (Modul Agen AI, Aktivasi & HITL)
-- Urutan eksekusi: KETIGA (WAJIB jalankan 01_audiences.sql & 02_brands.sql dulu)
-- =====================================================================
--
-- ATURAN SERAGAM TIM (WAJIB):
-- 1. Primary key semua tabel wajib: UUID PRIMARY KEY DEFAULT gen_random_uuid()
-- 2. Pastikan tipe Foreign Key cocok (UUID) dengan events(id) & brands(id).
-- 3. Jangan ubah nama tabel utama agar file 04_documents_and_inbox.sql tetap nyambung.
--
-- TABEL YANG HARUS KAMU RANCANG:
--
-- 1. venue_assets
--    Inventaris aset sponsor milik acara (booth, ad-lib, banner e-ticket, slot kupon).
--    Relasi (FK): event_id -> events(id) ON DELETE CASCADE
--    Pertimbangkan kolom: id, event_id, asset_code, asset_name, asset_type,
--    total_quota, available_quota, base_price, description, created_at.
--    Constraint: kuota tidak boleh negatif (available <= total).
--
-- 2. agent_runs
--    State utama setiap sesi kerja agen & gerbang Human-in-the-Loop.
--    Relasi (FK): event_id -> events(id) ON DELETE CASCADE
--    Pertimbangkan kolom: id, event_id, user_prompt, status, audience_summary (JSONB),
--    valuation_result (JSONB), candidate_brands (JSONB), conflict_groups (JSONB),
--    replan_count, approved_brand_ids (JSONB), approval_notes, approved_at,
--    error_message, created_at, updated_at.
--    Constraint status (CHECK): wajib memuat 'PENDING', 'RUNNING', 'REPLANNING',
--    'AWAITING_HUMAN_AUTHORIZATION', 'APPROVED_DISPATCHING', 'COMPLETED', 'FAILED'.
--
-- 3. agent_logs
--    Riwayat tiap langkah untuk panel Live Agent Reasoning Trace (polling UI).
--    Relasi (FK): run_id -> agent_runs(id) ON DELETE CASCADE
--    Pertimbangkan kolom: id, run_id, step_order, phase ('reasoning'/'tool_call'/
--    'replan'/'checkpoint'/'dispatch'), tool_name, thought_summary,
--    input_payload (JSONB), output_payload (JSONB), status, created_at.
--    Index: (run_id, step_order) agar pembacaan urut cepat.
--
-- 4. activation_bundles
--    Hasil Tool 4: paket aktivasi, alokasi aset, & estimasi ROI per merek kandidat.
--    Relasi (FK):
--      - run_id   -> agent_runs(id) ON DELETE CASCADE
--      - brand_id -> brands(id) ON DELETE CASCADE
--    Pertimbangkan kolom: id, run_id, brand_id, tier_name, package_price,
--    discount_offer, estimated_claims, projected_roi_notes,
--    allocated_assets (JSONB), is_selected, created_at.
--
-- TODO Anggota 3: Tulis query DDL (CREATE TABLE & CREATE INDEX) di bawah baris ini.
-- =====================================================================

-- =====================================================================
-- 03_agent_and_assets.sql | Pemilik: Anggota 3 (Modul Otak Agen AI & Aset)
-- Urutan eksekusi: KETIGA (setelah 01_audiences.sql & 02_brands.sql)
-- Ketergantungan FK: events(id), brands(id)
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- TABEL 1: venue_assets
-- Inventaris aset fisik & digital acara untuk alokasi di Tool 4
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS venue_assets (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id      UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    asset_code    TEXT NOT NULL,
    asset_name    TEXT NOT NULL,
    asset_type    TEXT NOT NULL DEFAULT 'fisik'
                  CHECK (asset_type IN ('fisik', 'digital', 'aktivasi')),
    unit_value    BIGINT NOT NULL DEFAULT 0 CHECK (unit_value >= 0),
    total_qty     INTEGER NOT NULL DEFAULT 1 CHECK (total_qty > 0),
    allocated_qty INTEGER NOT NULL DEFAULT 0 CHECK (allocated_qty >= 0),
    description   TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_venue_assets_event_code UNIQUE (event_id, asset_code),
    CONSTRAINT chk_venue_assets_qty CHECK (allocated_qty <= total_qty)
);

CREATE INDEX IF NOT EXISTS idx_venue_assets_event_id
    ON venue_assets (event_id);

-- ---------------------------------------------------------------------
-- TABEL 2: agent_runs
-- Snapshot state orkestrasi agen AI, terhubung ke GET /api/brands/match/{run_id}
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agent_runs (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id             UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    status               TEXT NOT NULL DEFAULT 'PENDING'
                         CHECK (status IN (
                             'PENDING',
                             'RUNNING',
                             'REPLANNING',
                             'AWAITING_HUMAN_AUTHORIZATION',
                             'APPROVED_DISPATCHING',
                             'COMPLETED',
                             'FAILED'
                         )),
    replan_count         INTEGER NOT NULL DEFAULT 0
                         CHECK (replan_count BETWEEN 0 AND 2),
    search_radius_meters INTEGER NOT NULL DEFAULT 5000
                         CHECK (search_radius_meters > 0),
    target_fund          BIGINT CHECK (target_fund IS NULL OR target_fund > 0),
    is_exclusive         BOOLEAN NOT NULL DEFAULT FALSE,
    geo_source           TEXT,
    audience_summary     JSONB NOT NULL DEFAULT '{}'::jsonb
                         CHECK (jsonb_typeof(audience_summary) = 'object'),
    valuation_result     JSONB NOT NULL DEFAULT '{}'::jsonb
                         CHECK (jsonb_typeof(valuation_result) = 'object'),
    candidate_brands     JSONB NOT NULL DEFAULT '[]'::jsonb
                         CHECK (jsonb_typeof(candidate_brands) = 'array'),
    conflict_groups      JSONB NOT NULL DEFAULT '[]'::jsonb
                         CHECK (jsonb_typeof(conflict_groups) = 'array'),
    approved_brand_ids   JSONB NOT NULL DEFAULT '[]'::jsonb
                         CHECK (jsonb_typeof(approved_brand_ids) = 'array'),
    approval_notes       TEXT,
    approved_at          TIMESTAMPTZ,
    error_message        TEXT,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_runs_event_id
    ON agent_runs (event_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_agent_runs_status
    ON agent_runs (status);

-- ---------------------------------------------------------------------
-- TABEL 3: agent_logs
-- Jejak langkah agen (Live Agent Reasoning Trace) untuk polling UI
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agent_logs (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id        UUID NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
    step_order    INTEGER NOT NULL CHECK (step_order > 0),
    phase         TEXT NOT NULL
                  CHECK (phase IN (
                      'PLAN',
                      'TOOL_CALL',
                      'OBSERVATION',
                      'REPLAN',
                      'HUMAN_GATE',
                      'DISPATCH',
                      'DONE',
                      'ERROR'
                  )),
    tool_name     TEXT,
    status        TEXT NOT NULL DEFAULT 'INFO'
                  CHECK (status IN ('INFO', 'RUNNING', 'SUCCESS', 'WARNING', 'ERROR')),
    message       TEXT NOT NULL,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb
                  CHECK (jsonb_typeof(metadata_json) = 'object'),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_logs_run_order
    ON agent_logs (run_id, step_order ASC, created_at ASC);

-- ---------------------------------------------------------------------
-- TABEL 4: activation_bundles
-- Paket aktivasi, ide kupon, & alokasi aset hasil Tool 4 (acuan FK file 04)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS activation_bundles (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id           UUID NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
    event_id         UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    brand_id         UUID NOT NULL REFERENCES brands(id) ON DELETE RESTRICT,
    tier_name        TEXT NOT NULL,
    package_price    BIGINT NOT NULL CHECK (package_price > 0),
    is_exclusive     BOOLEAN NOT NULL DEFAULT FALSE,
    include_coupon   BOOLEAN NOT NULL DEFAULT TRUE,
    discount_offer   TEXT,
    coupon_code      TEXT,
    estimated_claims INTEGER NOT NULL DEFAULT 0 CHECK (estimated_claims >= 0),
    allocated_assets JSONB NOT NULL DEFAULT '[]'::jsonb
                     CHECK (jsonb_typeof(allocated_assets) = 'array'),
    activation_idea  TEXT,
    pitch_rationale  TEXT,
    status           TEXT NOT NULL DEFAULT 'PROPOSED'
                     CHECK (status IN ('PROPOSED', 'APPROVED', 'REJECTED', 'DISPATCHED')),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_activation_bundles_run_brand UNIQUE (run_id, brand_id),
    CONSTRAINT uq_activation_bundles_run_coupon UNIQUE (run_id, coupon_code)
);

CREATE INDEX IF NOT EXISTS idx_activation_bundles_run_id
    ON activation_bundles (run_id);

CREATE INDEX IF NOT EXISTS idx_activation_bundles_event_id
    ON activation_bundles (event_id);

CREATE INDEX IF NOT EXISTS idx_activation_bundles_brand_id
    ON activation_bundles (brand_id);

CREATE INDEX IF NOT EXISTS idx_activation_bundles_coupon_code
    ON activation_bundles (coupon_code);
