-- =====================================================================
-- 02_brands.sql | Pemilik: Anggota 2 (Modul Direktori Merek & Lokasi)
-- Urutan eksekusi: PERTAMA / KEDUA (mandiri, bisa jalan bareng 01)
-- =====================================================================
--
-- ATURAN SERAGAM TIM (WAJIB):
-- 1. Primary key semua tabel wajib: UUID PRIMARY KEY DEFAULT gen_random_uuid()
-- 2. Jangan ubah nama tabel utama agar Foreign Key dari file 03 & 04 tetap nyambung.
-- 3. Semua profil merek, anggaran, dan email wajib fiktif/sintetis (tanpa kontak asli).
--
-- TABEL YANG HARUS KAMU RANCANG:
--
-- 1. brands
--    Menyimpan 40 profil B2B Sponsorship Registry sintetis.
--    Pertimbangkan kolom: id, brand_code (UNIQUE), name, category,
--    sub_category (kunci deteksi bentrok eksklusivitas, mis. 'kedai_kopi'),
--    city, lat, lng, budget_min, budget_max, target_age_min, target_age_max,
--    target_interests (JSONB), target_spending_tiers (JSONB), sandbox_email,
--    is_synthetic, created_at.
--    Constraint & index: pastikan budget_max >= budget_min, target_age_max >= min,
--    tambahkan index di (city, category).
--
-- 2. geo_cache
--    Menyimpan snapshot JSON hasil OpenStreetMap Overpass API sebagai fallback
--    otomatis saat API publik lambat / rate limit ketika demo.
--    Pertimbangkan kolom: id, cache_key (UNIQUE), city, radius_meters,
--    category_tag, places_json (JSONB), source, fetched_at.
--
-- TODO Anggota 2: Tulis query DDL (CREATE TABLE & CREATE INDEX) di bawah baris ini.
-- =====================================================================
-- Pengaman agar gen_random_uuid() tetap tersedia jika file 02 dijalankan
-- lebih dulu sebelum 01_audiences.sql.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- 1. Tabel brands: direktori 40 profil merek B2B sintetis/fiktif
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS brands (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_code            TEXT NOT NULL UNIQUE,
    name                  TEXT NOT NULL,
    category              TEXT NOT NULL,
    sub_category          TEXT NOT NULL,
    city                  TEXT NOT NULL,
    lat                   DOUBLE PRECISION NOT NULL,
    lng                   DOUBLE PRECISION NOT NULL,
    budget_min            BIGINT NOT NULL,
    budget_max            BIGINT NOT NULL,
    target_age_min        INTEGER NOT NULL,
    target_age_max        INTEGER NOT NULL,
    target_interests      JSONB NOT NULL DEFAULT '[]'::jsonb,
    target_spending_tiers JSONB NOT NULL DEFAULT '[]'::jsonb,
    sandbox_email         TEXT NOT NULL UNIQUE,
    is_synthetic          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_brands_lat
        CHECK (lat BETWEEN -90 AND 90),
    CONSTRAINT chk_brands_lng
        CHECK (lng BETWEEN -180 AND 180),
    CONSTRAINT chk_brands_budget
        CHECK (budget_min > 0 AND budget_max >= budget_min),
    CONSTRAINT chk_brands_target_age
        CHECK (target_age_min >= 0 AND target_age_max >= target_age_min AND target_age_max <= 100),
    CONSTRAINT chk_brands_target_interests_array
        CHECK (jsonb_typeof(target_interests) = 'array'),
    CONSTRAINT chk_brands_target_spending_tiers_array
        CHECK (jsonb_typeof(target_spending_tiers) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_brands_city_category
    ON brands (city, category);

CREATE INDEX IF NOT EXISTS idx_brands_sub_category
    ON brands (sub_category);

-- ---------------------------------------------------------------------
-- 2. Tabel geo_cache: snapshot fallback hasil OpenStreetMap Overpass API
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS geo_cache (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cache_key     TEXT NOT NULL UNIQUE,
    city          TEXT NOT NULL,
    radius_meters INTEGER NOT NULL,
    category_tag  TEXT NOT NULL,
    places_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
    source        TEXT NOT NULL DEFAULT 'openstreetmap_overpass',
    fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_geo_cache_radius
        CHECK (radius_meters > 0),
    CONSTRAINT chk_geo_cache_source
        CHECK (source IN ('openstreetmap_overpass', 'local_cache_fallback'))
);

CREATE INDEX IF NOT EXISTS idx_geo_cache_lookup
    ON geo_cache (city, category_tag, radius_meters);