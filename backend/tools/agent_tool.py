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
from tools.brand_tool import search_brand_directory  # noqa: E402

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


class AgentApprovePayload(BaseModel):
    approved_brand_ids: list[str] = Field(
        ..., min_length=1, description="Daftar UUID merek yang disetujui EO."
    )
    approval_notes: str | None = Field(default=None, max_length=1000)
    resolved_conflict_winner_id: str | None = Field(
        default=None,
        description="Opsional: UUID pemenang konflik sub_category dari HITL Gate.",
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
    distance_km = brand.get("distance_km", 0)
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

    pitch = (
        f"Cocok dengan {dominant} (fit score {brand.get('fit_score', 0)}/100) "
        f"dan berjarak {distance_km} km dari venue. {roi_summary['note']}"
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

    prompt = (
        "Kamu adalah perancang strategi sponsorship B2B untuk aplikasi Sponsy. "
        "Jawab HANYA dalam format JSON valid tanpa markdown fence.\n\n"
        f"Acara: {event.get('title')} ({event.get('event_type')}) di {event.get('city')}.\n"
        f"Audiens: {audience_summary.get('dominant_persona', '-')} | "
        f"Minat utama: {top_interests or '-'}.\n"
        f"Brand: {brand.get('name')} | Kategori: {brand.get('category')} / {brand.get('sub_category')} | "
        f"Jarak: {brand.get('distance_km')} km | Fit score: {brand.get('fit_score')}/100.\n"
        f"Tier: {tier_name} | Fasilitas: {assets_text}.\n"
        f"ROI terhitung sistem (jangan ubah angka): {roi_summary['note']}\n"
        f"Aturan Kupon: {coupon_instruction}\n\n"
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

        while True:
            logger.log(
                phase="TOOL_CALL",
                tool_name="search_brand_directory",
                status="RUNNING",
                message=(
                    f"Mencari kandidat merek di radius {radius} m "
                    f"(strict_category={strict_cat}, iterasi replan={replan_count})."
                ),
                metadata={"radius_meters": radius, "strict_category": strict_cat},
            )
            brand_result = search_brand_directory(
                city=city,
                categories=categories,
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

            all_candidates = brand_result.get("candidate_brands") or []
            conflict_groups = brand_result.get("conflict_groups") or []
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

            logger.log(
                phase="OBSERVATION",
                tool_name="search_brand_directory",
                status="SUCCESS",
                message=(
                    f"Ditemukan {len(all_candidates)} kandidat ({len(conflict_groups)} grup konflik, "
                    f"{len(selected_candidates)} slot utama + {len(conflict_alternates)} opsi pesaing HITL). "
                    f"Potensi dana realistis: {_format_rupiah(projected_funding)} dari target {_format_rupiah(target_fund)}."
                ),
                metadata={
                    "brands_source": brand_result.get("brands_source"),
                    "geo_source": brand_result.get("geo_source"),
                    "total_matched": len(all_candidates),
                    "conflict_count": len(conflict_groups),
                    "projected_funding": projected_funding,
                    "radius_meters": radius,
                },
            )

            needs_more_brands = bool(brand_result.get("needs_replan")) or (
                len(selected_candidates) < min(payload.min_candidates, payload.max_bundles)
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
                if needs_more_brands:
                    reason_parts.append(
                        f"kandidat unik hanya {len(selected_candidates)}"
                    )
                if short_on_fund:
                    reason_parts.append(
                        f"potensi dana {_format_rupiah(projected_funding)} < target {_format_rupiah(target_fund)}"
                    )
                next_strict = (
                    False
                    if (replan_count == MAX_REPLAN_ITERATIONS and short_on_fund)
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

    _update_agent_run(
        run_id,
        {
            "status": "APPROVED_DISPATCHING",
            "approved_brand_ids": valid_approved,
            "approval_notes": approval_notes,
            "approved_at": _now_iso(),
        },
    )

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

    try:
        created_rows = _supabase_request(
            "POST",
            "agent_runs",
            payload={
                "event_id": valid_event_id,
                "status": "RUNNING",
                "replan_count": 0,
                "search_radius_meters": payload.initial_radius_meters,
                "target_fund": int(event["target_fund"]),
                "is_exclusive": payload.is_exclusive,
            },
            prefer="return=representation",
        )
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    run_record = created_rows[0]
    run_id = str(run_record["id"])

    if payload.background:
        background_tasks.add_task(run_agent_pipeline, run_id, event, payload)
        return {
            "run_id": run_id,
            "event_id": valid_event_id,
            "status": "RUNNING",
            "mode": "background",
        }

    try:
        result = run_agent_pipeline(run_id, event, payload)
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