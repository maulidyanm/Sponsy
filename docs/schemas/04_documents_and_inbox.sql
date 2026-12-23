-- =====================================================================
-- 04_documents_and_inbox.sql | Pemilik: Anggota 4 (Modul Dokumen, Inbox & Kupon)
-- Urutan eksekusi: KEEMPAT (WAJIB jalankan file 01, 02, dan 03 dulu)
-- =====================================================================
--
-- ATURAN SERAGAM TIM (WAJIB):
-- 1. Primary key semua tabel wajib: UUID PRIMARY KEY DEFAULT gen_random_uuid()
-- 2. Pastikan tipe Foreign Key cocok (UUID) dengan tabel dari file 01, 02, & 03.
-- 3. File PDF disimpan di bucket Supabase Storage bernama: sponsy-documents
--    (di database cukup simpan URL-nya, bukan binary PDF).
--
-- TABEL YANG HARUS KAMU RANCANG:
--
-- 1. proposals
--    Menyimpan tautan PDF proposal/MoU & status pengiriman ke sponsor.
--    Relasi (FK):
--      - run_id    -> agent_runs(id) ON DELETE CASCADE
--      - brand_id  -> brands(id) ON DELETE CASCADE
--      - bundle_id -> activation_bundles(id) ON DELETE SET NULL
--    Pertimbangkan kolom: id, run_id, brand_id, bundle_id, proposal_pdf_url,
--    mou_pdf_url, status ('DRAFT'/'DISPATCHED'/'ACCEPTED'/'DECLINED'),
--    confirmation_token (UNIQUE, buat otomatis dengan encode(gen_random_bytes(12), 'hex')),
--    dispatched_at, responded_at, created_at.
--
-- 2. mock_inbox
--    Simulasi kotak masuk sponsor untuk menguji alur pengiriman tanpa SMTP asli.
--    Relasi (FK):
--      - proposal_id -> proposals(id) ON DELETE CASCADE
--      - brand_id    -> brands(id) ON DELETE CASCADE
--    Pertimbangkan kolom: id, proposal_id, brand_id, recipient_email, subject,
--    body_preview, status ('UNREAD'/'OPENED'/'ACCEPTED'/'DECLINED'), sent_at.
--
-- 3. coupons
--    Kode kupon unik per aktivasi merek untuk simulasi tracking ROI.
--    Relasi (FK):
--      - bundle_id -> activation_bundles(id) ON DELETE CASCADE
--      - brand_id  -> brands(id) ON DELETE CASCADE
--      - event_id  -> events(id) ON DELETE CASCADE
--    Pertimbangkan kolom: id, bundle_id, brand_id, event_id, coupon_code (UNIQUE),
--    discount_label, max_quota, redeemed_count, created_at.
--    Constraint & index: redeemed_count tidak melebihi max_quota, index di coupon_code.
--
-- TODO Anggota 4: Tulis query DDL (CREATE TABLE & CREATE INDEX) di bawah baris ini.
-- =====================================================================

-- 1. Tabel proposals
CREATE TABLE proposals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id UUID NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
    brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    bundle_id UUID REFERENCES activation_bundles(id) ON DELETE SET NULL,
    proposal_pdf_url TEXT,
    mou_pdf_url TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'DISPATCHED', 'ACCEPTED', 'DECLINED')),
    confirmation_token VARCHAR(64) UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(12), 'hex'),
    dispatched_at TIMESTAMPTZ,
    responded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Tabel mock_inbox
CREATE TABLE mock_inbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    proposal_id UUID NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
    brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    recipient_email VARCHAR(255) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    body_preview TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'UNREAD'
        CHECK (status IN ('UNREAD', 'OPENED', 'ACCEPTED', 'DECLINED')),
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Tabel coupons
CREATE TABLE coupons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bundle_id UUID NOT NULL REFERENCES activation_bundles(id) ON DELETE CASCADE,
    brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    coupon_code VARCHAR(100) UNIQUE NOT NULL,
    discount_label VARCHAR(255) NOT NULL,
    max_quota INT NOT NULL CHECK (max_quota > 0),
    redeemed_count INT NOT NULL DEFAULT 0 CHECK (redeemed_count >= 0 AND redeemed_count <= max_quota),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index untuk mempercepat pencarian kode kupon
CREATE INDEX idx_coupons_coupon_code ON coupons(coupon_code);