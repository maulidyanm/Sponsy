"""Modul Anggota 3 (Otak Agen AI, Tool 4, & Gerbang HITL Tool 6) untuk Sponsy.

Berisi:
- Orkestrator Agen AI (Tool 1 -> Tool 2 -> Tool 3 + Self-Correction -> Tool 4 -> Tool 5 stub)
- Tool 4: generate_activation_bundle(...) dengan Gemini + fallback deterministik
  * ROI eksposur (awareness_value + asset_value) WAJIB ada di semua paket.
  * Kode Aktivasi / Kupon (include_coupon) OPSIONAL & ramah margin.
  * Aturan Cara 1: bila include_coupon=False, komponen conversion_value dinolkan.
  * Pesaing konflik ikut dibuatkan draft bundle tanpa mengurangi slot/stok dua kali.
- Tool 6: dispatch_sponsorship_offer(...) — hanya boleh jalan setelah approval manusia.
- FastAPI Router:
  * POST /api/agent/run
  * GET  /api/agent/{run_id}
  * POST /api/agent/{run_id}/approve
"""

from __future__ import annotations

import csv
from io import BytesIO, StringIO
from pydoc import text
from fastapi import APIRouter, BackgroundTasks, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
import json
import os
import re
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel, Field

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR / ".env")

from tools.audience_tool import (  # noqa: E402
    DEFAULT_PRICING_RULES,
    SupabaseError,
    _fetch_event,
    _supabase_request,
    calculate_sponsorship_tiers,
    query_audience_db,
)
from tools.brand_tool import (  # noqa: E402
    merge_previous_sponsors_into_candidates,
    search_brand_directory,
)
router = APIRouter(prefix="/api/agent", tags=["Orkestrasi Agen AI"])

# Pemetaan string included_assets dari Tool 2 (audience_tool.py) ke kode aset terstruktur
ASSET_CATALOG_BY_TIER: dict[str, list[dict[str, Any]]] = {
    "Title Partner": [
        {"asset_code": "BOOTH-UTAMA-3X3", "asset_name": "Booth Utama (3x3m)", "qty": 1},
        {"asset_code": "STAGE-BRANDING", "asset_name": "Branding Panggung Utama", "qty": 1},
        {"asset_code": "MC-ADLIBS", "asset_name": "Slot Ad-Libs MC", "qty": 1},
        {"asset_code": "ETICKET-BANNER", "asset_name": "Banner E-Ticket Digital", "qty": 1},
    ],
    "Activation Partner": [
        {"asset_code": "BOOTH-STD-2X2", "asset_name": "Booth Standar (2x2m)", "qty": 1},
        {"asset_code": "MC-ADLIBS", "asset_name": "Slot Ad-Libs MC", "qty": 1},
        {"asset_code": "ETICKET-BANNER", "asset_name": "Banner E-Ticket Digital", "qty": 1},
    ],
    "Community Supporter": [
        {"asset_code": "MC-ADLIBS", "asset_name": "Slot Ad-Libs MC", "qty": 1},
        {"asset_code": "ETICKET-BANNER", "asset_name": "Banner E-Ticket Digital", "qty": 1},
    ],
}

MAX_REPLAN_ITERATIONS = 2


# ---------------------------------------------------------------------
# Pydantic Request Schemas
# ---------------------------------------------------------------------
class PreviousSponsorInput(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: str | None = Field(default=None, max_length=60)
    address_hint: str | None = Field(default=None, max_length=300)
    historical_amount: int | None = Field(default=None, ge=0)
    historical_tier: str | None = Field(default=None, max_length=80)
    email_pic: str | None = Field(default=None, max_length=150)
    notes: str | None = Field(default=None, max_length=500)
    selected: bool = Field(default=True)

class AgentRunPayload(BaseModel):
    event_id: str = Field(..., description="UUID acara dari tabel events.")
    initial_radius_meters: int = Field(default=5000, ge=500, le=50000)
    is_exclusive: bool = Field(
        default=False,
        description="Aktifkan pengali eksklusivitas sub-kategori (default 1.25x).",
    )
    include_coupon_default: bool = Field(
        default=True,
        description="Default apakah paket menyertakan Kode Aktivasi / Kupon opsional.",
    )
    include_coupon_overrides: dict[str, bool] = Field(
        default_factory=dict,
        description="Override per brand_id (UUID) untuk mengaktifkan/mematikan kupon.",
    )
    strict_category: bool = Field(default=True)
    prefer_cache: bool = Field(default=True)
    min_candidates: int = Field(default=5, ge=1, le=20)
    max_bundles: int = Field(default=6, ge=1, le=15)
    use_gemini: bool = Field(
        default=True,
        description="Gunakan Gemini untuk menyusun ide aktivasi & copy; otomatis fallback jika gagal.",
    )
    background: bool = Field(
        default=False,
        description="True untuk menjalankan di latar belakang (UI polling); False agar langsung selesai.",
    )
    # Parameter tambahan untuk eksekusi ulang hasil revisi panitia
    revision_note: str | None = Field(default=None, max_length=1000)
    parent_run_id: str | None = Field(default=None)
    revision_parse_source: str | None = Field(default=None)
    min_budget_max: int | None = Field(default=None, ge=0)
    max_budget_max: int | None = Field(default=None, ge=0)
    preferred_categories: list[str] = Field(default_factory=list)
    preferred_keywords: list[str] = Field(default_factory=list)
    only_preferred_categories: bool = Field(default=False)
    excluded_brands: list[str] = Field(default_factory=list)
    prompt_note: str | None = Field(default=None, max_length=1000)
    previous_sponsors: list[PreviousSponsorInput] = Field(default_factory=list)
    excluded_categories: list[str] = Field(default_factory=list)



class AgentRevisePayload(BaseModel):
    revision_note: str = Field(
        default="",
        max_length=1000,
        description="Catatan revisi bebas dari panitia (opsional bila melampirkan Excel).",
    )
    previous_sponsors: list[PreviousSponsorInput] = Field(default_factory=list)
    include_coupon_default: bool | None = Field(
        default=None,
        description="State checkbox include_coupon saat ini di UI (akan ditimpa bila teks catatan menyebut kupon).",
    )
    is_exclusive: bool | None = Field(
        default=None,
        description="State checkbox eksklusivitas saat ini di UI (akan ditimpa bila teks catatan menyebut eksklusif).",
    )
    strict_category: bool | None = Field(default=None)
    use_gemini: bool = Field(default=True)
    background: bool = Field(default=False)



class AgentApprovePayload(BaseModel):
    approved_brand_ids: list[str] = Field(
        ..., min_length=1, description="Daftar UUID merek yang disetujui EO."
    )
    approval_notes: str | None = Field(default=None, max_length=1000)
    resolved_conflict_winner_id: str | None = Field(
        default=None,
        description="Opsional: UUID pemenang konflik sub_category dari HITL Gate.",
    )
    resolved_conflict_winners: dict[str, str] = Field(
        default_factory=dict,
        description="Opsional: mapping sub_category -> UUID pemenang konflik dari HITL Gate.",
    )
    include_coupon: bool | None = Field(
        default=None,
        description="Opsional: override global include_coupon untuk semua brand yang disetujui.",
    )
    include_exclusivity: bool | None = Field(
        default=None,
        description="Opsional: override global is_exclusive untuk semua brand yang disetujui.",
    )
    coupon_overrides: dict[str, bool] = Field(
        default_factory=dict,
        description="Opsional: toggle include_coupon per brand_id saat review di Approval Gate.",
    )


# ---------------------------------------------------------------------
# Utilitas Umum & Pencatatan Log
# ---------------------------------------------------------------------
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _validate_uuid(value: str, label: str = "id") -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Format {label} tidak valid (harus UUID): {value}",
        ) from exc


def _is_missing_table_error(exc: SupabaseError, table_name: str) -> bool:
    msg = exc.message.lower()
    return table_name.lower() in msg and (
        "pgrst205" in msg or "does not exist" in msg or exc.status_code == 404
    )


def _format_rupiah(amount: int | float) -> str:
    return f"Rp{int(round(amount)):,}".replace(",", ".")


class _RunLogger:
    """Pencatat berurutan ke tabel agent_logs (Live Reasoning Trace)."""

    def __init__(self, run_id: str, start_step: int = 1) -> None:
        self.run_id = run_id
        self.step_order = start_step
        self.entries: list[dict[str, Any]] = []

    def log(
        self,
        phase: str,
        message: str,
        status: str = "INFO",
        tool_name: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "run_id": self.run_id,
            "step_order": self.step_order,
            "phase": phase,
            "tool_name": tool_name,
            "status": status,
            "message": message,
            "metadata_json": metadata or {},
        }
        self.step_order += 1
        try:
            inserted = _supabase_request(
                "POST",
                "agent_logs",
                payload=payload,
                prefer="return=representation",
            )
            row = inserted[0] if inserted else payload
        except SupabaseError:
            # Jangan sampai error penulisan log mematahkan orkestrasi utama
            row = payload
        self.entries.append(row)
        return row


