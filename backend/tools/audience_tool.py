"""Modul Anggota 1 (Audiens & Valuasi) untuk Sponsy.

Berisi:
- Tool 1: query_audience_db(event_id)
- Tool 2: calculate_sponsorship_tiers(event_id, target_fund, categories, audience_summary)
- FastAPI Router:
  * POST /api/events
  * POST /api/events/{event_id}/audiences/upload
  * GET  /api/events/{event_id}/audience-summary
"""

from __future__ import annotations

import csv
import io
import json
import os
import uuid
from collections import Counter
from datetime import date
from pathlib import Path
from typing import Any
from urllib import error, parse, request

from dotenv import load_dotenv
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field, field_validator

BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")

router = APIRouter(prefix="/api/events", tags=["Audiens & Valuasi"])

# Fallback deterministik apabila tabel pricing_rules di Supabase belum diisi
DEFAULT_PRICING_RULES: dict[str, dict[str, float]] = {
    "f&b": {
        "base_cpm": 50_000,
        "base_cpa": 10_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    "gaya hidup": {
        "base_cpm": 55_000,
        "base_cpa": 12_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    "fesyen": {
        "base_cpm": 50_000,
        "base_cpa": 11_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    "skincare": {
        "base_cpm": 60_000,
        "base_cpa": 15_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    "fintech": {
        "base_cpm": 70_000,
        "base_cpa": 20_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    "telekomunikasi": {
        "base_cpm": 65_000,
        "base_cpa": 15_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    "default": {
        "base_cpm": 50_000,
        "base_cpa": 10_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
}

TIER_BLUEPRINTS: list[dict[str, Any]] = [
    {
        "tier_name": "Title Partner",
        "impr_multiplier": 30.0,       # 45.000 impresi pada 1.500 penonton
        "claim_rate": 0.12,            # 180 klaim kupon pada 1.500 penonton
        "asset_value": 5_850_000,      # Booth Utama + Branding Panggung + Ad-Libs + E-Ticket Banner
        "max_slots": 2,
        "included_assets": [
            "1x Booth Utama (3x3m)",
            "1x Branding Panggung Utama",
            "1x Slot Ad-Libs MC",
            "1x Banner E-Ticket Digital",
        ],
    },
    {
        "tier_name": "Activation Partner",
        "impr_multiplier": 40.0 / 3.0, # 20.000 impresi pada 1.500 penonton
        "claim_rate": 1.0 / 15.0,      # 100 klaim kupon pada 1.500 penonton
        "asset_value": 3_150_000,      # Booth Standar + Ad-Libs + E-Ticket Banner
        "max_slots": 4,
        "included_assets": [
            "1x Booth Standar (2x2m)",
            "1x Slot Ad-Libs MC",
            "1x Banner E-Ticket Digital",
        ],
    },
    {
        "tier_name": "Community Supporter",
        "impr_multiplier": 20.0 / 3.0, # 10.000 impresi pada 1.500 penonton
        "claim_rate": 1.0 / 30.0,      # 50 klaim kupon pada 1.500 penonton
        "asset_value": 1_350_000,      # Ad-Libs + E-Ticket Banner
        "max_slots": 4,
        "included_assets": [
            "1x Slot Ad-Libs MC",
            "1x Banner E-Ticket Digital",
        ],
    },
]

# Urutan penambahan slot agar total valuasi mendekati target_fund (mulai dari 1-1-1)
SLOT_EXPANSION_ORDER = [1, 2, 0, 1, 2, 1, 2]

REQUIRED_CSV_COLUMNS = {"attendee_code", "age", "city", "spending_tier"}
ALLOWED_SPENDING_TIERS = {"low", "mid", "high"}
AGE_BUCKET_LABELS = ("17-20", "21-25", "26-35")
SPENDING_LABEL_ID = {
    "low": "rendah",
    "mid": "menengah",
    "high": "tinggi",
}


# ---------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------
class EventCreatePayload(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    event_type: str = Field(default="Festival Musik / Kreatif", max_length=120)
    city: str = Field(..., min_length=2, max_length=100)
    venue_name: str | None = Field(default=None, max_length=200)
    venue_lat: float | None = Field(default=None, ge=-90, le=90)
    venue_lng: float | None = Field(default=None, ge=-180, le=180)
    capacity: int = Field(..., gt=0)
    target_fund: int = Field(..., gt=0)
    target_categories: list[str] = Field(default_factory=list)
    event_date: date | None = None
    is_demo: bool = False

    @field_validator("target_categories")
    @classmethod
    def clean_categories(cls, value: list[str]) -> list[str]:
        return [item.strip() for item in value if item and item.strip()]


# ---------------------------------------------------------------------
# Helper Supabase REST (tanpa dependensi library tambahan)
# ---------------------------------------------------------------------
class SupabaseError(RuntimeError):
    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def _get_supabase_config() -> tuple[str, str]:
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    api_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supabase_url or not api_key:
        raise SupabaseError(
            500,
            "SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum diatur di backend/.env",
        )
    return supabase_url, api_key


def _supabase_request(
    method: str,
    table_path: str,
    payload: Any = None,
    params: dict[str, str] | None = None,
    prefer: str | None = None,
) -> Any:
    supabase_url, api_key = _get_supabase_config()
    url = f"{supabase_url.rstrip('/')}/rest/v1/{table_path.lstrip('/')}"
    if params:
        url = f"{url}?{parse.urlencode(params)}"

    headers: dict[str, str] = {
        "apikey": api_key,
        "Content-Type": "application/json",
    }
    # Kunci legacy JWT butuh Bearer; kunci baru sb_secret_ cukup header apikey
    if not api_key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {api_key}"
    if prefer:
        headers["Prefer"] = prefer

    data = None
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    req = request.Request(url, data=data, headers=headers, method=method)
    try:
        with request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw.strip() else None
    except error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise SupabaseError(
            exc.code,
            f"Supabase error {exc.code} pada {method} {table_path}: {detail}",
        ) from exc
    except error.URLError as exc:
        raise SupabaseError(
            502,
            f"Gagal menghubungi Supabase: {exc.reason}",
        ) from exc


def _validate_uuid(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Format event_id tidak valid (harus UUID): {value}",
        ) from exc


def _fetch_event(event_id: str) -> dict[str, Any] | None:
    rows = _supabase_request(
        "GET",
        "events",
        params={"id": f"eq.{event_id}", "select": "*", "limit": "1"},
    )
    return rows[0] if rows else None


def _fetch_all_audiences(event_id: str) -> list[dict[str, Any]]:
    """Ambil seluruh baris audiens dengan paginasi agar tidak terpotong batas 1.000 Supabase."""
    all_rows: list[dict[str, Any]] = []
    limit = 1000
    offset = 0
    while True:
        chunk = (
            _supabase_request(
                "GET",
                "audiences",
                params={
                    "event_id": f"eq.{event_id}",
                    "select": "age,city,occupation,spending_tier,ticket_tier,interests",
                    "order": "attendee_code.asc",
                    "limit": str(limit),
                    "offset": str(offset),
                },
            )
            or []
        )
        all_rows.extend(chunk)
        if len(chunk) < limit:
            break
        offset += limit
    return all_rows


def _load_pricing_rules_map() -> tuple[dict[str, dict[str, float]], str]:
    try:
        rows = _supabase_request("GET", "pricing_rules", params={"select": "*"}) or []
    except SupabaseError:
        return dict(DEFAULT_PRICING_RULES), "default_fallback"

    if not rows:
        return dict(DEFAULT_PRICING_RULES), "default_fallback"

    rules_map: dict[str, dict[str, float]] = {}
    for row in rows:
        key = str(row.get("category", "")).strip().lower()
        if not key:
            continue
        rules_map[key] = {
            "base_cpm": float(row["base_cpm"]),
            "base_cpa": float(row["base_cpa"]),
            "min_floor_ratio": float(row["min_floor_ratio"]),
            "max_cap_ratio": float(row["max_cap_ratio"]),
            "exclusivity_multiplier": float(row["exclusivity_multiplier"]),
        }
    return rules_map, "supabase_pricing_rules"


def _age_bucket(age: int) -> str:
    if age < 17:
        return "<17"
    if age <= 20:
        return "17-20"
    if age <= 25:
        return "21-25"
    if age <= 35:
        return "26-35"
    return "36+"


def _parse_interests(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(i).strip().lower() for i in raw if str(i).strip()]
    if raw is None:
        return []
    text = str(raw).strip()
    if not text:
        return []
    if text.startswith("[") and text.endswith("]"):
        try:
            parsed = json.loads(text)
            if isinstance(parsed, list):
                return [str(i).strip().lower() for i in parsed if str(i).strip()]
        except json.JSONDecodeError:
            pass
    sep = ";" if ";" in text else ","
    return [part.strip().lower() for part in text.split(sep) if part.strip()]


# ---------------------------------------------------------------------
# Tool 1: query_audience_db (sesuai docs/contracts.md)
# ---------------------------------------------------------------------
def query_audience_db(event_id: str) -> dict[str, Any]:
    """Menghitung ringkasan profil audiens dari tabel `audiences` (tanpa PII)."""
    rows = _fetch_all_audiences(event_id)
    total = len(rows)

    if total == 0:
        return {
            "event_id": event_id,
            "total_attendees": 0,
            "age_distribution": {k: 0.0 for k in AGE_BUCKET_LABELS},
            "top_cities": [],
            "spending_tier_ratio": {"low": 0.0, "mid": 0.0, "high": 0.0},
            "top_interests": [],
            "dominant_persona": "Belum ada data audiens untuk acara ini.",
        }

    age_counter: Counter[str] = Counter()
    city_counter: Counter[str] = Counter()
    spending_counter: Counter[str] = Counter()
    interest_counter: Counter[str] = Counter()
    occupation_counter: Counter[str] = Counter()

    for row in rows:
        age_counter[_age_bucket(int(row["age"]))] += 1
        city = str(row.get("city") or "Tidak diketahui").strip()
        city_counter[city] += 1
        spending = str(row.get("spending_tier") or "mid").strip().lower()
        spending_counter[spending] += 1

        occupation = str(row.get("occupation") or "").strip()
        if occupation:
            occupation_counter[occupation] += 1

        interests = _parse_interests(row.get("interests"))
        # Gunakan set agar 1 orang tidak terhitung dobel untuk minat yang sama
        interest_counter.update(set(interests))

    age_distribution: dict[str, float] = {
        k: round(age_counter.get(k, 0) / total, 2) for k in AGE_BUCKET_LABELS
    }
    for extra_key in ("<17", "36+"):
        if age_counter.get(extra_key, 0) > 0:
            age_distribution[extra_key] = round(age_counter[extra_key] / total, 2)

    top_cities = [
        {"city": city, "percentage": round(count / total * 100, 1)}
        for city, count in city_counter.most_common(5)
    ]

    spending_tier_ratio = {
        tier: round(spending_counter.get(tier, 0) / total, 2)
        for tier in ("low", "mid", "high")
    }

    top_interests = [
        {"interest": interest, "percentage": round(count / total * 100, 1)}
        for interest, count in interest_counter.most_common(6)
    ]

    dominant_age = age_counter.most_common(1)[0][0]
    dominant_city = city_counter.most_common(1)[0][0]
    dominant_spending = spending_counter.most_common(1)[0][0]
    top_occ = [occ for occ, _ in occupation_counter.most_common(2)]
    occ_phrase = " & ".join(top_occ) if top_occ else "Pengunjung acara"

    dominant_persona = (
        f"{occ_phrase} di {dominant_city} ({dominant_age} thn), "
        f"daya beli {SPENDING_LABEL_ID.get(dominant_spending, dominant_spending)}"
    )

    return {
        "event_id": event_id,
        "total_attendees": total,
        "age_distribution": age_distribution,
        "top_cities": top_cities,
        "spending_tier_ratio": spending_tier_ratio,
        "top_interests": top_interests,
        "dominant_persona": dominant_persona,
    }


# ---------------------------------------------------------------------
# Tool 2: calculate_sponsorship_tiers (deterministik, sesuai contracts.md)
# ---------------------------------------------------------------------
def calculate_sponsorship_tiers(
    event_id: str,
    target_fund: int,
    categories: list[str] | None = None,
    audience_summary: dict[str, Any] | None = None,
    is_exclusive: bool = False,
) -> dict[str, Any]:
    """Menghitung valuasi wajar paket sponsor dengan rumus deterministik CPM/CPA + Aset."""
    if target_fund <= 0:
        raise ValueError("target_fund harus lebih besar dari 0.")

    # Tentukan jumlah audiens (prioritas dari audience_summary, fallback ke capacity event)
    total_attendees = 0
    if audience_summary and audience_summary.get("total_attendees"):
        total_attendees = int(audience_summary["total_attendees"])
    if total_attendees <= 0:
        try:
            event = _fetch_event(event_id)
            if event and event.get("capacity"):
                total_attendees = int(event["capacity"])
        except SupabaseError:
            pass
    if total_attendees <= 0:
        total_attendees = 1500

    # Ambil rata-rata parameter pricing_rules untuk kategori terpilih
    rules_map, pricing_source = _load_pricing_rules_map()
    clean_cats = [c.strip() for c in (categories or []) if c and c.strip()]
    matched_rules = [
        rules_map[c.lower()] for c in clean_cats if c.lower() in rules_map
    ]
    if not matched_rules:
        fallback_rule = rules_map.get("default") or DEFAULT_PRICING_RULES["default"]
        matched_rules = [fallback_rule]

    avg_cpm = sum(r["base_cpm"] for r in matched_rules) / len(matched_rules)
    avg_cpa = sum(r["base_cpa"] for r in matched_rules) / len(matched_rules)
    floor_ratio = sum(r["min_floor_ratio"] for r in matched_rules) / len(matched_rules)
    cap_ratio = sum(r["max_cap_ratio"] for r in matched_rules) / len(matched_rules)
    excl_mult = sum(r["exclusivity_multiplier"] for r in matched_rules) / len(matched_rules)

    # Hitung valuasi tiap tier secara deterministik
    base_tiers: list[dict[str, Any]] = []
    for bp in TIER_BLUEPRINTS:
        est_impressions = max(1000, round(total_attendees * bp["impr_multiplier"]))
        est_claims = max(10, round(total_attendees * bp["claim_rate"]))
        awareness_value = round((est_impressions / 1000.0) * avg_cpm)
        conversion_value = round(est_claims * avg_cpa)
        asset_value = int(bp["asset_value"])

        fair_value = awareness_value + conversion_value + asset_value
        recommended_price = (
            round(fair_value * excl_mult) if is_exclusive else fair_value
        )
        floor_price = round(recommended_price * floor_ratio)
        cap_price = round(recommended_price * cap_ratio)

        base_tiers.append(
            {
                "tier_name": bp["tier_name"],
                "recommended_slots": 1,
                "recommended_price": recommended_price,
                "floor_price": floor_price,
                "cap_price": cap_price,
                "estimated_impressions": est_impressions,
                "estimated_claims": est_claims,
                "awareness_value": awareness_value,
                "conversion_value": conversion_value,
                "asset_value": asset_value,
                "exclusive_price": round(fair_value * excl_mult),
                "included_assets": bp["included_assets"],
            }
        )

    # Tambah slot bertahap sampai total estimasi dana >= 98% target_fund
    def _total_projected() -> int:
        return sum(t["recommended_slots"] * t["recommended_price"] for t in base_tiers)

    for idx in SLOT_EXPANSION_ORDER:
        if _total_projected() >= target_fund * 0.98:
            break
        if base_tiers[idx]["recommended_slots"] < TIER_BLUEPRINTS[idx]["max_slots"]:
            base_tiers[idx]["recommended_slots"] += 1

    estimated_total = _total_projected()
    coverage_pct = round(estimated_total / target_fund * 100, 1)

    return {
        "target_fund": target_fund,
        "total_attendees_used": total_attendees,
        "applied_pricing": {
            "categories": clean_cats or ["Default"],
            "avg_cpm": round(avg_cpm),
            "avg_cpa": round(avg_cpa),
            "min_floor_ratio": round(floor_ratio, 2),
            "max_cap_ratio": round(cap_ratio, 2),
            "exclusivity_multiplier": round(excl_mult, 2),
            "is_exclusive": is_exclusive,
            "source": pricing_source,
        },
        "estimated_total_funding": estimated_total,
        "target_coverage_pct": coverage_pct,
        "tiers": base_tiers,
    }


# ---------------------------------------------------------------------
# Endpoint FastAPI Anggota 1
# ---------------------------------------------------------------------
@router.post("", status_code=201)
def create_event(payload: EventCreatePayload) -> dict[str, Any]:
    """POST /api/events — Simpan misi acara baru ke tabel `events`."""
    record = payload.model_dump(mode="json", exclude_none=True)
    try:
        created = _supabase_request(
            "POST",
            "events",
            payload=record,
            prefer="return=representation",
        )
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    return created[0] if created else record


@router.post("/{event_id}/audiences/upload")
async def upload_audiences_csv(
    event_id: str,
    file: UploadFile = File(...),
) -> dict[str, Any]:
    """POST /api/events/{event_id}/audiences/upload — Unggah CSV audiens sintetis."""
    valid_event_id = _validate_uuid(event_id)

    try:
        event = _fetch_event(valid_event_id)
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    if not event:
        raise HTTPException(
            status_code=404, detail=f"Acara {valid_event_id} tidak ditemukan."
        )

    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(
            status_code=400, detail="File harus berformat .csv."
        )

    raw_bytes = await file.read()
    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(
            status_code=400, detail="Encoding CSV harus UTF-8."
        ) from exc

    if not text.strip():
        raise HTTPException(status_code=400, detail="File CSV kosong.")

    # Deteksi pemisah kolom otomatis (',' atau ';' untuk kompatibilitas Excel)
    first_line = text.splitlines()[0]
    delimiter = ";" if first_line.count(";") > first_line.count(",") else ","

    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    headers = {h.strip().lower() for h in (reader.fieldnames or []) if h}
    missing = REQUIRED_CSV_COLUMNS - headers
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Kolom wajib CSV belum lengkap: {sorted(missing)}. "
                   f"Kolom wajib: {sorted(REQUIRED_CSV_COLUMNS)}",
        )

    valid_rows: list[dict[str, Any]] = []
    skipped_errors: list[str] = []
    skipped_count = 0

    for line_no, raw_row in enumerate(reader, start=2):
        row = {
            (k.strip().lower() if k else ""): (v.strip() if isinstance(v, str) else v)
            for k, v in raw_row.items()
        }
        code = str(row.get("attendee_code") or "").strip()
        city = str(row.get("city") or "").strip()
        spending = str(row.get("spending_tier") or "").strip().lower()

        try:
            age = int(row.get("age") or "")
            if not (13 <= age <= 100):
                raise ValueError("usia di luar rentang 13-100")
            if not code or not city:
                raise ValueError("attendee_code atau city kosong")
            if spending not in ALLOWED_SPENDING_TIERS:
                raise ValueError("spending_tier harus low/mid/high")
        except (ValueError, TypeError) as exc:
            skipped_count += 1
            if len(skipped_errors) < 5:
                skipped_errors.append(f"Baris {line_no}: {exc}")
            continue

        # Hanya kolom non-PII yang disimpan (nama/email/HP bila ada di CSV diabaikan)
        valid_rows.append(
            {
                "event_id": valid_event_id,
                "attendee_code": code,
                "age": age,
                "city": city,
                "occupation": str(row.get("occupation") or "").strip() or None,
                "spending_tier": spending,
                "ticket_tier": str(row.get("ticket_tier") or "").strip() or None,
                "interests": _parse_interests(row.get("interests")),
                "is_synthetic": True,
            }
        )

    if not valid_rows:
        raise HTTPException(
            status_code=400,
            detail={
                "message": "Tidak ada baris CSV yang valid untuk disimpan.",
                "sample_errors": skipped_errors,
            },
        )

    # Upsert per batch 250 baris (aman bila CSV diunggah ulang)
    batch_size = 250
    try:
        for start in range(0, len(valid_rows), batch_size):
            chunk = valid_rows[start : start + batch_size]
            _supabase_request(
                "POST",
                "audiences",
                payload=chunk,
                params={"on_conflict": "event_id,attendee_code"},
                prefer="resolution=merge-duplicates,return=minimal",
            )
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    return {
        "event_id": valid_event_id,
        "filename": file.filename,
        "uploaded_count": len(valid_rows),
        "skipped_count": skipped_count,
        "sample_errors": skipped_errors,
    }


@router.get("/{event_id}/audience-summary")
def get_audience_summary(
    event_id: str,
    is_exclusive: bool = Query(
        default=False,
        description="Aktifkan pengali eksklusivitas kategori (default 1.25x).",
    ),
) -> dict[str, Any]:
    """GET /api/events/{event_id}/audience-summary — Ringkasan audiens & tier valuasi."""
    valid_event_id = _validate_uuid(event_id)

    try:
        event = _fetch_event(valid_event_id)
        if not event:
            raise HTTPException(
                status_code=404, detail=f"Acara {valid_event_id} tidak ditemukan."
            )
        audience_summary = query_audience_db(valid_event_id)
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    tiers_result = calculate_sponsorship_tiers(
        event_id=valid_event_id,
        target_fund=int(event["target_fund"]),
        categories=event.get("target_categories") or [],
        audience_summary=audience_summary,
        is_exclusive=is_exclusive,
    )

    return {
        "event": event,
        "audience_summary": audience_summary,
        "sponsorship_tiers": tiers_result,
    }