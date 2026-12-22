-- =====================================================================
-- 01_audiences.sql | Pemilik: Anggota 1 (Modul Audiens & Valuasi)
-- Urutan eksekusi: PERTAMA (mandiri, tidak bergantung file lain)
-- =====================================================================
--
-- ATURAN SERAGAM TIM (WAJIB):
-- 1. Aktifkan ekstensi UUID di baris paling atas (CREATE EXTENSION pgcrypto).
-- 2. Primary key semua tabel wajib: UUID PRIMARY KEY DEFAULT gen_random_uuid()
-- 3. Jangan ubah nama tabel utama agar Foreign Key dari file 03 & 04 tetap nyambung.
-- 4. Seluruh data pembeli tiket wajib anonim/sintetis (tanpa nama/email/no HP asli).
--
-- TABEL YANG HARUS KAMU RANCANG:
--
-- 1. events
--    Menyimpan misi/parameter acara dari input user.
--    Pertimbangkan kolom: id, title, event_type, city, venue_name, venue_lat,
--    venue_lng, capacity, target_fund, target_categories (JSONB), event_date,
--    is_demo, created_at.
--    Constraint yang perlu dipikirkan: capacity & target_fund harus > 0.
--
-- 2. audiences
--    Menyimpan 1.500 profil audiens sintetis per acara.
--    Relasi (FK): event_id -> events(id) ON DELETE CASCADE
--    Pertimbangkan kolom: id, event_id, attendee_code, age, city, occupation,
--    spending_tier ('low'/'mid'/'high'), ticket_tier, interests (JSONB), created_at.
--    Constraint & index: batas rentang usia yang masuk akal, index di event_id.
--
-- 3. pricing_rules
--    Menyimpan acuan tarif CPM/CPA per kategori industri untuk Tool 2.
--    Pertimbangkan kolom: id, category (UNIQUE), base_cpm, base_cpa,
--    min_floor_ratio (mis. 0.90), max_cap_ratio (mis. 1.15),
--    exclusivity_multiplier (mis. 1.25), updated_at.
--
-- TODO Anggota 1: Tulis query DDL (CREATE TABLE & CREATE INDEX) di bawah baris ini.
-- =====================================================================

-- 1. Aktifkan ekstensi untuk gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- TABEL 1: events
-- Menyimpan misi/parameter acara dari input user (POST /api/events)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS events (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title             TEXT NOT NULL,
    event_type        TEXT NOT NULL DEFAULT 'Festival Musik / Kreatif',
    city              TEXT NOT NULL,
    venue_name        TEXT,
    venue_lat         DOUBLE PRECISION CHECK (venue_lat BETWEEN -90 AND 90),
    venue_lng         DOUBLE PRECISION CHECK (venue_lng BETWEEN -180 AND 180),
    capacity          INTEGER NOT NULL CHECK (capacity > 0),
    target_fund       BIGINT NOT NULL CHECK (target_fund > 0),
    target_categories JSONB NOT NULL DEFAULT '[]'::jsonb
                      CHECK (jsonb_typeof(target_categories) = 'array'),
    event_date        DATE,
    is_demo           BOOLEAN NOT NULL DEFAULT FALSE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- TABEL 2: audiences
-- Menyimpan 1.500 profil audiens sintetis/anonim per acara (tanpa PII)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audiences (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id      UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    attendee_code TEXT NOT NULL,
    age           INTEGER NOT NULL CHECK (age BETWEEN 13 AND 100),
    city          TEXT NOT NULL,
    occupation    TEXT,
    spending_tier TEXT NOT NULL CHECK (spending_tier IN ('low', 'mid', 'high')),
    ticket_tier   TEXT,
    interests     JSONB NOT NULL DEFAULT '[]'::jsonb
                  CHECK (jsonb_typeof(interests) = 'array'),
    is_synthetic  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_audiences_event_code UNIQUE (event_id, attendee_code)
);

-- Index untuk mempercepat query agregasi Tool 1 (query_audience_db)
CREATE INDEX IF NOT EXISTS idx_audiences_event_id
    ON audiences (event_id);

CREATE INDEX IF NOT EXISTS idx_audiences_event_city
    ON audiences (event_id, city);

CREATE INDEX IF NOT EXISTS idx_audiences_interests_gin
    ON audiences USING GIN (interests);

-- ---------------------------------------------------------------------
-- TABEL 3: pricing_rules
-- Menyimpan acuan tarif CPM/CPA per kategori industri untuk Tool 2
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pricing_rules (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category               TEXT NOT NULL UNIQUE,
    base_cpm               BIGINT NOT NULL CHECK (base_cpm > 0),
    base_cpa               BIGINT NOT NULL CHECK (base_cpa > 0),
    min_floor_ratio        NUMERIC(4,2) NOT NULL DEFAULT 0.90
                           CHECK (min_floor_ratio > 0 AND min_floor_ratio <= 1.00),
    max_cap_ratio          NUMERIC(4,2) NOT NULL DEFAULT 1.15
                           CHECK (max_cap_ratio >= 1.00),
    exclusivity_multiplier NUMERIC(4,2) NOT NULL DEFAULT 1.25
                           CHECK (exclusivity_multiplier >= 1.00),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_pricing_ratio_order CHECK (min_floor_ratio <= max_cap_ratio)
);