def _update_agent_run(run_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    update_data = {**fields, "updated_at": _now_iso()}
    rows = _supabase_request(
        "PATCH",
        "agent_runs",
        payload=update_data,
        params={"id": f"eq.{run_id}"},
        prefer="return=representation",
    )
    return rows[0] if rows else {"id": run_id, **update_data}


def _fetch_agent_run_or_404(run_id: str) -> dict[str, Any]:
    try:
        rows = (
            _supabase_request(
                "GET",
                "agent_runs",
                params={"id": f"eq.{run_id}", "select": "*", "limit": "1"},
            )
            or []
        )
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    if not rows:
        raise HTTPException(
            status_code=404, detail=f"Sesi agen {run_id} tidak ditemukan."
        )
    return rows[0]


def _fetch_agent_logs(run_id: str) -> list[dict[str, Any]]:
    return (
        _supabase_request(
            "GET",
            "agent_logs",
            params={
                "run_id": f"eq.{run_id}",
                "select": "*",
                "order": "step_order.asc,created_at.asc",
                "limit": "200",
            },
        )
        or []
    )


def _fetch_bundles(run_id: str) -> list[dict[str, Any]]:
    return (
        _supabase_request(
            "GET",
            "activation_bundles",
            params={
                "run_id": f"eq.{run_id}",
                "select": "*",
                "order": "package_price.desc,created_at.asc",
                "limit": "100",
            },
        )
        or []
    )


def _fetch_venue_assets(event_id: str) -> dict[str, dict[str, Any]]:
    """Ambil stok venue_assets untuk acara bila tersedia (dict keyed by asset_code)."""
    try:
        rows = (
            _supabase_request(
                "GET",
                "venue_assets",
                params={"event_id": f"eq.{event_id}", "select": "*", "limit": "100"},
            )
            or []
        )
    except SupabaseError:
        return {}
    return {str(r["asset_code"]): r for r in rows if r.get("asset_code")}


# ---------------------------------------------------------------------
# Formula Cara 1 & Ringkasan ROI Wajib
# ---------------------------------------------------------------------
def _compute_bundle_pricing(
    tier: dict[str, Any],
    applied_pricing: dict[str, Any],
    include_coupon: bool,
    is_exclusive: bool,
) -> dict[str, Any]:
    """Hitung harga paket & ROI sesuai Cara 1 (conversion_value = 0 bila tanpa kupon)."""
    default_rule = DEFAULT_PRICING_RULES["default"]
    excl_mult = float(
        applied_pricing.get("exclusivity_multiplier")
        or default_rule["exclusivity_multiplier"]
    )
    floor_ratio = float(
        applied_pricing.get("min_floor_ratio") or default_rule["min_floor_ratio"]
    )
    cap_ratio = float(
        applied_pricing.get("max_cap_ratio") or default_rule["max_cap_ratio"]
    )

    awareness_value = int(tier.get("awareness_value") or 0)
    raw_conversion_value = int(tier.get("conversion_value") or 0)
    asset_value = int(tier.get("asset_value") or 0)
    estimated_impressions = int(tier.get("estimated_impressions") or 0)
    raw_claims = int(tier.get("estimated_claims") or 0)

    effective_conversion = raw_conversion_value if include_coupon else 0
    estimated_claims = raw_claims if include_coupon else 0
    base_sum = awareness_value + effective_conversion + asset_value

    if base_sum <= 0:
        # Fallback aman bila input tier tidak memuat rincian komponen
        base_sum = int(tier.get("recommended_price") or 1_000_000)

    package_price = round(base_sum * excl_mult) if is_exclusive else base_sum
    package_price = max(1, int(package_price))
    floor_price = round(package_price * floor_ratio)
    cap_price = round(package_price * cap_ratio)

    media_value = awareness_value + asset_value
    media_value_ratio = (
        round(media_value / package_price, 2) if package_price > 0 else 0.0
    )

    if include_coupon:
        roi_summary = {
            "roi_mode": "awareness_and_conversion",
            "estimated_impressions": estimated_impressions,
            "awareness_value": awareness_value,
            "asset_value": asset_value,
            "conversion_value": effective_conversion,
            "estimated_claims": estimated_claims,
            "media_value_ratio": media_value_ratio,
            "note": (
                f"Nilai eksposur {_format_rupiah(media_value)} + "
                f"potensi konversi {_format_rupiah(effective_conversion)}."
            ),
        }
    else:
        roi_summary = {
            "roi_mode": "awareness_only",
            "estimated_impressions": estimated_impressions,
            "awareness_value": awareness_value,
            "asset_value": asset_value,
            "conversion_value": 0,
            "estimated_claims": 0,
            "media_value_ratio": media_value_ratio,
            "note": (
                f"Tanpa Kode Aktivasi — komponen CPA (-{_format_rupiah(raw_conversion_value)}) "
                "dinolkan; fokus ROI eksposur/media value."
            ),
        }

    return {
        "package_price": package_price,
        "floor_price": floor_price,
        "cap_price": cap_price,
        "estimated_claims": estimated_claims,
        "raw_conversion_value": raw_conversion_value,
        "roi_summary": roi_summary,
    }


def _reconstruct_roi_summary(
    bundle: dict[str, Any], valuation_result: dict[str, Any] | None
) -> dict[str, Any]:
    """Bangun ulang roi_summary secara deterministik saat GET /api/agent/{run_id}."""
    val = valuation_result or {}
    tiers = val.get("tiers") or []
    applied_pricing = val.get("applied_pricing") or {}
    tier_name = str(bundle.get("tier_name") or "")
    matched_tier = next(
        (t for t in tiers if str(t.get("tier_name") or "") == tier_name),
        None,
    )
    if not matched_tier:
        pkg = int(bundle.get("package_price") or 0)
        return {
            "roi_mode": (
                "awareness_and_conversion"
                if bundle.get("include_coupon", True)
                else "awareness_only"
            ),
            "estimated_impressions": 0,
            "awareness_value": 0,
            "asset_value": 0,
            "conversion_value": 0,
            "estimated_claims": int(bundle.get("estimated_claims") or 0),
            "media_value_ratio": 0.0,
            "note": f"Ringkasan paket senilai {_format_rupiah(pkg)}.",
        }
    calc = _compute_bundle_pricing(
        tier=matched_tier,
        applied_pricing=applied_pricing,
        include_coupon=bool(bundle.get("include_coupon", True)),
        is_exclusive=bool(bundle.get("is_exclusive", False)),
    )
    return calc["roi_summary"]


# ---------------------------------------------------------------------
# Seleksi Kandidat (+ Alternatif Konflik HITL) & Estimasi Pendanaan
# ---------------------------------------------------------------------
def _pick_candidates_with_conflicts(
    candidates: list[dict[str, Any]],
    max_bundles: int,
    conflict_groups: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Pilih maks max_bundles brand unik per sub_category + 1 pesaing konflik untuk opsi HITL."""
    conflict_brand_ids: set[str] = set()
    for group in conflict_groups or []:
        for bid in group.get("brand_ids") or []:
            conflict_brand_ids.add(str(bid))

    seen_sub_cats: set[str] = set()
    primary: list[dict[str, Any]] = []
    conflict_alternates: list[dict[str, Any]] = []

    for brand in candidates:
        brand_id = str(brand.get("id") or "")
        sub_cat = str(brand.get("sub_category") or "").strip().lower()
        is_conflicted = bool(brand.get("has_conflict")) or (
            brand_id in conflict_brand_ids
        )

        if sub_cat and sub_cat in seen_sub_cats:
            already_has_alt = any(
                str(a.get("sub_category") or "").strip().lower() == sub_cat
                for a in conflict_alternates
            )
            if not already_has_alt and is_conflicted:
                conflict_alternates.append(brand)
            continue

        if len(primary) >= max_bundles:
            continue

        if sub_cat:
            seen_sub_cats.add(sub_cat)
        primary.append(brand)

    primary_sub_cats = {
        str(b.get("sub_category") or "").strip().lower()
        for b in primary
        if b.get("sub_category")
    }
    valid_alts = [
        a
        for a in conflict_alternates
        if str(a.get("sub_category") or "").strip().lower() in primary_sub_cats
    ]
    return primary, valid_alts


def _estimate_reachable_funding(
    selected_candidates: list[dict[str, Any]],
    valuation_result: dict[str, Any],
    include_coupon_default: bool,
    include_coupon_overrides: dict[str, bool],
    is_exclusive: bool,
) -> int:
    """Hitung potensi total pendanaan realistis dari kandidat utama terhadap slot tier."""
    tiers = sorted(
        valuation_result.get("tiers") or [],
        key=lambda t: int(t.get("recommended_price") or 0),
        reverse=True,
    )
    applied_pricing = valuation_result.get("applied_pricing") or {}
    if not tiers:
        return 0

    remaining_slots = {
        str(t["tier_name"]): int(t.get("recommended_slots") or 1) for t in tiers
    }
    total_projected = 0

    for brand in selected_candidates:
        b_id = str(brand.get("id") or "")
        b_max = int(brand.get("budget_max") or 0)
        include_coupon = include_coupon_overrides.get(b_id, include_coupon_default)

        assigned_price = 0
        for tier in tiers:
            t_name = str(tier["tier_name"])
            if remaining_slots.get(t_name, 0) <= 0:
                continue
            pricing = _compute_bundle_pricing(
                tier, applied_pricing, include_coupon, is_exclusive
            )
            if b_max >= pricing["floor_price"]:
                remaining_slots[t_name] -= 1
                assigned_price = pricing["package_price"]
                break

        if assigned_price == 0:
            # Belum muat slot utama; cek apakah tetap masuk tier terendah bila slot tersisa
            lowest = tiers[-1]
            t_name = str(lowest["tier_name"])
            if remaining_slots.get(t_name, 0) > 0:
                pricing = _compute_bundle_pricing(
                    lowest, applied_pricing, include_coupon, is_exclusive
                )
                if b_max >= pricing["floor_price"] * 0.85:
                    remaining_slots[t_name] -= 1
                    assigned_price = pricing["package_price"]

        total_projected += assigned_price

    return total_projected

# ---------------------------------------------------------------------
# Parser Catatan Revisi (Gemini + Fallback Deterministik) & Filter Kandidat
# ---------------------------------------------------------------------
REVISION_CATEGORY_ALIASES: list[tuple[tuple[str, ...], str]] = [
    (("fintech", "dompet digital", "pembayaran", "e-wallet", "ewallet", "keuangan", "bank"), "Fintech"),
    (("skincare", "beauty", "kecantikan", "kosmetik"), "Skincare"),
    (("fesyen", "fashion", "streetwear", "denim", "pakaian", "apparel", "baju"), "Fesyen"),
    (("telekomunikasi", "telko", "telco", "provider", "kuota", "internet"), "Telekomunikasi"),
    (("gaya hidup", "lifestyle", "olahraga", "sport"), "Gaya Hidup"),
    (("f&b", "fnb", "kuliner", "makanan", "minuman", "kopi", "kafe", "cafe"), "F&B"),
]


def _parse_idr_amount(raw_num: str, unit: str | None) -> int | None:
    cleaned = raw_num.strip()
    if not cleaned:
        return None
    u = (unit or "").strip().lower()
    try:
        if u in ("jt", "juta", "m", "mio"):
            val = float(cleaned.replace(",", "."))
            return int(round(val * 1_000_000))
        if u in ("rb", "ribu", "k"):
            val = float(cleaned.replace(",", "."))
            return int(round(val * 1_000))
        digits = re.sub(r"[^0-9]", "", cleaned)
        return int(digits) if digits else None
    except ValueError:
        return None

EXTRA_EXCLUSION_KEYWORDS: dict[str, tuple[str, ...]] = {
    "otomotif": ("otomotif", "automotive", "motor", "mobil", "dealer", "bengkel"),
    "rokok": ("rokok", "vape", "tembakau", "e-cigarette", "pod"),
    "alkohol": ("alkohol", "miras", "bir", "wine", "liquor"),
    "judi": ("judi", "gambling", "slot"),
}

SPONSOR_COLUMN_ALIASES: dict[str, tuple[str, ...]] = {
    "name": ("nama_brand", "nama brand", "nama", "brand", "nama perusahaan", "perusahaan", "mitra", "sponsor", "nama sponsor", "company"),
    "category": ("kategori", "category", "bidang", "sektor", "industri"),
    "address_hint": ("alamat", "address", "lokasi", "jalan", "alamat lengkap"),
    "historical_amount": ("nilai_sponsor", "nilai sponsor", "nilai", "nominal", "budget", "dana", "kontribusi", "amount", "nilai tahun lalu", "biaya"),
    "historical_tier": ("tier", "paket", "level", "kategori sponsor", "tier tahun lalu"),
    "email_pic": ("email_pic", "email pic", "email", "e-mail", "email kontak", "kontak email"),
    "notes": ("catatan", "notes", "keterangan", "note", "permintaan"),
}


def _parse_currency_value(raw: Any) -> int | None:
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = int(round(raw))
        return val if val > 0 else None
    text = str(raw).strip()
    if not text:
        return None
    m = re.search(
        r"(?:rp\.?\s*)?(\d+(?:[.,]\d{1,3})*(?:[.,]\d{1,2})?)\s*(jt|juta|rb|ribu|k|m|mio)?",
        text.lower(),
    )
    if not m:
        return None
    num_str, unit = m.group(1), m.group(2)
    if not unit and re.fullmatch(r"\d+\.\d{1,2}", num_str):
        val = int(round(float(num_str)))
        return val if val > 0 else None
    return _parse_idr_amount(num_str, unit)


def _extract_previous_sponsors_from_text(text: str) -> list[dict[str, Any]]:
    trigger = re.search(
        r"(?:tambah(?:kan)?\s+sponsor(?:\s+tahun\s+lalu|\s+lama|\s+sebelumnya)?|sponsor\s+(?:tahun\s+lalu|lama|sebelumnya))\s*[:\-]?\s*([^.\n]+)",
        text,
        flags=re.IGNORECASE,
    )
    if not trigger:
        return []
    raw_block = trigger.group(1)
    # Potong sebelum klausa perintah lain (hapus/ubah/tanpa/radius)
    raw_block = re.split(
        r"\b(?:sama\s+hapus|lalu\s+hapus|hapus|kecuali|tanpa\s+kupon|tanpa\s+eksklusif|radius)\b",
        raw_block,
        maxsplit=1,
        flags=re.IGNORECASE,
    )[0]
    parts = re.split(r"(?:[,;]|\bdan\b)(?![^()]*\))", raw_block, flags=re.IGNORECASE)
    extracted: list[dict[str, Any]] = []
    for part in parts:
        item = part.strip(" :-")
        if len(item) < 2:
            continue
        hist_amount: int | None = None
        category: str | None = None
        paren = re.search(r"\(([^)]+)\)", item)
        if paren:
            meta_txt = paren.group(1)
            hist_amount = _parse_currency_value(meta_txt)
            meta_low = meta_txt.lower()
            for aliases, canonical in REVISION_CATEGORY_ALIASES:
                if any(re.search(rf"\b{re.escape(tok)}\b", meta_low) for tok in aliases):
                    category = canonical
                    break
            item = (item[: paren.start()] + item[paren.end() :]).strip()
        addr_hint: str | None = None
        addr_m = re.search(r"\b((?:jl\.?|jalan)\s+.+)$", item, flags=re.IGNORECASE)
        if addr_m:
            addr_hint = addr_m.group(1).strip()
            item = item[: addr_m.start()].strip(" ,-")
        if len(item) >= 2:
            extracted.append({
                "name": item[:120],
                "category": category,
                "address_hint": addr_hint,
                "historical_amount": hist_amount,
                "historical_tier": None,
                "email_pic": None,
                "notes": "Ditambahkan lewat teks command bar",
                "selected": True,
            })
    return extracted


def _parse_revision_note_deterministic(
    note: str,
    old_run: dict[str, Any],
    event_categories: list[str],
) -> dict[str, Any]:
    """Ekstrak parameter revisi secara deterministik (aman saat Gemini offline/kuota habis)."""
    text = note.strip()
    lower = text.lower()
    old_radius = int(old_run.get("search_radius_meters") or 5000)

    preferred_categories: list[str] = []
    preferred_keywords: list[str] = []
    for aliases, canonical in REVISION_CATEGORY_ALIASES:
        matched_tokens = [tok for tok in aliases if re.search(rf"\b{re.escape(tok)}\b", lower)]
        if matched_tokens:
            if canonical not in preferred_categories:
                preferred_categories.append(canonical)
            for tok in matched_tokens:
                if tok not in preferred_keywords:
                    preferred_keywords.append(tok)

    # Deteksi kategori yang dikecualikan lebih dulu agar tidak mengganggu only_preferred & strict_category
    excluded_categories: list[str] = []
    for aliases, canonical in REVISION_CATEGORY_ALIASES:
        for tok in aliases:
            if re.search(
                rf"\b(?:hapus|buang|keluarkan|jangan(?:\s+ada)?|kecuali|tanpa|exclude)\s+(?:kategori\s+)?{re.escape(tok)}\b",
                lower,
            ):
                if canonical not in excluded_categories:
                    excluded_categories.append(canonical)
                if canonical in preferred_categories:
                    preferred_categories.remove(canonical)
                preferred_keywords = [kw for kw in preferred_keywords if kw not in aliases]
    for extra_key, extra_aliases in EXTRA_EXCLUSION_KEYWORDS.items():
        if any(
            re.search(
                rf"\b(?:hapus|buang|keluarkan|jangan(?:\s+ada)?|kecuali|tanpa|exclude)\s+(?:kategori\s+)?{re.escape(tok)}\b",
                lower,
            )
            for tok in extra_aliases
        ):
            if extra_key not in excluded_categories:
                excluded_categories.append(extra_key)

    only_preferred = bool(
        preferred_categories
        and re.search(r"\b(hanya|cuma|khusus|only|fokus(?:\s+di|\s+ke)?)\b", lower)
    )

    # Budget min / max (mendukung: > Rp4 jt, >= 4.000.000, minimal 4,5 juta, di bawah 5 jt)
    min_budget_max: int | None = None
    max_budget_max: int | None = None
    min_match = re.search(
        r"(?:budget|anggaran|dana|nilai|deal)?\s*(?:>=|>|di\s*atas|lebih\s*dari|minimal|min\.?)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d{1,3})*(?:[.,]\d{1,2})?)\s*(jt|juta|rb|ribu|k)?\b",
        lower,
    )
    if min_match:
        parsed_min = _parse_idr_amount(min_match.group(1), min_match.group(2))
        if parsed_min and parsed_min >= 100_000:
            min_budget_max = parsed_min

    max_match = re.search(
        r"(?:budget|anggaran|dana|nilai|deal)?\s*(?:<=|<|di\s*bawah|kurang\s*dari|maksimal|maks\.?|max\.?)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d{1,3})*(?:[.,]\d{1,2})?)\s*(jt|juta|rb|ribu|k)?\b",
        lower,
    )
    if max_match:
        parsed_max = _parse_idr_amount(max_match.group(1), max_match.group(2))
        if parsed_max and parsed_max >= 100_000:
            max_budget_max = parsed_max

    # Radius (contoh: "radius 15 km", "perluas jadi 12 km", atau "perluas radius")
    initial_radius_meters: int | None = None
    rad_match = re.search(
        r"(?:radius|jarak|jangkauan)\s*(?:jadi|ke|menjadi|max|maksimal|hingga|sampai)?\s*(\d+(?:[.,]\d+)?)\s*(km|m|meter)\b",
        lower,
    ) or re.search(r"\b(\d+(?:[.,]\d+)?)\s*(km)\b", lower)
    if rad_match:
        raw_r = float(rad_match.group(1).replace(",", "."))
        unit_r = rad_match.group(2).lower()
        meters = int(round(raw_r * 1000 if unit_r == "km" else raw_r))
        initial_radius_meters = max(500, min(50000, meters))
    elif re.search(r"\b(perluas|lebih\s*jauh|luaskan|lebarkan)\b", lower):
        initial_radius_meters = min(50000, max(old_radius * 2, old_radius + 5000))

    # Kupon & eksklusivitas (cek negasi terlebih dahulu)
    include_coupon_default: bool | None = None
    if re.search(
        r"\b(tanpa|non[- ]?aktif(?:kan)?|matikan|hapus|hilangkan|no)\s+(?:kode\s+)?(kupon|voucher|diskon|coupon)\b",
        lower,
    ):
        include_coupon_default = False
    elif re.search(
        r"\b(pakai|sertakan|aktif(?:kan)?|tambah|dengan|nyalakan)\s+(?:kode\s+)?(kupon|voucher|coupon)\b",
        lower,
    ):
        include_coupon_default = True

    is_exclusive: bool | None = None
    if re.search(r"\b(tanpa|non[- ]?|matikan|hapus|batal(?:kan)?)\s*eksklusif\b", lower):
        is_exclusive = False
    elif re.search(r"\b(eksklusif|exclusivity|1[.,]25x)\b", lower):
        is_exclusive = True

    # Jumlah maksimal sponsor
    max_bundles: int | None = None
    count_match = re.search(
        r"(?:maksimal|maks\.?|max\.?|batasi|jadi|sebanyak)\s*(\d{1,2})\s*(?:brand|merek|sponsor|kandidat|slot|paket)\b",
        lower,
    )
    if count_match:
        max_bundles = max(1, min(15, int(count_match.group(1))))

    # Brand yang dikecualikan ("jangan Kopi Senja", "hapus BRD-001", "hapus OSM-N123", "kecuali ...")
    excluded_brands: list[str] = []
    for code in re.findall(
        r"\b(?:BRD-\d+|OSM-[A-Z]\d+|PREV-[A-Z0-9]+)\b", text, flags=re.IGNORECASE
    ):
        code_up = code.upper()
        if re.search(
            rf"(jangan|hapus|buang|keluarkan|kecuali|exclude|tanpa|ganti)\b.{{0,30}}\b{re.escape(code)}\b",
            text,
            flags=re.IGNORECASE,
        ):
            if code_up not in excluded_brands:
                excluded_brands.append(code_up)

    for excl_match in re.finditer(
        r"\b(?:jangan(?:\s+masukkan|\s+pakai|\s+pilih)?|hapus|buang|keluarkan|kecuali|tanpa|exclude)\s+([a-z0-9][a-z0-9 &'\-]{1,40}?)(?=\s*(?:[,.;]|\bdan\b|\btapi\b|\bfokus\b|\bubah\b|\bganti\b|\bdengan\b|\bradius\b|\bbudget\b|\btanpa\b|\bpakai\b|\bmaksimal\b|\bkupon\b|\beksklusif\b|$))",
        text,
        flags=re.IGNORECASE,
    ):
        cand = excl_match.group(1).strip()
        cand_low = cand.lower()
        if cand_low in ("kupon", "voucher", "diskon", "coupon", "eksklusif", "konflik", "bentrok"):
            continue
        if cand_low.startswith("kategori "):
            continue
        if any(cand_low == tok for aliases, _ in REVISION_CATEGORY_ALIASES for tok in aliases):
            continue
        if any(cand_low == tok for vals in EXTRA_EXCLUSION_KEYWORDS.values() for tok in vals):
            continue
        if len(cand) >= 3 and not any(e.lower() == cand_low for e in excluded_brands):
            excluded_brands.append(cand)

    # Strict category: longgarkan bila diminta atau bila meminta kategori di luar target acara
    strict_category: bool | None = None
    event_cats_low = {c.strip().lower() for c in event_categories}
    has_new_category = any(c.lower() not in event_cats_low for c in preferred_categories)
    if re.search(
        r"\b(longgar(?:kan)?|semua\s+kategori|bebas\s+kategori|lintas\s+kategori)\b", lower
    ) or (has_new_category and not only_preferred):
        strict_category = False

    previous_sponsors = _extract_previous_sponsors_from_text(text)

    return {
        "preferred_categories": preferred_categories,
        "preferred_keywords": preferred_keywords,
        "only_preferred_categories": only_preferred,
        "min_budget_max": min_budget_max,
        "max_budget_max": max_budget_max,
        "initial_radius_meters": initial_radius_meters,
        "strict_category": strict_category,
        "include_coupon_default": include_coupon_default,
        "is_exclusive": is_exclusive,
        "max_bundles": max_bundles,
        "excluded_brands": excluded_brands,
        "excluded_categories": excluded_categories,
        "previous_sponsors": previous_sponsors,
        "parse_source": "deterministic_parser",
    }

def _dedup_prev_sponsors(*groups: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_name: dict[str, dict[str, Any]] = {}
    for group in groups:
        for item in group:
            name = str(item.get("name") or "").strip()
            if not name:
                continue
            key = re.sub(r"\s+", " ", name).lower()
            if key in by_name:
                merged_item = dict(by_name[key])
                for k, v in item.items():
                    if v is not None and v != "":
                        merged_item[k] = v
                by_name[key] = merged_item
            else:
                by_name[key] = dict(item)
    return list(by_name.values())

def _parse_revision_note(
    note: str,
    old_run: dict[str, Any],
    event_categories: list[str],
    use_gemini: bool = True,
) -> dict[str, Any]:
    """Gabungkan hasil parser Gemini (jika aktif) dengan fallback deterministik."""
    base = _parse_revision_note_deterministic(note, old_run, event_categories)
    if not use_gemini:
        return base

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return base

    try:
        from google import genai
        from google.genai import types
    except ImportError:
        return base

    model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
    old_brands = [
        f"{c.get('brand_code', '')} {c.get('name', '')} ({c.get('category', '')})".strip()
        for c in (old_run.get("candidate_brands") or [])[:15]
    ]
    prompt = (
        "Kamu adalah parser instruksi untuk agen sponsorship B2B Sponsy. "
        "Jawab HANYA JSON valid tanpa markdown fence.\n\n"
        f"Kategori acara saat ini: {event_categories}\n"
        f"Radius sebelumnya: {old_run.get('search_radius_meters', 5000)} meter\n"
        f"Daftar kandidat sebelumnya: {old_brands}\n"
        f"Instruksi panitia: \"{note}\"\n\n"
        "Ekstrak parameter perubahan yang diminta secara eksplisit (isi null jika tidak disebut):\n"
        "{\n"
        '  "preferred_categories": ["nama kategori dari: F&B, Skincare, Fesyen, Fintech, Telekomunikasi, Gaya Hidup"],\n'
        '  "preferred_keywords": ["kata kunci kategori/sub-kategori huruf kecil dari instruksi"],\n'
        '  "only_preferred_categories": false,\n'
        '  "min_budget_max": null,\n'
        '  "max_budget_max": null,\n'
        '  "initial_radius_meters": null,\n'
        '  "strict_category": null,\n'
        '  "include_coupon_default": null,\n'
        '  "is_exclusive": null,\n'
        '  "max_bundles": null,\n'
        '  "excluded_brands": ["nama atau kode BRD-/OSM-/PREV- yang diminta dihapus/dihindari"],\n'
        '  "excluded_categories": ["kategori yang diminta dihapus penuh, mis. otomotif, rokok, F&B"],\n'
        '  "previous_sponsors": [{"name": "nama brand", "category": null, "address_hint": null, "historical_amount": null, "historical_tier": null, "email_pic": null, "notes": null}]\n'
        "}"
    )

    try:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.0,
                response_mime_type="application/json",
            ),
        )
        raw_text = (getattr(response, "text", None) or "").strip()
        if not raw_text:
            return base
        raw_text = re.sub(
            r"^```(?:json)?\s*|\s*```$", "", raw_text, flags=re.IGNORECASE
        ).strip()
        parsed = json.loads(raw_text)
        if not isinstance(parsed, dict):
            return base

        def _pick_int(key: str, low: int, high: int) -> int | None:
            val = parsed.get(key)
            if isinstance(val, (int, float)) and not isinstance(val, bool) and low <= int(val) <= high:
                return int(val)
            return base[key]

        def _pick_bool(key: str) -> bool | None:
            val = parsed.get(key)
            if isinstance(val, bool):
                return val
            return base[key]

        def _pick_str_list(key: str, lower_items: bool = False) -> list[str]:
            raw_list = parsed.get(key)
            items = [
                str(x).strip().lower() if lower_items else str(x).strip()
                for x in (raw_list if isinstance(raw_list, list) else [])
                if str(x).strip()
            ]
            return list(dict.fromkeys([*items, *base[key]]))

        raw_prev = parsed.get("previous_sponsors")
        gemini_prev: list[dict[str, Any]] = []
        if isinstance(raw_prev, list):
            for entry in raw_prev:
                if not isinstance(entry, dict) or not str(entry.get("name") or "").strip():
                    continue
                raw_amt = entry.get("historical_amount")
                if isinstance(raw_amt, (int, float)) and not isinstance(raw_amt, bool) and raw_amt >= 0:
                    hist_amt = int(round(raw_amt))
                elif raw_amt:
                    hist_amt = _parse_currency_value(str(raw_amt))
                else:
                    hist_amt = None
                email_raw = str(entry.get("email_pic") or "").strip()
                gemini_prev.append(
                    {
                        "name": str(entry["name"]).strip()[:120],
                        "category": str(entry["category"]).strip()[:60] if entry.get("category") else None,
                        "address_hint": str(entry["address_hint"]).strip()[:300] if entry.get("address_hint") else None,
                        "historical_amount": hist_amt,
                        "historical_tier": str(entry["historical_tier"]).strip()[:80] if entry.get("historical_tier") else None,
                        "email_pic": email_raw[:150] if "@" in email_raw else None,
                        "notes": str(entry["notes"]).strip()[:500] if entry.get("notes") else "Ditambahkan lewat teks command bar",
                        "selected": True,
                    }
                )

        excl_cats = _pick_str_list("excluded_categories")
        excl_cats_low = {c.lower() for c in excl_cats}
        pref_cats = [
            c for c in _pick_str_list("preferred_categories") if c.lower() not in excl_cats_low
        ]

        merged = {
            "preferred_categories": pref_cats,
            "preferred_keywords": _pick_str_list("preferred_keywords", lower_items=True),
            "only_preferred_categories": (
                bool(parsed["only_preferred_categories"])
                if isinstance(parsed.get("only_preferred_categories"), bool)
                else base["only_preferred_categories"]
            ),
            "min_budget_max": _pick_int("min_budget_max", 100_000, 1_000_000_000),
            "max_budget_max": _pick_int("max_budget_max", 100_000, 1_000_000_000),
            "initial_radius_meters": _pick_int("initial_radius_meters", 500, 50_000),
            "strict_category": _pick_bool("strict_category"),
            "include_coupon_default": _pick_bool("include_coupon_default"),
            "is_exclusive": _pick_bool("is_exclusive"),
            "max_bundles": _pick_int("max_bundles", 1, 15),
            "excluded_brands": _pick_str_list("excluded_brands"),
            "excluded_categories": excl_cats,
            "previous_sponsors": _dedup_prev_sponsors(base["previous_sponsors"], gemini_prev),
            "parse_source": f"gemini:{model_name}",
        }
        event_cats_low = {c.strip().lower() for c in event_categories}
        if (
            merged["strict_category"] is None
            and any(c.lower() not in event_cats_low for c in merged["preferred_categories"])
            and not merged["only_preferred_categories"]
        ):
            merged["strict_category"] = False
        return merged
    except Exception:
        return base


def _apply_revision_candidate_filters(
    candidates: list[dict[str, Any]],
    conflict_groups: list[dict[str, Any]],
    payload: AgentRunPayload,
    allow_fallback: bool,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str], bool]:
    """Terapkan filter/prioritas hasil revisi tanpa mengubah signature brand_tool.py."""
    notes: list[str] = []
    unmet_constraint = False
    working = list(candidates)

    # 1. Kecualikan brand yang diminta dihapus
    if payload.excluded_categories:
        excl_cats = [e.strip().lower() for e in payload.excluded_categories if e.strip()]
        before = len(working)
        working = [
            c for c in working
            if not any(
                tok in f"{c.get('category') or ''} {c.get('sub_category') or ''} {c.get('name') or ''}".lower()
                for tok in excl_cats
            )
        ]
        removed = before - len(working)
        if removed > 0:
            notes.append(f"{removed} merek dikecualikan (kategori: {', '.join(payload.excluded_categories)})")

    if payload.excluded_brands:
        excl_low = [e.strip().lower() for e in payload.excluded_brands if e.strip()]
        before = len(working)
        working = [
            c
            for c in working
            if not any(
                token in str(c.get("name") or "").lower()
                or token == str(c.get("brand_code") or "").lower()
                or token == str(c.get("id") or "").lower()
                for token in excl_low
            )
        ]
        removed = before - len(working)
        if removed > 0:
            notes.append(f"{removed} merek dikecualikan ({', '.join(payload.excluded_brands)})")

    # 2. Filter batas budget_max
    if payload.min_budget_max is not None or payload.max_budget_max is not None:
        budget_matched = [
            c
            for c in working
            if (payload.min_budget_max is None or int(c.get("budget_max") or 0) >= payload.min_budget_max)
            and (payload.max_budget_max is None or int(c.get("budget_max") or 0) <= payload.max_budget_max)
        ]
        if budget_matched:
            working = budget_matched
            if payload.min_budget_max is not None:
                notes.append(f"filter budget_max >= {_format_rupiah(payload.min_budget_max)} ({len(working)} lolos)")
            if payload.max_budget_max is not None:
                notes.append(f"filter budget_max <= {_format_rupiah(payload.max_budget_max)} ({len(working)} lolos)")
        else:
            unmet_constraint = True
            if allow_fallback:
                working = sorted(
                    working,
                    key=lambda c: int(c.get("budget_max") or 0),
                    reverse=(payload.min_budget_max is not None),
                )
                notes.append(
                    "PERINGATAN: belum ada merek yang memenuhi batas budget revisi; menampilkan alternatif terdekat"
                )
            else:
                working = []

    # 3. Prioritas / filter kategori & kata kunci revisi
    match_tokens = list(
        dict.fromkeys(
            [
                *(t.strip().lower() for t in payload.preferred_keywords if t.strip()),
                *(t.strip().lower() for t in payload.preferred_categories if t.strip()),
            ]
        )
    )
    if match_tokens:
        preferred: list[dict[str, Any]] = []
        others: list[dict[str, Any]] = []
        for c in working:
            haystack = f"{c.get('category') or ''} {c.get('sub_category') or ''} {c.get('name') or ''}".lower()
            if any(tok in haystack for tok in match_tokens):
                preferred.append(c)
            else:
                others.append(c)

        if payload.only_preferred_categories:
            if preferred:
                working = preferred
                notes.append(
                    f"fokus kategori {', '.join(payload.preferred_categories or match_tokens)} ({len(working)} merek)"
                )
            else:
                unmet_constraint = True
                if allow_fallback:
                    notes.append(
                        f"PERINGATAN: tidak ditemukan merek untuk fokus {', '.join(payload.preferred_categories or match_tokens)}; menampilkan opsi tersedia"
                    )
                else:
                    working = []
        else:
            if preferred:
                working = [*preferred, *others]
                notes.append(
                    f"{len(preferred)} merek {', '.join(payload.preferred_categories or match_tokens)} diprioritaskan di urutan teratas"
                )
            elif not allow_fallback:
                unmet_constraint = True

    # Sinkronkan conflict_groups dengan kandidat yang masih tersisa
    valid_ids = {str(c.get("id")) for c in working if c.get("id")}
    synced_conflicts = []
    for g in conflict_groups:
        kept_ids = [str(bid) for bid in (g.get("brand_ids") or []) if str(bid) in valid_ids]
        if len(kept_ids) >= 2:
            synced_conflicts.append({**g, "brand_ids": kept_ids})

    return working, synced_conflicts, notes, unmet_constraint


# ---------------------------------------------------------------------
# Generator Kreatif (Gemini SDK + Fallback Deterministik)
# ---------------------------------------------------------------------
def _sanitize_coupon_code(raw: str) -> str:
    cleaned = re.sub(r"[^A-Z0-9-]", "", raw.upper().replace(" ", "-"))
    cleaned = re.sub(r"-{2,}", "-", cleaned).strip("-")
    return cleaned[:28] if cleaned else "SPONSY-ACT-01"


def _make_unique_coupon_code(
    brand_name: str,
    brand_code: str,
    candidate_code: str | None,
    used_codes: set[str],
) -> str:
    if candidate_code:
        base = _sanitize_coupon_code(candidate_code)
    else:
        clean_name = re.sub(r"\(sintetis\)", "", brand_name, flags=re.IGNORECASE).strip()
        first_token = re.sub(
            r"[^A-Z0-9]",
            "",
            clean_name.upper().split()[0] if clean_name else "BRAND",
        )[:8]
        code_suffix = re.sub(r"[^0-9]", "", brand_code)[-3:] or "01"
        base = f"SPONSY-{first_token}-{code_suffix}"

    unique = base
    counter = 2
    while unique in used_codes:
        unique = f"{base[:24]}-{counter}"
        counter += 1
    used_codes.add(unique)
    return unique


def _template_copy_for_brand(
    event: dict[str, Any],
    brand: dict[str, Any],
    tier_name: str,
    audience_summary: dict[str, Any],
    include_coupon: bool,
    roi_summary: dict[str, Any],
) -> dict[str, Any]:
    """Fallback deterministik saat Gemini API tidak aktif / kuota habis."""
    category = str(brand.get("category") or "").strip().lower()
    sub_cat = str(brand.get("sub_category") or "").replace("_", " ")
    brand_name = str(brand.get("name") or "Brand Sponsor").replace("(Sintetis)", "").strip()
    dominant = str(audience_summary.get("dominant_persona") or "pengunjung muda setempat")
    distance_km = brand.get("distance_km")
    event_title = str(event.get("title") or "acara ini")

    if "f&b" in category or "kopi" in sub_cat:
        idea = (
            f"Sudut mencicipi & seduh interaktif ({brand_name} Corner) di area venue "
            f"{event_title} dengan display produk unggulan."
        )
        offer = (
            "Gratis upsize atau add-on khusus pemegang e-ticket (min. transaksi Rp30.000) — opsional"
        )
    elif "skincare" in category:
        idea = (
            f"Mini consultation & skin-check station {brand_name} dengan area foto estetik "
            "untuk interaksi langsung bersama audiens."
        )
        offer = "Klaim sampel produk gratis di booth dengan scan e-ticket (stok terbatas) — opsional"
    elif "fesyen" in category or "gaya hidup" in category:
        idea = (
            f"Showcase corner & mini drop zone {brand_name} yang menampilkan koleksi pilihan "
            "sesuai gaya penonton acara."
        )
        offer = (
            "Kode check-in booth untuk undian merchandise eksklusif (tanpa potongan harga) — opsional"
        )
    elif "fintech" in category or "telekomunikasi" in category:
        idea = (
            f"Digital experience booth {brand_name} dengan panduan aktivasi instan "
            "dan tantangan interaktif di layar booth."
        )
        offer = "Bonus saldo/kuota pendaftaran khusus peserta acara lewat kode unik — opsional"
    else:
        idea = (
            f"Area aktivasi & showcase interaktif {brand_name} di titik strategis venue "
            f"({tier_name}) untuk meningkatkan interaksi pengunjung."
        )
        offer = "Kode registrasi booth untuk akses hadiah/benefit khusus pengunjung — opsional"

    if not include_coupon:
        idea = (
            f"Showcase & brand presence corner {brand_name} ({tier_name}) yang fokus "
            "pada pengalaman visual, edukasi produk, dan eksposur panggung tanpa program diskon."
        )
        offer = None

    dist_label = (
        f"berjarak {distance_km} km dari venue"
        if distance_km is not None
        else "jangkauan fleksibel / tanpa pin lokasi fisik"
    )
    prev_prefix = (
        "Terima kasih atas kolaborasi di edisi sebelumnya — kami mengusulkan kelanjutan/upgrade kerja sama. "
        if brand.get("is_previous_sponsor")
        else ""
    )
    pitch = (
        f"{prev_prefix}Cocok dengan {dominant} (fit score {brand.get('fit_score', 0)}/100), "
        f"{dist_label}. {roi_summary['note']}"
    )

    return {
        "activation_idea": idea,
        "pitch_rationale": pitch,
        "discount_offer": offer,
        "suggested_coupon_code": None,
        "generator": "deterministic_fallback",
    }


def _call_gemini_for_bundle_copy(
    event: dict[str, Any],
    brand: dict[str, Any],
    tier_name: str,
    allocated_assets: list[dict[str, Any]],
    audience_summary: dict[str, Any],
    include_coupon: bool,
    roi_summary: dict[str, Any],
    revision_note: str | None = None,
) -> dict[str, Any] | None:
    """Panggil Gemini SDK (google-genai) untuk menghasilkan ide aktivasi & copy personal."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None

    try:
        from google import genai
        from google.genai import types
    except ImportError:
        return None

    model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
    assets_text = ", ".join(f"{a['qty']}x {a['asset_name']}" for a in allocated_assets)
    top_interests = ", ".join(
        f"{item.get('interest')} ({item.get('percentage')}%)"
        for item in (audience_summary.get("top_interests") or [])[:4]
    )

    coupon_instruction = (
        "Sertakan 'discount_offer' yang RAMAH MARGIN (utamakan bundling, gratis upsize, "
        "klaim sampel, belanja minimum, atau kode check-in undian — hindari diskon persen polos yang besar) "
        "serta 'suggested_coupon_code' singkat huruf kapital dipisah tanda hubung (contoh: SPONSY-SENJA-20)."
        if include_coupon
        else "JANGAN buat kupon atau diskon. Isi 'discount_offer' dengan null dan 'suggested_coupon_code' dengan null. Fokuskan ide aktivasi pada pengalaman booth & awareness."
    )

    revision_line = (
        f"Catatan revisi panitia (WAJIB diikuti bila relevan): {revision_note}\n\n"
        if revision_note
        else ""
    )
    dist_txt = (
        f"{brand.get('distance_km')} km"
        if brand.get("distance_km") is not None
        else "tidak terpetakan / nasional"
    )
    prev_line = (
        f"Status Mitra: SPONSOR TAHUN LALU (tier: {brand.get('historical_tier') or '-'}, "
        f"nilai historis: {brand.get('historical_amount') or '-'}, catatan: {brand.get('historical_notes') or '-'}). "
        "Gunakan nada warm outreach (ajak lanjut/upgrade kerja sama, bukan perkenalan dingin).\n"
        if brand.get("is_previous_sponsor")
        else ""
    )

    prompt = (
        "Kamu adalah perancang strategi sponsorship B2B untuk aplikasi Sponsy. "
        "Jawab HANYA dalam format JSON valid tanpa markdown fence.\n\n"
        f"Acara: {event.get('title')} ({event.get('event_type')}) di {event.get('city')}.\n"
        f"Audiens: {audience_summary.get('dominant_persona', '-')} | "
        f"Minat utama: {top_interests or '-'}.\n"
        f"Brand: {brand.get('name')} | Kategori: {brand.get('category')} / {brand.get('sub_category')} | "
        f"Jarak: {dist_txt} | Fit score: {brand.get('fit_score')}/100.\n"
        f"{prev_line}"
        f"Tier: {tier_name} | Fasilitas: {assets_text}.\n"
        f"ROI terhitung sistem (jangan ubah angka): {roi_summary['note']}\n"
        f"Aturan Kupon: {coupon_instruction}\n\n"
        f"{revision_line}"
        "Format JSON yang wajib dikembalikan:\n"
        "{\n"
        '  "activation_idea": "1-2 kalimat konkret ide aktivasi booth/acara sesuai brand",\n'
        '  "pitch_rationale": "1-2 kalimat alasan bisnis & kecocokan audiens/ROI",\n'
        '  "discount_offer": "teks penawaran ramah margin atau null",\n'
        '  "suggested_coupon_code": "KODE-UNIK atau null"\n'
        "}"
    )

    try:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.5,
                response_mime_type="application/json",
            ),
        )
        raw_text = (getattr(response, "text", None) or "").strip()
        if not raw_text:
            return None
        raw_text = re.sub(
            r"^```(?:json)?\s*|\s*```$", "", raw_text, flags=re.IGNORECASE
        ).strip()
        parsed = json.loads(raw_text)
        if not isinstance(parsed, dict) or not parsed.get("activation_idea"):
            return None
        return {
            "activation_idea": str(parsed["activation_idea"]).strip()[:600],
            "pitch_rationale": str(parsed.get("pitch_rationale") or "").strip()[:600],
            "discount_offer": (
                str(parsed["discount_offer"]).strip()[:300]
                if include_coupon and parsed.get("discount_offer")
                else None
            ),
            "suggested_coupon_code": (
                str(parsed["suggested_coupon_code"]).strip()
                if include_coupon and parsed.get("suggested_coupon_code")
                else None
            ),
            "generator": f"gemini:{model_name}",
        }
    except Exception:
        return None


# ---------------------------------------------------------------------
# Tool 4: generate_activation_bundle
# ---------------------------------------------------------------------
def generate_activation_bundle(
    run_id: str,
    event: dict[str, Any],
    audience_summary: dict[str, Any],
    valuation_result: dict[str, Any],
    selected_candidates: list[dict[str, Any]],
    conflict_alternates: list[dict[str, Any]] | None = None,
    include_coupon_default: bool = True,
    include_coupon_overrides: dict[str, bool] | None = None,
    is_exclusive: bool = False,
    use_gemini: bool = True,
    revision_note: str | None = None,
) -> dict[str, Any]:
    """Susun paket lengkap (aset + ide aktivasi + ROI + kupon opsional) lalu simpan ke DB."""
    overrides = include_coupon_overrides or {}
    event_id = str(event["id"])
    tiers = sorted(
        valuation_result.get("tiers") or [],
        key=lambda t: int(t.get("recommended_price") or 0),
        reverse=True,
    )
    applied_pricing = valuation_result.get("applied_pricing") or {}

    if not tiers or not selected_candidates:
        return {
            "bundles": [],
            "primary_bundle_count": 0,
            "alternate_bundle_count": 0,
            "total_package_value": 0,
            "generators_used": [],
        }

    # Baca sisa stok venue_assets (hanya simulasi pengecekan; pengurangan final saat approve)
    venue_assets_db = _fetch_venue_assets(event_id)
    remaining_asset_qty: dict[str, int] = {
        code: max(0, int(row.get("total_qty") or 0) - int(row.get("allocated_qty") or 0))
        for code, row in venue_assets_db.items()
    }
    remaining_tier_slots: dict[str, int] = {
        str(t["tier_name"]): int(t.get("recommended_slots") or 1) for t in tiers
    }

    alt_list = conflict_alternates or []
    alt_ids = {str(a["id"]) for a in alt_list}
    primary_tier_by_sub_cat: dict[str, tuple[dict[str, Any], list[dict[str, Any]]]] = {}

    used_coupon_codes: set[str] = set()
    created_bundles: list[dict[str, Any]] = []
    generators_used: list[str] = []

    for brand in [*selected_candidates, *alt_list]:
        brand_id = str(brand["id"])
        brand_name = str(brand.get("name") or "")
        brand_code = str(brand.get("brand_code") or "")
        sub_cat = str(brand.get("sub_category") or "").strip().lower()
        budget_max = int(brand.get("budget_max") or 0)
        include_coupon = bool(overrides.get(brand_id, include_coupon_default))
        is_alt = brand_id in alt_ids

        chosen_tier: dict[str, Any] | None = None
        chosen_pricing: dict[str, Any] | None = None
        allocated_assets: list[dict[str, Any]] = []

        if is_alt and sub_cat in primary_tier_by_sub_cat:
            # Pesaing konflik berbagi slot & aset yang sama; hanya 1 pemenang disetujui HITL
            chosen_tier, base_assets = primary_tier_by_sub_cat[sub_cat]
            chosen_pricing = _compute_bundle_pricing(
                chosen_tier, applied_pricing, include_coupon, is_exclusive
            )
            allocated_assets = [dict(a) for a in base_assets]
        else:
            # Pilih tier tertinggi yang slotnya masih ada dan sesuai daya beli brand
            for tier in tiers:
                t_name = str(tier["tier_name"])
                if remaining_tier_slots.get(t_name, 0) <= 0:
                    continue
                pricing = _compute_bundle_pricing(
                    tier, applied_pricing, include_coupon, is_exclusive
                )
                if budget_max >= pricing["floor_price"]:
                    chosen_tier = tier
                    chosen_pricing = pricing
                    break

            if chosen_tier is None:
                # Fallback ke slot tersisa termurah bila masih ada
                for tier in reversed(tiers):
                    t_name = str(tier["tier_name"])
                    if remaining_tier_slots.get(t_name, 0) > 0:
                        chosen_tier = tier
                        chosen_pricing = _compute_bundle_pricing(
                            tier, applied_pricing, include_coupon, is_exclusive
                        )
                        break

            if chosen_tier is None or chosen_pricing is None:
                continue

            tier_name_tmp = str(chosen_tier["tier_name"])
            remaining_tier_slots[tier_name_tmp] -= 1

            # Alokasikan fasilitas utama (cegah double-booking bila stok venue_assets diatur)
            template_assets = ASSET_CATALOG_BY_TIER.get(
                tier_name_tmp,
                [
                    {"asset_code": "MC-ADLIBS", "asset_name": "Slot Ad-Libs MC", "qty": 1},
                    {"asset_code": "ETICKET-BANNER", "asset_name": "Banner E-Ticket Digital", "qty": 1},
                ],
            )
            for item in template_assets:
                code = item["asset_code"]
                qty = int(item["qty"])
                if code in remaining_asset_qty:
                    if remaining_asset_qty[code] < qty:
                        continue
                    remaining_asset_qty[code] -= qty
                allocated_assets.append(dict(item))

            if not allocated_assets:
                allocated_assets = [dict(a) for a in template_assets]

            if sub_cat:
                primary_tier_by_sub_cat[sub_cat] = (chosen_tier, allocated_assets)

        tier_name = str(chosen_tier["tier_name"])

        # Generate ide aktivasi & copy (Gemini -> fallback deterministik)
        copy_data: dict[str, Any] | None = None
        if use_gemini:
            copy_data = _call_gemini_for_bundle_copy(
                event=event,
                brand=brand,
                tier_name=tier_name,
                allocated_assets=allocated_assets,
                audience_summary=audience_summary,
                include_coupon=include_coupon,
                roi_summary=chosen_pricing["roi_summary"],
                revision_note=revision_note,
            )
        if copy_data is None:
            copy_data = _template_copy_for_brand(
                event=event,
                brand=brand,
                tier_name=tier_name,
                audience_summary=audience_summary,
                include_coupon=include_coupon,
                roi_summary=chosen_pricing["roi_summary"],
            )

        generators_used.append(copy_data["generator"])

        coupon_code: str | None = None
        discount_offer: str | None = None
        if include_coupon:
            discount_offer = copy_data["discount_offer"] or (
                "Promo aktivasi khusus pemegang e-ticket (min. belanja berlaku) — opsional"
            )
            coupon_code = _make_unique_coupon_code(
                brand_name=brand_name,
                brand_code=brand_code,
                candidate_code=copy_data.get("suggested_coupon_code"),
                used_codes=used_coupon_codes,
            )

        db_record = {
            "run_id": run_id,
            "event_id": event_id,
            "brand_id": brand_id,
            "tier_name": tier_name,
            "package_price": chosen_pricing["package_price"],
            "is_exclusive": is_exclusive,
            "include_coupon": include_coupon,
            "discount_offer": discount_offer,
            "coupon_code": coupon_code,
            "estimated_claims": chosen_pricing["estimated_claims"],
            "allocated_assets": allocated_assets,
            "activation_idea": copy_data["activation_idea"],
            "pitch_rationale": copy_data["pitch_rationale"],
            "status": "PROPOSED",
        }

        inserted = _supabase_request(
            "POST",
            "activation_bundles",
            payload=db_record,
            prefer="return=representation",
        )
        saved = inserted[0] if inserted else db_record
        created_bundles.append(
            {
                **saved,
                "bundle_id": saved.get("id"),
                "brand_name": brand_name,
                "brand_code": brand_code,
                "fit_score": brand.get("fit_score"),
                "has_conflict": brand.get("has_conflict", False),
                "is_conflict_alternate": is_alt,
                "is_previous_sponsor": bool(brand.get("is_previous_sponsor", False)),
                "has_location": bool(brand.get("has_location", brand.get("lat") is not None)),
                "roi_summary": chosen_pricing["roi_summary"],
                "generator": copy_data["generator"],
            }
        )

    # Hitung total nilai paket hanya dari kandidat utama (hindari dobel hitung pesaing konflik)
    total_package_value = sum(
        int(b.get("package_price") or 0)
        for b in created_bundles
        if str(b.get("brand_id") or "") not in alt_ids
    )
    primary_count = sum(1 for b in created_bundles if not b.get("is_conflict_alternate"))
    alternate_count = len(created_bundles) - primary_count

    return {
        "bundles": created_bundles,
        "primary_bundle_count": primary_count,
        "alternate_bundle_count": alternate_count,
        "total_package_value": total_package_value,
        "generators_used": sorted(set(generators_used)),
    }


# ---------------------------------------------------------------------
# Stub Aman Tool 5 (Anggota 4)
# ---------------------------------------------------------------------
def _invoke_tool_5_compile_docs(
    run_id: str, event_id: str, bundles: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], str]:
    """Panggil compile_proposal_and_mou (Anggota 4) bila modulnya sudah tersedia."""
    try:
        from tools.document_tool import compile_proposal_and_mou
    except ImportError:
        return [], "stub_module_missing"

    res = compile_proposal_and_mou(
        run_id=run_id, event_id=event_id, bundles=bundles
    )
    proposals = (res or {}).get("proposals") or []
    return proposals, "compiled"


# ---------------------------------------------------------------------
# Orkestrator Utama (Tool 1 -> Tool 2 -> Tool 3 + Replan -> Tool 4 -> Tool 5)
# ---------------------------------------------------------------------
def run_agent_pipeline(
    run_id: str, event: dict[str, Any], payload: AgentRunPayload
) -> dict[str, Any]:
    event_id = str(event["id"])
    target_fund = int(event["target_fund"])
    categories = event.get("target_categories") or []
    city = str(event.get("city") or "Semarang")
    logger = _RunLogger(run_id)

    try:
        logger.log(
            phase="PLAN",
            status="RUNNING",
            message=(
                f"Memulai orkestrasi sponsor untuk '{event.get('title')}' di {city} "
                f"(target dana {_format_rupiah(target_fund)}, radius awal {payload.initial_radius_meters} m)."
            ),
            metadata={
                "target_fund": target_fund,
                "categories": categories,
                "is_exclusive": payload.is_exclusive,
                "include_coupon_default": payload.include_coupon_default,
            },
        )

        if payload.revision_note:
            logger.log(
                phase="REPLAN",
                status="WARNING",
                message=(
                    f"Eksekusi revisi dari run sebelumnya ({payload.parent_run_id or '-'}): "
                    f"\"{payload.revision_note}\" "
                    f"(parser: {payload.revision_parse_source or 'deterministic'})."
                ),
                metadata={
                    "parent_run_id": payload.parent_run_id,
                    "preferred_categories": payload.preferred_categories,
                    "min_budget_max": payload.min_budget_max,
                    "max_budget_max": payload.max_budget_max,
                    "excluded_brands": payload.excluded_brands,
                    "initial_radius_meters": payload.initial_radius_meters,
                    "include_coupon_default": payload.include_coupon_default,
                    "is_exclusive": payload.is_exclusive,
                },
            )


        # ---- TOOL 1: query_audience_db ----
        logger.log(
            phase="TOOL_CALL",
            tool_name="query_audience_db",
            status="RUNNING",
            message="Mengambil ringkasan profil audiens anonim dari tabel audiences.",
        )
        audience_summary = query_audience_db(event_id)
        data_source_label = (
            "data tabel audiences"
            if int(audience_summary.get("total_attendees") or 0) > 0
            else f"proyeksi kapasitas venue ({event.get('capacity')} orang)"
        )
        logger.log(
            phase="OBSERVATION",
            tool_name="query_audience_db",
            status="SUCCESS",
            message=(
                f"Profil audiens siap ({audience_summary.get('total_attendees', 0)} data; "
                f"sumber: {data_source_label}). Persona dominan: {audience_summary.get('dominant_persona')}"
            ),
            metadata={"total_attendees": audience_summary.get("total_attendees", 0)},
        )

        # ---- TOOL 2: calculate_sponsorship_tiers ----
        logger.log(
            phase="TOOL_CALL",
            tool_name="calculate_sponsorship_tiers",
            status="RUNNING",
            message="Menghitung valuasi deterministik paket sponsor (CPM + CPA opsional + nilai aset).",
        )
        valuation_result = calculate_sponsorship_tiers(
            event_id=event_id,
            target_fund=target_fund,
            categories=categories,
            audience_summary=audience_summary,
            is_exclusive=payload.is_exclusive,
        )
        logger.log(
            phase="OBSERVATION",
            tool_name="calculate_sponsorship_tiers",
            status="SUCCESS",
            message=(
                f"Valuasi {len(valuation_result.get('tiers', []))} tier selesai "
                f"(estimasi paket penuh {_format_rupiah(valuation_result.get('estimated_total_funding', 0))}, "
                f"cakupan {valuation_result.get('target_coverage_pct', 0)}%)."
            ),
            metadata={
                "estimated_total_funding": valuation_result.get("estimated_total_funding"),
                "pricing_source": (valuation_result.get("applied_pricing") or {}).get("source"),
            },
        )

        _update_agent_run(
            run_id,
            {
                "audience_summary": audience_summary,
                "valuation_result": valuation_result,
            },
        )

        # ---- TOOL 3: search_brand_directory + SELF-CORRECTION LOOP ----
        radius = payload.initial_radius_meters
        strict_cat = payload.strict_category
        replan_count = 0
        brand_result: dict[str, Any] = {}
        selected_candidates: list[dict[str, Any]] = []
        conflict_alternates: list[dict[str, Any]] = []
        projected_funding = 0
        resolved_prev_cache: dict[str, dict[str, Any]] = {}
        prev_sponsors_list = [s.model_dump() for s in payload.previous_sponsors if s.selected]


        while True:
            search_categories = (
                list(payload.preferred_categories)
                if payload.only_preferred_categories and payload.preferred_categories
                else list(dict.fromkeys([*categories, *payload.preferred_categories]))
            )
            logger.log(
                phase="TOOL_CALL",
                tool_name="search_brand_directory",
                status="RUNNING",
                message=(
                    f"Mencari kandidat merek di radius {radius} m "
                    f"(strict_category={strict_cat}, iterasi replan={replan_count})."
                ),
                metadata={
                    "radius_meters": radius,
                    "strict_category": strict_cat,
                    "categories": search_categories,
                },
            )
            brand_result = search_brand_directory(
                city=city,
                categories=search_categories,
                radius_meters=radius,
                venue_lat=event.get("venue_lat"),
                venue_lng=event.get("venue_lng"),
                audience_summary=audience_summary,
                valuation_result=valuation_result,
                strict_category=strict_cat,
                prefer_cache=payload.prefer_cache,
                min_candidates=payload.min_candidates,
                limit=15,
                allow_local_fallback=True,
            )

            raw_candidates = brand_result.get("candidate_brands") or []
            raw_conflicts = brand_result.get("conflict_groups") or []
            prev_notes: list[str] = []
            if prev_sponsors_list:
                raw_candidates, raw_conflicts, prev_notes = merge_previous_sponsors_into_candidates(
                    candidates=raw_candidates,
                    previous_sponsors=prev_sponsors_list,
                    city=city,
                    venue_lat=event.get("venue_lat"),
                    venue_lng=event.get("venue_lng"),
                    audience_summary=audience_summary,
                    valuation_result=valuation_result,
                    target_categories=search_categories,
                    radius_meters=radius,
                    resolved_cache=resolved_prev_cache,
                )

            all_candidates, conflict_groups, filter_notes, unmet_revision = (
                _apply_revision_candidate_filters(
                    candidates=raw_candidates,
                    conflict_groups=raw_conflicts,
                    payload=payload,
                    allow_fallback=(replan_count >= MAX_REPLAN_ITERATIONS),
                )
            )
            filter_notes = [*prev_notes, *filter_notes]
            brand_result["candidate_brands"] = all_candidates
            brand_result["conflict_groups"] = conflict_groups

            selected_candidates, conflict_alternates = _pick_candidates_with_conflicts(
                all_candidates, payload.max_bundles, conflict_groups
            )
            projected_funding = _estimate_reachable_funding(
                selected_candidates=selected_candidates,
                valuation_result=valuation_result,
                include_coupon_default=payload.include_coupon_default,
                include_coupon_overrides=payload.include_coupon_overrides,
                is_exclusive=payload.is_exclusive,
            )

            filter_suffix = (
                f" Filter revisi: {'; '.join(filter_notes)}."
                if filter_notes
                else ""
            )
            logger.log(
                phase="OBSERVATION",
                tool_name="search_brand_directory",
                status="SUCCESS",
                message=(
                    f"Ditemukan {len(all_candidates)} kandidat ({len(conflict_groups)} grup konflik, "
                    f"{len(selected_candidates)} slot utama + {len(conflict_alternates)} opsi pesaing HITL). "
                    f"Potensi dana realistis: {_format_rupiah(projected_funding)} dari target {_format_rupiah(target_fund)}."
                    f"{filter_suffix}"
                ),
                metadata={
                    "brands_source": brand_result.get("brands_source"),
                    "geo_source": brand_result.get("geo_source"),
                    "total_matched": len(all_candidates),
                    "conflict_count": len(conflict_groups),
                    "projected_funding": projected_funding,
                    "radius_meters": radius,
                    "filter_notes": filter_notes,
                },
            )

            needs_more_brands = (
                bool(brand_result.get("needs_replan"))
                or unmet_revision
                or (len(selected_candidates) < min(payload.min_candidates, payload.max_bundles))
            )
            short_on_fund = projected_funding < target_fund

            if (
                (needs_more_brands or short_on_fund)
                and replan_count < MAX_REPLAN_ITERATIONS
            ):
                replan_count += 1
                next_radius = min(
                    50000,
                    max(
                        int(brand_result.get("suggested_radius_meters") or 0),
                        radius * 2,
                    ),
                )
                reason_parts = []
                if unmet_revision:
                    reason_parts.append("kriteria revisi belum terpenuhi")
                if len(selected_candidates) < min(payload.min_candidates, payload.max_bundles) or brand_result.get("needs_replan"):
                    reason_parts.append(
                        f"kandidat unik hanya {len(selected_candidates)}"
                    )
                if short_on_fund:
                    reason_parts.append(
                        f"potensi dana {_format_rupiah(projected_funding)} < target {_format_rupiah(target_fund)}"
                    )
                next_strict = (
                    False
                    if (
                        replan_count == MAX_REPLAN_ITERATIONS
                        and (short_on_fund or unmet_revision)
                    )
                    else strict_cat
                )
                logger.log(
                    phase="REPLAN",
                    tool_name="search_brand_directory",
                    status="WARNING",
                    message=(
                        f"Self-correction #{replan_count}: {', '.join(reason_parts)}. "
                        f"Memperluas radius {radius} m -> {next_radius} m"
                        + (
                            " & melonggarkan filter kategori."
                            if not next_strict and strict_cat
                            else "."
                        )
                    ),
                    metadata={
                        "replan_count": replan_count,
                        "old_radius": radius,
                        "new_radius": next_radius,
                        "strict_category": next_strict,
                    },
                )
                radius = next_radius
                strict_cat = next_strict
                _update_agent_run(
                    run_id,
                    {
                        "status": "REPLANNING",
                        "replan_count": replan_count,
                        "search_radius_meters": radius,
                        "geo_source": brand_result.get("geo_source"),
                        "candidate_brands": all_candidates,
                        "conflict_groups": conflict_groups,
                    },
                )
                continue

            break

        # Guard: pastikan data brands berasal dari Supabase (hindari error FK 23503)
        if brand_result.get("brands_source") != "supabase_brands":
            raise RuntimeError(
                "Tabel brands di Supabase masih kosong (terbaca fallback lokal). "
                "Jalankan python backend/seeds/seed_brands.py terlebih dahulu."
            )

        _update_agent_run(
            run_id,
            {
                "status": "RUNNING",
                "replan_count": replan_count,
                "search_radius_meters": radius,
                "geo_source": brand_result.get("geo_source"),
                "candidate_brands": brand_result.get("candidate_brands") or [],
                "conflict_groups": brand_result.get("conflict_groups") or [],
            },
        )

        # ---- TOOL 4: generate_activation_bundle ----
        logger.log(
            phase="TOOL_CALL",
            tool_name="generate_activation_bundle",
            status="RUNNING",
            message=(
                f"Menyusun paket aktivasi lengkap (fasilitas + ROI + kupon opsional) "
                f"untuk {len(selected_candidates)} merek utama"
                + (
                    f" dan {len(conflict_alternates)} opsi pesaing konflik."
                    if conflict_alternates
                    else "."
                )
            ),
        )
        bundle_result = generate_activation_bundle(
            run_id=run_id,
            event=event,
            audience_summary=audience_summary,
            valuation_result=valuation_result,
            selected_candidates=selected_candidates,
            conflict_alternates=conflict_alternates,
            include_coupon_default=payload.include_coupon_default,
            include_coupon_overrides=payload.include_coupon_overrides,
            is_exclusive=payload.is_exclusive,
            use_gemini=payload.use_gemini,
            revision_note=payload.revision_note,
        )
        bundles = bundle_result["bundles"]
        logger.log(
            phase="OBSERVATION",
            tool_name="generate_activation_bundle",
            status="SUCCESS",
            message=(
                f"{bundle_result['primary_bundle_count']} paket utama"
                + (
                    f" + {bundle_result['alternate_bundle_count']} opsi pesaing"
                    if bundle_result["alternate_bundle_count"] > 0
                    else ""
                )
                + f" tersimpan ke activation_bundles "
                f"(nilai slot utama {_format_rupiah(bundle_result['total_package_value'])}; "
                f"generator: {', '.join(bundle_result['generators_used']) or '-'})."
            ),
            metadata={
                "bundle_count": len(bundles),
                "primary_bundle_count": bundle_result["primary_bundle_count"],
                "alternate_bundle_count": bundle_result["alternate_bundle_count"],
                "total_package_value": bundle_result["total_package_value"],
                "generators_used": bundle_result["generators_used"],
                "roi_summaries": [
                    {
                        "brand_id": b["brand_id"],
                        "tier_name": b["tier_name"],
                        "include_coupon": b["include_coupon"],
                        "is_conflict_alternate": b.get("is_conflict_alternate", False),
                        "roi_summary": b["roi_summary"],
                    }
                    for b in bundles
                ],
            },
        )


        # ---- TOOL 5: compile_proposal_and_mou (Anggota 4 — aman dengan stub) ----
        proposals: list[dict[str, Any]] = []
        try:
            proposals, doc_status = _invoke_tool_5_compile_docs(run_id, event_id, bundles)
            if doc_status == "stub_module_missing":
                logger.log(
                    phase="OBSERVATION",
                    tool_name="compile_proposal_and_mou",
                    status="WARNING",
                    message=(
                        "Modul 4 (document_tool.py) belum tersedia — pembuatan PDF Proposal/MoU "
                        "dilewati sementara agar alur agen tetap berjalan."
                    ),
                )
            else:
                logger.log(
                    phase="OBSERVATION",
                    tool_name="compile_proposal_and_mou",
                    status="SUCCESS",
                    message=f"{len(proposals)} draf Proposal PDF & MoU selesai dibuat.",
                )
        except Exception as doc_exc:
            logger.log(
                phase="OBSERVATION",
                tool_name="compile_proposal_and_mou",
                status="WARNING",
                message=f"Pembuatan dokumen Modul 4 dilewati karena error: {doc_exc}",
            )

        # ---- GERBANG HUMAN-IN-THE-LOOP (WAJIB BERHENTI DI SINI) ----
        final_run = _update_agent_run(
            run_id,
            {
                "status": "AWAITING_HUMAN_AUTHORIZATION",
                "replan_count": replan_count,
                "search_radius_meters": radius,
                "error_message": None,
            },
        )
        logger.log(
            phase="HUMAN_GATE",
            status="INFO",
            message=(
                "Agen berhenti di gerbang persetujuan manusia (AWAITING_HUMAN_AUTHORIZATION). "
                "Tinjau kandidat merek, konflik pesaing, & opsi kupon sebelum mengirim penawaran."
            ),
            metadata={"bundle_count": len(bundles), "replan_count": replan_count},
        )

        return {
            "run": final_run,
            "logs": _fetch_agent_logs(run_id),
            "bundles": bundles,
            "proposals": proposals,
        }

    except Exception as exc:
        err_msg = str(exc)
        logger.log(
            phase="ERROR",
            status="ERROR",
            message=f"Orkestrasi agen berhenti karena error: {err_msg}",
        )
        try:
            _update_agent_run(
                run_id,
                {"status": "FAILED", "error_message": err_msg[:1000]},
            )
        except SupabaseError:
            pass
        raise


# ---------------------------------------------------------------------
# Tool 6: dispatch_sponsorship_offer (Dipicu HANYA oleh Approval Endpoint)
# ---------------------------------------------------------------------
def _apply_package_overrides_before_dispatch(
    bundle: dict[str, Any],
    brand_info: dict[str, Any],
    valuation_result: dict[str, Any],
    new_include_coupon: bool,
    new_is_exclusive: bool,
    used_codes: set[str],
) -> dict[str, Any]:
    """Perbarui harga paket (Cara 1) & opsi eksklusivitas saat diubah di Approval Gate."""
    tiers = valuation_result.get("tiers") or []
    applied_pricing = valuation_result.get("applied_pricing") or {}
    matched_tier = next(
        (t for t in tiers if str(t.get("tier_name")) == str(bundle.get("tier_name"))),
        None,
    )
    if not matched_tier:
        return bundle

    pricing = _compute_bundle_pricing(
        tier=matched_tier,
        applied_pricing=applied_pricing,
        include_coupon=new_include_coupon,
        is_exclusive=new_is_exclusive,
    )

    update_fields: dict[str, Any] = {
        "include_coupon": new_include_coupon,
        "is_exclusive": new_is_exclusive,
        "package_price": pricing["package_price"],
        "estimated_claims": pricing["estimated_claims"],
    }
    if new_include_coupon:
        code = bundle.get("coupon_code") or _make_unique_coupon_code(
            brand_name=str(brand_info.get("name") or "Brand"),
            brand_code=str(brand_info.get("brand_code") or "01"),
            candidate_code=None,
            used_codes=used_codes,
        )
        used_codes.add(str(code))
        update_fields["coupon_code"] = code
        update_fields["discount_offer"] = bundle.get("discount_offer") or (
            "Promo aktivasi khusus pemegang e-ticket (min. belanja berlaku) — opsional"
        )
    else:
        update_fields["coupon_code"] = None
        update_fields["discount_offer"] = None

    rows = _supabase_request(
        "PATCH",
        "activation_bundles",
        payload=update_fields,
        params={"id": f"eq.{bundle['id']}"},
        prefer="return=representation",
    )
    return rows[0] if rows else {**bundle, **update_fields}


def dispatch_sponsorship_offer(
    run_id: str,
    run: dict[str, Any],
    approved_brand_ids: list[str],
    approval_notes: str | None = None,
    resolved_conflict_winner_id: str | None = None,
    resolved_conflict_winners: dict[str, str] | None = None,
    coupon_overrides: dict[str, bool] | None = None,
    default_include_coupon: bool | None = None,
    default_is_exclusive: bool | None = None,
) -> dict[str, Any]:
    """Tool 6: Tandai bundle disetujui/ditolak & kirim ke proposals/mock_inbox (bila skema 04 siap)."""
    event_id = str(run["event_id"])
    event = _fetch_event(event_id) or {"id": event_id, "title": "Acara Sponsy"}
    bundles = _fetch_bundles(run_id)
    if not bundles:
        raise HTTPException(
            status_code=400, detail="Tidak ada activation_bundles pada run ini."
        )

    existing_logs = _fetch_agent_logs(run_id)
    next_step = (
        max((int(l.get("step_order") or 0) for l in existing_logs), default=0)
    ) + 1
    logger = _RunLogger(run_id, start_step=next_step)

    bundle_by_brand = {str(b["brand_id"]): b for b in bundles}
    valid_approved = [
        bid for bid in dict.fromkeys(approved_brand_ids) if bid in bundle_by_brand
    ]
    if not valid_approved:
        raise HTTPException(
            status_code=400,
            detail="Tidak ada approved_brand_ids yang cocok dengan activation_bundles pada run ini.",
        )

    candidate_map = {
        str(c.get("id")): c for c in (run.get("candidate_brands") or []) if c.get("id")
    }

    if resolved_conflict_winner_id:
            clean_winners = {
        str(k).strip().lower(): str(v)
        for k, v in (resolved_conflict_winners or {}).items()
        if str(k).strip() and v
    }
    if clean_winners:
        winner_labels = [
            f"{sub_cat}: {(candidate_map.get(bid) or {}).get('name') or bid}"
            for sub_cat, bid in clean_winners.items()
        ]
        logger.log(
            phase="DISPATCH",
            tool_name="dispatch_sponsorship_offer",
            status="INFO",
            message=f"Pemenang konflik dipilih EO: {'; '.join(winner_labels)}.",
            metadata={
                "resolved_conflict_winner_id": resolved_conflict_winner_id
                or next(iter(clean_winners.values())),
                "resolved_conflict_winners": clean_winners,
            },
        )
    elif resolved_conflict_winner_id:
        winner_name = str(
            (candidate_map.get(resolved_conflict_winner_id) or {}).get("name")
            or resolved_conflict_winner_id
        )
        logger.log(
            phase="DISPATCH",
            tool_name="dispatch_sponsorship_offer",
            status="INFO",
            message=f"Pemenang konflik dipilih EO: {winner_name}.",
            metadata={"resolved_conflict_winner_id": resolved_conflict_winner_id},
        )

    # Peringatan konflik eksklusivitas jika manusia menyetujui 2 kompetitor sekaligus
    sub_cat_counter: dict[str, list[str]] = {}
    for bid in valid_approved:
        c = candidate_map.get(bid) or {}
        sc = str(c.get("sub_category") or "").strip().lower()
        if sc:
            sub_cat_counter.setdefault(sc, []).append(str(c.get("name") or bid))
    for sc, names in sub_cat_counter.items():
        if len(names) >= 2:
            logger.log(
                phase="DISPATCH",
                tool_name="dispatch_sponsorship_offer",
                status="WARNING",
                message=(
                    f"Override eksklusivitas: EO menyetujui {len(names)} brand pesaing pada "
                    f"sub_category '{sc}' ({', '.join(names)})."
                ),
            )

    run_update_fields: dict[str, Any] = {
        "status": "APPROVED_DISPATCHING",
        "approved_brand_ids": valid_approved,
        "approval_notes": approval_notes,
        "approved_at": _now_iso(),
    }
    if default_is_exclusive is not None:
        run_update_fields["is_exclusive"] = bool(default_is_exclusive)

    _update_agent_run(run_id, run_update_fields)

    # Terapkan toggle kupon & eksklusivitas dari Approval Gate (jika ada)
    overrides = coupon_overrides or {}
    used_codes = {str(b["coupon_code"]) for b in bundles if b.get("coupon_code")}
    valuation_result = run.get("valuation_result") or {}
    for bid in valid_approved:
        b = bundle_by_brand[bid]
        target_coupon = overrides.get(
            bid,
            default_include_coupon
            if default_include_coupon is not None
            else bool(b.get("include_coupon", True)),
        )
        target_exclusive = (
            default_is_exclusive
            if default_is_exclusive is not None
            else bool(b.get("is_exclusive", False))
        )
        if (target_coupon != bool(b.get("include_coupon", True))) or (
            target_exclusive != bool(b.get("is_exclusive", False))
        ):
            bundle_by_brand[bid] = _apply_package_overrides_before_dispatch(
                bundle=b,
                brand_info=candidate_map.get(bid) or {},
                valuation_result=valuation_result,
                new_include_coupon=target_coupon,
                new_is_exclusive=target_exclusive,
                used_codes=used_codes,
            )

    # Update stok venue_assets di DB (best-effort; hormati constraint allocated_qty <= total_qty)
    venue_assets_db = _fetch_venue_assets(event_id)
    for bid in valid_approved:
        b = bundle_by_brand[bid]
        for asset in b.get("allocated_assets") or []:
            code = str(asset.get("asset_code") or "")
            qty = int(asset.get("qty") or 0)
            row = venue_assets_db.get(code)
            if not row or qty <= 0:
                continue
            new_alloc = int(row.get("allocated_qty") or 0) + qty
            if new_alloc <= int(row.get("total_qty") or 0):
                try:
                    _supabase_request(
                        "PATCH",
                        "venue_assets",
                        payload={"allocated_qty": new_alloc},
                        params={"id": f"eq.{row['id']}"},
                        prefer="return=minimal",
                    )
                    row["allocated_qty"] = new_alloc
                except SupabaseError:
                    pass

    # Tandai bundle yang tidak dipilih (termasuk pesaing yang kalah) menjadi REJECTED
    for bid, b in bundle_by_brand.items():
        if bid not in valid_approved:
            _supabase_request(
                "PATCH",
                "activation_bundles",
                payload={"status": "REJECTED"},
                params={"id": f"eq.{b['id']}"},
                prefer="return=minimal",
            )

    # Coba tulis/update proposals & mock_inbox (Anggota 4 / skema 04)
    inbox_entries: list[dict[str, Any]] = []
    dispatch_mode = "dispatched_to_inbox"
    now_iso = _now_iso()

    for bid in valid_approved:
        bundle = bundle_by_brand[bid]
        brand_info = candidate_map.get(bid) or {}
        brand_name = str(brand_info.get("name") or f"Brand {bid[:8]}")
        recipient_email = str(
            brand_info.get("sandbox_email") or "sponsor@example.invalid"
        )
        final_bundle_status = "APPROVED"
        proposal_id: str | None = None

        try:
            existing_props = (
                _supabase_request(
                    "GET",
                    "proposals",
                    params={
                        "run_id": f"eq.{run_id}",
                        "brand_id": f"eq.{bid}",
                        "select": "id,status",
                        "limit": "1",
                    },
                )
                or []
            )
            if existing_props:
                proposal_id = str(existing_props[0]["id"])
                _supabase_request(
                    "PATCH",
                    "proposals",
                    payload={"status": "DISPATCHED", "dispatched_at": now_iso},
                    params={"id": f"eq.{proposal_id}"},
                    prefer="return=minimal",
                )
            else:
                created_prop = _supabase_request(
                    "POST",
                    "proposals",
                    payload={
                        "run_id": run_id,
                        "event_id": event_id,
                        "brand_id": bid,
                        "bundle_id": bundle["id"],
                        "status": "DISPATCHED",
                        "dispatched_at": now_iso,
                    },
                    prefer="return=representation",
                )
                if created_prop:
                    proposal_id = str(created_prop[0]["id"])

            if proposal_id:
                coupon_note = (
                    f"Termasuk opsi kode aktivasi: {bundle.get('coupon_code')}."
                    if bundle.get("include_coupon") and bundle.get("coupon_code")
                    else "Paket fokus eksposur / awareness tanpa kode diskon."
                )
                _supabase_request(
                    "POST",
                    "mock_inbox",
                    payload={
                        "proposal_id": proposal_id,
                        "brand_id": bid,
                        "recipient_email": recipient_email,
                        "subject": (
                            f"Penawaran Sponsorship {bundle.get('tier_name')} — "
                            f"{event.get('title')}"
                        ),
                        "body_preview": (
                            f"Paket {_format_rupiah(bundle.get('package_price', 0))} "
                            f"({len(bundle.get('allocated_assets') or [])} fasilitas). "
                            f"{coupon_note}"
                        ),
                        "status": "UNREAD",
                    },
                    prefer="return=minimal",
                )
                final_bundle_status = "DISPATCHED"

        except SupabaseError as exc:
            if _is_missing_table_error(exc, "proposals") or _is_missing_table_error(
                exc, "mock_inbox"
            ):
                dispatch_mode = "stub_waiting_schema_04"
            else:
                dispatch_mode = "partial_waiting_module_4"
                logger.log(
                    phase="DISPATCH",
                    tool_name="dispatch_sponsorship_offer",
                    status="WARNING",
                    message=(
                        f"Pengiriman ke proposals/mock_inbox untuk {brand_name} belum lengkap: "
                        f"{exc.message}"
                    ),
                )

        _supabase_request(
            "PATCH",
            "activation_bundles",
            payload={"status": final_bundle_status},
            params={"id": f"eq.{bundle['id']}"},
            prefer="return=minimal",
        )
        inbox_entries.append(
            {
                "proposal_id": proposal_id,
                "brand_id": bid,
                "brand_name": brand_name,
                "status": final_bundle_status,
            }
        )

    status_note = (
        f"{len(inbox_entries)} penawaran dikirim ke proposals & mock_inbox."
        if dispatch_mode == "dispatched_to_inbox"
        else f"{len(inbox_entries)} brand disetujui (menunggu tabel 04_documents_and_inbox.sql untuk kirim ke inbox)."
    )
    logger.log(
        phase="DONE",
        tool_name="dispatch_sponsorship_offer",
        status="SUCCESS" if dispatch_mode == "dispatched_to_inbox" else "WARNING",
        message=status_note,
        metadata={
            "dispatch_mode": dispatch_mode,
            "approved_brand_ids": valid_approved,
        },
    )

    final_run = _update_agent_run(run_id, {"status": "COMPLETED"})
    return {
        "run_id": run_id,
        "status": final_run.get("status"),
        "dispatch_mode": dispatch_mode,
        "dispatched_count": len(inbox_entries),
        "inbox_entries": inbox_entries,
    }


# ---------------------------------------------------------------------
# Endpoint FastAPI Anggota 3
# ---------------------------------------------------------------------
@router.post("/run", status_code=201)
def start_agent_run(
    payload: AgentRunPayload, background_tasks: BackgroundTasks
) -> dict[str, Any]:
    """POST /api/agent/run — Mulai orkestrasi agen AI (berhenti di Approval Gate)."""
    valid_event_id = _validate_uuid(payload.event_id, "event_id")

    try:
        event = _fetch_event(valid_event_id)
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    if not event:
        raise HTTPException(
            status_code=404, detail=f"Acara {valid_event_id} tidak ditemukan."
        )

    # Parse prompt_note dari command bar (jika panitia mengetik instruksi awal)
    effective_payload = payload
    clean_prompt = (payload.prompt_note or "").strip()
    if clean_prompt:
        parsed = _parse_revision_note(
            note=clean_prompt,
            old_run={
                "search_radius_meters": payload.initial_radius_meters,
                "candidate_brands": [],
            },
            event_categories=event.get("target_categories") or [],
            use_gemini=payload.use_gemini,
        )
        merged_prev = _dedup_prev_sponsors(
            parsed["previous_sponsors"],
            [s.model_dump() for s in payload.previous_sponsors],
        )
        effective_payload = payload.model_copy(
            update={
                "initial_radius_meters": (
                    parsed["initial_radius_meters"]
                    if parsed["initial_radius_meters"] is not None
                    else payload.initial_radius_meters
                ),
                "is_exclusive": (
                    parsed["is_exclusive"]
                    if parsed["is_exclusive"] is not None
                    else payload.is_exclusive
                ),
                "include_coupon_default": (
                    parsed["include_coupon_default"]
                    if parsed["include_coupon_default"] is not None
                    else payload.include_coupon_default
                ),
                "strict_category": (
                    parsed["strict_category"]
                    if parsed["strict_category"] is not None
                    else payload.strict_category
                ),
                "max_bundles": parsed["max_bundles"] or payload.max_bundles,
                "revision_note": clean_prompt,
                "revision_parse_source": parsed["parse_source"],
                "min_budget_max": (
                    parsed["min_budget_max"]
                    if parsed["min_budget_max"] is not None
                    else payload.min_budget_max
                ),
                "max_budget_max": (
                    parsed["max_budget_max"]
                    if parsed["max_budget_max"] is not None
                    else payload.max_budget_max
                ),
                "preferred_categories": list(
                    dict.fromkeys(
                        [*payload.preferred_categories, *parsed["preferred_categories"]]
                    )
                ),
                "preferred_keywords": list(
                    dict.fromkeys(
                        [*payload.preferred_keywords, *parsed["preferred_keywords"]]
                    )
                ),
                "only_preferred_categories": (
                    payload.only_preferred_categories
                    or parsed["only_preferred_categories"]
                ),
                "excluded_brands": list(
                    dict.fromkeys(
                        [*payload.excluded_brands, *parsed["excluded_brands"]]
                    )
                ),
                "excluded_categories": list(
                    dict.fromkeys(
                        [*payload.excluded_categories, *parsed["excluded_categories"]]
                    )
                ),
                "previous_sponsors": [PreviousSponsorInput(**s) for s in merged_prev],
            }
        )

    try:
        created_rows = _supabase_request(
            "POST",
            "agent_runs",
            payload={
                "event_id": valid_event_id,
                "status": "RUNNING",
                "replan_count": 0,
                "search_radius_meters": effective_payload.initial_radius_meters,
                "target_fund": int(event["target_fund"]),
                "is_exclusive": effective_payload.is_exclusive,
            },
            prefer="return=representation",
        )
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    run_record = created_rows[0]
    run_id = str(run_record["id"])

    if effective_payload.background:
        background_tasks.add_task(run_agent_pipeline, run_id, event, effective_payload)
        return {
            "run_id": run_id,
            "event_id": valid_event_id,
            "status": "RUNNING",
            "mode": "background",
        }

    try:
        result = run_agent_pipeline(run_id, event, effective_payload)
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    return {
        "run_id": run_id,
        "event_id": valid_event_id,
        "status": result["run"]["status"],
        "mode": "sync",
        **result,
    }

def _map_row_headers(headers: list[str]) -> tuple[dict[str, str], list[str]]:
    mapped: dict[str, str] = {}
    ignored: list[str] = []
    for raw_h in headers:
        norm = re.sub(r"[^a-z0-9]+", " ", str(raw_h or "").strip().lower()).strip()
        target_field = None
        for field, aliases in SPONSOR_COLUMN_ALIASES.items():
            if norm in aliases:
                target_field = field
                break
        if target_field and target_field not in mapped:
            mapped[target_field] = raw_h
        elif raw_h:
            ignored.append(raw_h)
    return mapped, ignored


@router.get("/sponsor-template")
def download_sponsor_template() -> StreamingResponse:
    """GET /api/agent/sponsor-template — Unduh template Excel (.xlsx) sponsor tahun lalu."""
    try:
        from openpyxl import Workbook
    except ImportError as exc:
        raise HTTPException(status_code=503, detail="Package openpyxl belum terpasang. Jalankan pip install openpyxl.") from exc

    wb = Workbook()
    ws = wb.active
    ws.title = "Sponsor Tahun Lalu"
    ws.append(["nama_brand", "kategori", "alamat", "nilai_sponsor", "tier", "email_pic", "catatan"])
    ws.append(["Kopi Nako", "F&B", "Jl. Pandanaran No. 45, Semarang", 5000000, "Gold Partner", "partnership@kopinako.id", "Minta booth 3x3"])
    ws.append(["GoPay", "Fintech", "", 8000000, "Title Partner", "brand@gopay.example", "Aktivasi QRIS (tanpa lokasi fisik)"])

    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="template_sponsor_lama_sponsy.xlsx"'},
    )


@router.post("/parse-sponsors")
async def parse_previous_sponsors_file(file: UploadFile = File(...)) -> dict[str, Any]:
    """POST /api/agent/parse-sponsors — Parse & bersihkan file .xlsx / .csv menjadi JSON preview."""
    file_name = (file.filename or "sponsor.xlsx").strip()
    ext = Path(file_name).suffix.lower()
    if ext not in (".xlsx", ".csv"):
        raise HTTPException(status_code=400, detail="Format file harus .xlsx atau .csv.")

    raw_bytes = await file.read()
    if len(raw_bytes) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Ukuran file maksimal 5 MB.")

    rows_dicts: list[dict[str, Any]] = []
    headers: list[str] = []

    if ext == ".csv":
        decoded = raw_bytes.decode("utf-8-sig", errors="replace")
        sample = decoded[:2048]
        delimiter = ";" if sample.count(";") > sample.count(",") else ","
        reader = csv.DictReader(StringIO(decoded), delimiter=delimiter)
        headers = list(reader.fieldnames or [])
        rows_dicts = [dict(r) for r in reader]
    else:
        try:
            from openpyxl import load_workbook
        except ImportError as exc:
            raise HTTPException(
                status_code=503,
                detail="Package openpyxl belum terpasang. Jalankan pip install openpyxl.",
            ) from exc

        wb = None
        try:
            wb = load_workbook(BytesIO(raw_bytes), data_only=True, read_only=True)
            ws = wb.active
            row_iter = ws.iter_rows(values_only=True)
            header_row = next(row_iter, None)
            if not header_row:
                raise HTTPException(status_code=400, detail="File Excel kosong.")
            headers = [str(c).strip() if c is not None else "" for c in header_row]
            for r in row_iter:
                if not any(cell is not None and str(cell).strip() != "" for cell in r):
                    continue
                rows_dicts.append(
                    {
                        headers[i]: (r[i] if i < len(r) else None)
                        for i in range(len(headers))
                        if headers[i]
                    }
                )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=400, detail=f"Gagal membaca file Excel: {exc}"
            ) from exc
        finally:
            if wb is not None:
                wb.close()

    col_map, ignored_cols = _map_row_headers(headers)
    if "name" not in col_map:
        raise HTTPException(
            status_code=400,
            detail="Kolom nama brand tidak ditemukan. Gunakan header seperti 'nama_brand', 'brand', atau 'mitra'.",
        )

    sponsors: list[dict[str, Any]] = []
    warnings: list[str] = []
    missing_addr = 0
    for idx, row in enumerate(rows_dicts[:200], start=2):
        raw_name = row.get(col_map["name"])
        name = str(raw_name).strip() if raw_name is not None else ""
        if not name:
            warnings.append(f"Baris {idx}: nama brand kosong, dilewati.")
            continue
        raw_addr = row.get(col_map["address_hint"]) if "address_hint" in col_map else None
        addr = str(raw_addr).strip() if raw_addr is not None else ""
        if not addr:
            missing_addr += 1
        raw_cat = row.get(col_map["category"]) if "category" in col_map else None
        raw_amt = row.get(col_map["historical_amount"]) if "historical_amount" in col_map else None
        raw_tier = row.get(col_map["historical_tier"]) if "historical_tier" in col_map else None
        raw_email = row.get(col_map["email_pic"]) if "email_pic" in col_map else None
        raw_notes = row.get(col_map["notes"]) if "notes" in col_map else None
        email_txt = str(raw_email).strip() if raw_email is not None else ""

        sponsors.append(
            {
                "name": name[:120],
                "category": (
                    str(raw_cat).strip()[:60]
                    if raw_cat is not None and str(raw_cat).strip()
                    else None
                ),
                "address_hint": addr[:300] or None,
                "historical_amount": _parse_currency_value(raw_amt),
                "historical_tier": (
                    str(raw_tier).strip()[:80]
                    if raw_tier is not None and str(raw_tier).strip()
                    else None
                ),
                "email_pic": email_txt[:150] if "@" in email_txt else None,
                "notes": (
                    str(raw_notes).strip()[:500]
                    if raw_notes is not None and str(raw_notes).strip()
                    else None
                ),
                "selected": True,
            }
        )

    return {
        "file_name": file_name,
        "total_rows_read": len(rows_dicts[:200]),
        "valid_count": len(sponsors),
        "missing_address_count": missing_addr,
        "detected_columns": col_map,
        "ignored_columns": ignored_cols,
        "warnings": warnings[:20],
        "sponsors": sponsors,
    }



@router.get("/{run_id}")
def get_agent_run_status(run_id: str) -> dict[str, Any]:
    """GET /api/agent/{run_id} — Status run, agent_logs (polling UI), & activation_bundles."""
    valid_run_id = _validate_uuid(run_id, "run_id")
    run = _fetch_agent_run_or_404(valid_run_id)

    try:
        logs = _fetch_agent_logs(valid_run_id)
        bundles = _fetch_bundles(valid_run_id)
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    valuation_result = run.get("valuation_result") or {}
    candidate_map = {
        str(c.get("id")): c for c in (run.get("candidate_brands") or []) if c.get("id")
    }
    enriched_bundles = []
    for b in bundles:
        c = candidate_map.get(str(b.get("brand_id"))) or {}
        enriched_bundles.append(
            {
                **b,
                "bundle_id": b.get("id"),
                "brand_name": c.get("name"),
                "brand_code": c.get("brand_code"),
                "fit_score": c.get("fit_score"),
                "budget_fit": c.get("budget_fit"),
                "has_conflict": c.get("has_conflict", False),
                "conflict_with_codes": c.get("conflict_with_codes") or [],
                "roi_summary": _reconstruct_roi_summary(b, valuation_result),
            }
        )

    return {
        "run_id": valid_run_id,
        "status": run.get("status"),
        "run": run,
        "logs": logs,
        "bundles": enriched_bundles,
    }


@router.post("/{run_id}/approve")
def approve_and_dispatch(
    run_id: str, payload: AgentApprovePayload
) -> dict[str, Any]:
    """POST /api/agent/{run_id}/approve — Gerbang HITL & pemicu Tool 6."""
    valid_run_id = _validate_uuid(run_id, "run_id")
    run = _fetch_agent_run_or_404(valid_run_id)

    if run.get("status") != "AWAITING_HUMAN_AUTHORIZATION":
        raise HTTPException(
            status_code=409,
            detail=(
                f"Approval hanya bisa dilakukan saat status 'AWAITING_HUMAN_AUTHORIZATION'. "
                f"Status saat ini: '{run.get('status')}'."
            ),
        )

    clean_brand_ids = [
        _validate_uuid(bid, "approved_brand_id")
        for bid in payload.approved_brand_ids
    ]
    clean_winner_id = (
        _validate_uuid(payload.resolved_conflict_winner_id, "resolved_conflict_winner_id")
        if payload.resolved_conflict_winner_id
        else None
    )
    clean_overrides = {
        _validate_uuid(k, "coupon_override_brand_id"): bool(v)
        for k, v in payload.coupon_overrides.items()
    }

    notes = payload.approval_notes
    if clean_winner_id:
        winner_note = f"Pemenang konflik pilihan EO: {clean_winner_id}"
        notes = f"{notes} | {winner_note}" if notes else winner_note

    try:
        return dispatch_sponsorship_offer(
            run_id=valid_run_id,
            run=run,
            approved_brand_ids=clean_brand_ids,
            approval_notes=notes,
            resolved_conflict_winner_id=clean_winner_id,
            coupon_overrides=clean_overrides,
            default_include_coupon=payload.include_coupon,
            default_is_exclusive=payload.include_exclusivity,
        )
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

@router.post("/{run_id}/revise", status_code=201)
def revise_agent_run(
    run_id: str,
    payload: AgentRevisePayload,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """POST /api/agent/{run_id}/revise — Parse catatan / Excel & jalankan ulang dengan run_id baru."""
    valid_run_id = _validate_uuid(run_id, "run_id")
    old_run = _fetch_agent_run_or_404(valid_run_id)

    if old_run.get("status") not in ("AWAITING_HUMAN_AUTHORIZATION", "FAILED"):
        raise HTTPException(
            status_code=409,
            detail=(
                f"Revisi hanya bisa dilakukan saat status 'AWAITING_HUMAN_AUTHORIZATION' atau 'FAILED'. "
                f"Status saat ini: '{old_run.get('status')}'."
            ),
        )

    # Validasi: wajib isi teks >= 3 huruf ATAU minimal 1 baris Excel terpilih
    raw_note = payload.revision_note.strip()
    selected_uploaded = [s for s in payload.previous_sponsors if s.selected]
    if len(raw_note) < 3 and not selected_uploaded:
        raise HTTPException(
            status_code=400,
            detail="Isi instruksi revisi minimal 3 karakter atau lampirkan data sponsor tahun sebelumnya.",
        )

    event_id = str(old_run["event_id"])
    try:
        event = _fetch_event(event_id)
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    if not event:
        raise HTTPException(status_code=404, detail=f"Acara {event_id} tidak ditemukan.")

    event_categories = event.get("target_categories") or []
    if len(raw_note) >= 3:
        clean_note = raw_note
        parsed = _parse_revision_note(
            note=clean_note,
            old_run=old_run,
            event_categories=event_categories,
            use_gemini=payload.use_gemini,
        )
    else:
        clean_note = (
            f"Tambahkan {len(selected_uploaded)} sponsor tahun sebelumnya dari lampiran"
        )
        parsed = {
            "preferred_categories": [],
            "preferred_keywords": [],
            "only_preferred_categories": False,
            "min_budget_max": None,
            "max_budget_max": None,
            "initial_radius_meters": None,
            "strict_category": None,
            "include_coupon_default": None,
            "is_exclusive": None,
            "max_bundles": None,
            "excluded_brands": [],
            "excluded_categories": [],
            "previous_sponsors": [],
            "parse_source": "excel_attachment",
        }

    # Carry-over sponsor lama dari run sebelumnya (skip yang diminta dihapus)
    excl_low = [e.strip().lower() for e in parsed["excluded_brands"] if e.strip()]
    carried_prev: list[dict[str, Any]] = []
    for c in old_run.get("candidate_brands") or []:
        if not c.get("is_previous_sponsor"):
            continue
        c_name = str(c.get("name") or "").strip()[:120]
        if not c_name:
            continue
        c_code_low = str(c.get("brand_code") or "").strip().lower()
        if any(tok in c_name.lower() or tok == c_code_low for tok in excl_low):
            continue

        email_val = str(c.get("sandbox_email") or "").strip()
        clean_email = (
            email_val
            if ("@" in email_val and not email_val.endswith("@sponsy-sandbox.local"))
            else None
        )
        raw_amt = c.get("historical_amount")
        hist_amt = (
            int(raw_amt)
            if isinstance(raw_amt, (int, float))
            and not isinstance(raw_amt, bool)
            and raw_amt >= 0
            else None
        )
        carried_prev.append(
            {
                "name": c_name,
                "category": str(c.get("category") or "").strip()[:60] or None,
                "address_hint": str(c.get("address_hint") or "").strip()[:300] or None,
                "historical_amount": hist_amt,
                "historical_tier": str(c.get("historical_tier") or "").strip()[:80]
                or None,
                "email_pic": clean_email,
                "notes": str(c.get("historical_notes") or "").strip()[:500] or None,
                "selected": True,
            }
        )

    merged_prev_raw = _dedup_prev_sponsors(
        carried_prev,
        parsed["previous_sponsors"],
        [s.model_dump() for s in payload.previous_sponsors],
    )
    merged_prev = [
        PreviousSponsorInput(**s)
        for s in merged_prev_raw
        if s.get("selected", True)
        and not any(tok in str(s.get("name") or "").lower() for tok in excl_low)
    ]

    effective_coupon = (
        parsed["include_coupon_default"]
        if parsed["include_coupon_default"] is not None
        else (
            payload.include_coupon_default
            if payload.include_coupon_default is not None
            else True
        )
    )
    effective_exclusive = (
        parsed["is_exclusive"]
        if parsed["is_exclusive"] is not None
        else (
            payload.is_exclusive
            if payload.is_exclusive is not None
            else bool(old_run.get("is_exclusive", False))
        )
    )
    effective_radius = (
        parsed["initial_radius_meters"]
        if parsed["initial_radius_meters"] is not None
        else int(old_run.get("search_radius_meters") or 5000)
    )
    effective_strict = (
        parsed["strict_category"]
        if parsed["strict_category"] is not None
        else (payload.strict_category if payload.strict_category is not None else True)
    )
    effective_max_bundles = parsed["max_bundles"] or 6

    new_payload = AgentRunPayload(
        event_id=event_id,
        initial_radius_meters=effective_radius,
        is_exclusive=effective_exclusive,
        include_coupon_default=effective_coupon,
        strict_category=effective_strict,
        prefer_cache=True,
        min_candidates=5,
        max_bundles=effective_max_bundles,
        use_gemini=payload.use_gemini,
        background=payload.background,
        revision_note=clean_note,
        parent_run_id=valid_run_id,
        revision_parse_source=parsed["parse_source"],
        min_budget_max=parsed["min_budget_max"],
        max_budget_max=parsed["max_budget_max"],
        preferred_categories=parsed["preferred_categories"],
        preferred_keywords=parsed["preferred_keywords"],
        only_preferred_categories=parsed["only_preferred_categories"],
        excluded_brands=parsed["excluded_brands"],
        excluded_categories=parsed["excluded_categories"],
        previous_sponsors=merged_prev,
    )

    try:
        created_rows = _supabase_request(
            "POST",
            "agent_runs",
            payload={
                "event_id": event_id,
                "status": "RUNNING",
                "replan_count": 0,
                "search_radius_meters": effective_radius,
                "target_fund": int(event["target_fund"]),
                "is_exclusive": effective_exclusive,
            },
            prefer="return=representation",
        )
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    new_run_id = str(created_rows[0]["id"])

    old_logs = _fetch_agent_logs(valid_run_id)
    next_step = (max((int(l.get("step_order") or 0) for l in old_logs), default=0)) + 1
    _RunLogger(valid_run_id, start_step=next_step).log(
        phase="REPLAN",
        status="WARNING",
        message=f'Panitia meminta revisi -> dilanjutkan ke run baru {new_run_id}. Catatan: "{clean_note}"',
        metadata={"revision_note": clean_note, "next_run_id": new_run_id},
    )
    old_notes = str(old_run.get("approval_notes") or "").strip()
    stamp = f"[REVISI -> {new_run_id}] {clean_note}"
    try:
        _update_agent_run(
            valid_run_id,
            {
                "approval_notes": (f"{old_notes} | {stamp}" if old_notes else stamp)[
                    :2000
                ]
            },
        )
    except SupabaseError:
        pass

    applied_revision = {
        "parse_source": parsed["parse_source"],
        "preferred_categories": parsed["preferred_categories"],
        "only_preferred_categories": parsed["only_preferred_categories"],
        "min_budget_max": parsed["min_budget_max"],
        "max_budget_max": parsed["max_budget_max"],
        "excluded_brands": parsed["excluded_brands"],
        "excluded_categories": parsed["excluded_categories"],
        "previous_sponsors_count": len(merged_prev),
        "initial_radius_meters": effective_radius,
        "strict_category": effective_strict,
        "include_coupon_default": effective_coupon,
        "is_exclusive": effective_exclusive,
        "max_bundles": effective_max_bundles,
    }

    if payload.background:
        background_tasks.add_task(run_agent_pipeline, new_run_id, event, new_payload)
        return {
            "run_id": new_run_id,
            "previous_run_id": valid_run_id,
            "event_id": event_id,
            "status": "RUNNING",
            "mode": "background",
            "revision_note": clean_note,
            "applied_revision": applied_revision,
        }

    try:
        result = run_agent_pipeline(new_run_id, event, new_payload)
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    return {
        "run_id": new_run_id,
        "previous_run_id": valid_run_id,
        "event_id": event_id,
        "status": result["run"]["status"],
        "mode": "sync",
        "revision_note": clean_note,
        "applied_revision": applied_revision,
        **result,
    }