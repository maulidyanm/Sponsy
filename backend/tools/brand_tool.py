"""Modul Anggota 2 (Direktori Merek & Lokasi) untuk Sponsy.

Berisi:
- Tool 3: search_brand_directory(...)
  * Mengambil kandidat merek sintetis dari tabel `brands` (Supabase)
  * Verifikasi lokasi via OpenStreetMap Overpass API + fallback `geo_cache`
  * Menghitung `fit_score` deterministik (0-100) + `budget_fit`
  * Mendeteksi konflik eksklusivitas berdasarkan `sub_category` kembar
- FastAPI Router:
  * GET /api/brands/match/{run_id}

Uji mandiri (tanpa menyalakan uvicorn / mengubah database):
- Default (pakai cache/fallback) : python backend/tools/brand_tool.py --test
- Uji perluas radius 10 km       : python backend/tools/brand_tool.py --test --radius 10000
- Uji sinyal needs_replan        : python backend/tools/brand_tool.py --test --categories "Skincare"
- Uji tembak Overpass API live   : python backend/tools/brand_tool.py --test --live-overpass
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import uuid
from collections import defaultdict
from pathlib import Path
from typing import Any
from urllib import error, parse, request

from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException, Query

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR / ".env")

from tools.audience_tool import (  # noqa: E402
    SupabaseError,
    _fetch_event,
    _supabase_request,
    query_audience_db,
)

router = APIRouter(prefix="/api/brands", tags=["Direktori Merek & Lokasi"])

OVERPASS_API_URL = os.getenv(
    "OVERPASS_API_URL", "https://overpass-api.de/api/interpreter"
).strip()
OVERPASS_TIMEOUT_SEC = 8

# Fallback koordinat pusat kota bila venue_lat/venue_lng pada tabel events bernilai NULL
CITY_CENTER_FALLBACK: dict[str, tuple[float, float]] = {
    "semarang": (-6.9932, 110.4203),
    "ungaran": (-7.1390, 110.4050),
    "salatiga": (-7.3305, 110.5084),
    "kendal": (-6.9261, 110.2037),
    "demak": (-6.8948, 110.6380),
    "kudus": (-6.8048, 110.8405),
    "solo": (-7.5755, 110.8243),
    "yogyakarta": (-7.7956, 110.3695),
}

# Pemetaan kategori industri ke selector tag OpenStreetMap Overpass QL
CATEGORY_TO_OSM_FILTERS: dict[str, list[str]] = {
    "f&b": [
        'nwr["amenity"~"cafe|restaurant|fast_food|ice_cream"]',
        'nwr["shop"="bakery"]',
    ],
    "gaya hidup": [
        'nwr["office"="coworking"]',
        'nwr["craft"="photographer"]',
        'nwr["amenity"="community_centre"]',
        'nwr["shop"="music"]',
        'nwr["leisure"="fitness_centre"]',
    ],
    "fesyen": ['nwr["shop"~"clothes|fashion|shoes|boutique"]'],
    "skincare": ['nwr["shop"~"cosmetics|beauty|chemist"]'],
    "fintech": ['nwr["amenity"~"bank|atm"]', 'nwr["office"="financial"]'],
    "telekomunikasi": [
        'nwr["shop"~"mobile_phone|telecommunication"]',
        'nwr["office"="telecommunication"]',
    ],
}

AGE_BUCKET_RANGES: dict[str, tuple[int, int]] = {
    "<17": (13, 16),
    "17-20": (17, 20),
    "21-25": (21, 25),
    "26-35": (26, 35),
    "36+": (36, 65),
}


# ---------------------------------------------------------------------
# Utilitas Umum
# ---------------------------------------------------------------------
def _validate_uuid(value: str, label: str = "run_id") -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Format {label} tidak valid (harus UUID): {value}",
        ) from exc


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Hitung jarak permukaan bumi (km) antara dua titik koordinat."""
    radius_km = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlng / 2) ** 2
    )
    return 2 * radius_km * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _make_cache_key(city: str, category: str, radius_meters: int) -> str:
    city_slug = city.strip().lower().replace(" ", "_")
    cat_slug = category.strip().lower().replace(" ", "_")
    return f"{city_slug}:{cat_slug}:{int(radius_meters)}"


def _parse_json_list(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(item).strip().lower() for item in raw if str(item).strip()]
    if raw is None:
        return []
    text = str(raw).strip()
    if not text:
        return []
    if text.startswith("[") and text.endswith("]"):
        try:
            parsed = json.loads(text)
            if isinstance(parsed, list):
                return [
                    str(item).strip().lower()
                    for item in parsed
                    if str(item).strip()
                ]
        except json.JSONDecodeError:
            pass
    sep = ";" if ";" in text else ","
    return [part.strip().lower() for part in text.split(sep) if part.strip()]


def _resolve_center_coords(
    city: str, venue_lat: float | None, venue_lng: float | None
) -> tuple[float, float, str]:
    if venue_lat is not None and venue_lng is not None:
        return float(venue_lat), float(venue_lng), "event_coordinates"
    fallback = CITY_CENTER_FALLBACK.get(city.strip().lower())
    if fallback:
        return fallback[0], fallback[1], "city_center_fallback"
    return CITY_CENTER_FALLBACK["semarang"][0], CITY_CENTER_FALLBACK["semarang"][1], "default_semarang_fallback"


def _clean_brand_name(name: str) -> str:
    return name.replace("(Sintetis)", "").strip().lower()


# ---------------------------------------------------------------------
# Akses Data: Brands & Geo Cache + Fallback Lokal
# ---------------------------------------------------------------------
def _load_local_brands_fallback() -> list[dict[str, Any]]:
    from seeds.seed_brands import BRANDS

    rows: list[dict[str, Any]] = []
    for item in BRANDS:
        row = dict(item)
        row["id"] = str(
            uuid.uuid5(uuid.NAMESPACE_DNS, f"sponsy.{item['brand_code']}")
        )
        rows.append(row)
    return rows


def _load_local_geo_cache_fallback(
    city: str, category: str, radius_meters: int
) -> dict[str, Any] | None:
    from seeds.seed_brands import GEO_CACHE_ENTRIES

    target_key = _make_cache_key(city, category, radius_meters)
    for entry in GEO_CACHE_ENTRIES:
        if entry["cache_key"] == target_key:
            return dict(entry)

    cat_slug = category.strip().lower().replace(" ", "_")
    same_city_cat = [
        entry
        for entry in GEO_CACHE_ENTRIES
        if entry["city"].strip().lower() == city.strip().lower()
        and entry["category_tag"].strip().lower() == cat_slug
    ]
    if same_city_cat:
        best = min(
            same_city_cat,
            key=lambda e: abs(int(e["radius_meters"]) - int(radius_meters)),
        )
        return dict(best)
    return None


def _fetch_brands_from_db(allow_local_fallback: bool = True) -> tuple[list[dict[str, Any]], str]:
    try:
        rows = (
            _supabase_request(
                "GET",
                "brands",
                params={"select": "*", "order": "brand_code.asc", "limit": "1000"},
            )
            or []
        )
        if rows:
            return rows, "supabase_brands"
    except SupabaseError:
        if not allow_local_fallback:
            raise

    if allow_local_fallback:
        return _load_local_brands_fallback(), "local_seed_brands_fallback"
    return [], "supabase_brands_empty"


def _read_geo_cache_from_db(
    city: str, category: str, radius_meters: int
) -> dict[str, Any] | None:
    cache_key = _make_cache_key(city, category, radius_meters)
    try:
        exact_rows = (
            _supabase_request(
                "GET",
                "geo_cache",
                params={
                    "cache_key": f"eq.{cache_key}",
                    "select": "*",
                    "limit": "1",
                },
            )
            or []
        )
        if exact_rows:
            return exact_rows[0]

        cat_slug = category.strip().lower().replace(" ", "_")
        near_rows = (
            _supabase_request(
                "GET",
                "geo_cache",
                params={
                    "city": f"ilike.{city.strip()}",
                    "category_tag": f"eq.{cat_slug}",
                    "select": "*",
                    "limit": "10",
                },
            )
            or []
        )
        if near_rows:
            return min(
                near_rows,
                key=lambda r: abs(int(r.get("radius_meters") or 0) - int(radius_meters)),
            )
    except SupabaseError:
        return None
    return None


def _save_geo_cache_to_db(
    cache_key: str,
    city: str,
    radius_meters: int,
    category_tag: str,
    places_json: dict[str, Any],
    source: str = "openstreetmap_overpass",
) -> None:
    """Simpan snapshot hasil Overpass API ke geo_cache secara best-effort."""
    payload = {
        "cache_key": cache_key,
        "city": city,
        "radius_meters": int(radius_meters),
        "category_tag": category_tag,
        "places_json": places_json,
        "source": source,
    }
    try:
        _supabase_request(
            "POST",
            "geo_cache",
            payload=payload,
            params={"on_conflict": "cache_key"},
            prefer="resolution=merge-duplicates,return=minimal",
        )
    except SupabaseError:
        # Tidak menghentikan pencarian bila tabel/constraint geo_cache belum siap
        pass


def _query_overpass_api(
    lat: float, lng: float, radius_meters: int, category: str
) -> dict[str, Any] | None:
    """Panggil OpenStreetMap Overpass API untuk memverifikasi titik usaha di sekitar venue."""
    cat_key = category.strip().lower()
    selectors = CATEGORY_TO_OSM_FILTERS.get(cat_key, ['nwr["amenity"="cafe"]'])
    selector_block = "\n".join(
        f"  {sel}(around:{int(radius_meters)},{lat:.6f},{lng:.6f});"
        for sel in selectors
    )
    ql = (
        f"[out:json][timeout:{OVERPASS_TIMEOUT_SEC}];\n"
        f"(\n{selector_block}\n);\n"
        f"out center tags 30;"
    )
    body = parse.urlencode({"data": ql}).encode("utf-8")
    req = request.Request(
        OVERPASS_API_URL,
        data=body,
        headers={
            "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
            "User-Agent": "Sponsy-TechLeague2026/1.0 (hackathon-demo)",
        },
        method="POST",
    )
    try:
        with request.urlopen(req, timeout=OVERPASS_TIMEOUT_SEC + 2) as resp:
            raw = resp.read().decode("utf-8")
            parsed = json.loads(raw)
            if isinstance(parsed, dict) and isinstance(parsed.get("elements"), list):
                return {"elements": parsed["elements"]}
    except (error.HTTPError, error.URLError, TimeoutError, OSError, json.JSONDecodeError):
        return None
    return None


def _extract_osm_point(element: dict[str, Any]) -> dict[str, Any] | None:
    lat = element.get("lat")
    lng = element.get("lon")
    if lat is None or lng is None:
        center = element.get("center") or {}
        lat = center.get("lat")
        lng = center.get("lon")
    if lat is None or lng is None:
        return None
    tags = element.get("tags") or {}
    return {
        "osm_id": f"{element.get('type', 'node')}/{element.get('id', '')}",
        "name": tags.get("name") or "(Tanpa Nama OSM)",
        "lat": float(lat),
        "lng": float(lng),
        "tag": tags.get("amenity")
        or tags.get("shop")
        or tags.get("office")
        or tags.get("craft")
        or tags.get("leisure")
        or "poi",
    }


def _fetch_geo_places(
    city: str,
    lat: float,
    lng: float,
    radius_meters: int,
    categories: list[str],
    prefer_cache: bool = True,
) -> tuple[list[dict[str, Any]], str, list[str]]:
    """Ambil titik referensi lokasi via cache-first atau live Overpass + fallback berlapis."""
    target_cats = categories or ["F&B"]
    dedup_elements: dict[str, dict[str, Any]] = {}
    sources_used: list[str] = []
    cache_keys: list[str] = []

    for cat in target_cats:
        cache_key = _make_cache_key(city, cat, radius_meters)
        cat_slug = cat.strip().lower().replace(" ", "_")
        cache_keys.append(cache_key)
        entry: dict[str, Any] | None = None

        # 1. Mode hemat rate-limit: cek Supabase geo_cache terlebih dahulu
        if prefer_cache:
            db_cached = _read_geo_cache_from_db(city, cat, radius_meters)
            if db_cached and isinstance(db_cached.get("places_json"), dict):
                entry = db_cached
                sources_used.append(str(db_cached.get("source") or "geo_cache_db"))

        # 2. Jika belum ada di cache (atau prefer_cache=False), panggil Overpass API live
        if entry is None:
            live = _query_overpass_api(lat, lng, radius_meters, cat)
            if live and live.get("elements"):
                _save_geo_cache_to_db(
                    cache_key=cache_key,
                    city=city,
                    radius_meters=radius_meters,
                    category_tag=cat_slug,
                    places_json=live,
                    source="openstreetmap_overpass",
                )
                entry = {"places_json": live, "source": "openstreetmap_overpass"}
                sources_used.append("openstreetmap_overpass")

        # 3. Fallback ke Supabase geo_cache bila Overpass gagal/timeout
        if entry is None:
            db_cached = _read_geo_cache_from_db(city, cat, radius_meters)
            if db_cached and isinstance(db_cached.get("places_json"), dict):
                entry = db_cached
                sources_used.append(str(db_cached.get("source") or "local_cache_fallback"))

        # 4. Fallback terakhir ke snapshot lokal seed_brands.py
        if entry is None:
            local_cached = _load_local_geo_cache_fallback(city, cat, radius_meters)
            if local_cached:
                entry = local_cached
                sources_used.append("local_seed_cache_fallback")

        if entry:
            raw_elements = (entry.get("places_json") or {}).get("elements") or []
            for el in raw_elements:
                point = _extract_osm_point(el)
                if point:
                    dedup_elements[point["osm_id"]] = point

    if not sources_used:
        geo_source = "brand_directory_only"
    elif len(set(sources_used)) == 1:
        geo_source = sources_used[0]
    else:
        geo_source = "+".join(sorted(set(sources_used)))

    return list(dedup_elements.values()), geo_source, cache_keys


# ---------------------------------------------------------------------
# Perhitungan fit_score Deterministik (0-100) & Budget Fit
# ---------------------------------------------------------------------
def _evaluate_budget_fit(
    budget_min: int,
    budget_max: int,
    valuation_result: dict[str, Any] | None,
) -> tuple[str, str | None]:
    tiers = (valuation_result or {}).get("tiers") or []
    if not tiers:
        return "perlu_cek", None

    sorted_tiers = sorted(
        tiers, key=lambda t: int(t.get("recommended_price") or 0), reverse=True
    )
    for tier in sorted_tiers:
        floor_p = int(tier.get("floor_price") or 0)
        rec_p = int(tier.get("recommended_price") or 0)
        cap_p = int(tier.get("cap_price") or rec_p)
        tier_name = str(tier.get("tier_name") or "")

        if budget_max >= rec_p and budget_min <= cap_p:
            return "cocok", tier_name
        if budget_max >= floor_p:
            return "bisa_nego", tier_name

    lowest_tier = sorted_tiers[-1]
    return "di_bawah_tier", str(lowest_tier.get("tier_name") or "") or None


def calculate_fit_score(
    brand: dict[str, Any],
    audience_summary: dict[str, Any] | None,
    target_categories: list[str],
    distance_km: float,
    radius_meters: int,
) -> tuple[float, dict[str, float]]:
    """Hitung fit_score deterministik (maksimal 100.0 poin)."""
    summary = audience_summary or {}

    # 1. Kecocokan minat audiens (maks 30 poin)
    brand_interests = set(_parse_json_list(brand.get("target_interests")))
    top_interests = summary.get("top_interests") or []
    interest_pct_map = {
        str(item.get("interest", "")).strip().lower(): float(item.get("percentage") or 0.0)
        for item in top_interests
        if isinstance(item, dict) and item.get("interest")
    }
    if interest_pct_map and brand_interests:
        top_n = max(1, min(3, len(interest_pct_map)))
        denom = sum(sorted(interest_pct_map.values(), reverse=True)[:top_n])
        matched_pcts = sorted(
            (interest_pct_map.get(tag, 0.0) for tag in brand_interests),
            reverse=True,
        )[:top_n]
        interest_score = (sum(matched_pcts) / denom * 30.0) if denom > 0 else 15.0
    else:
        interest_score = 15.0

    # 2. Kecocokan rentang usia (maks 20 poin)
    age_dist = summary.get("age_distribution") or {}
    brand_age_min = int(brand.get("target_age_min") or 0)
    brand_age_max = int(brand.get("target_age_max") or 100)
    if age_dist and sum(float(v) for v in age_dist.values()) > 0:
        matched_age_ratio = 0.0
        for bucket, ratio in age_dist.items():
            bounds = AGE_BUCKET_RANGES.get(str(bucket))
            if not bounds:
                continue
            b_min, b_max = bounds
            overlap = max(0, min(b_max, brand_age_max) - max(b_min, brand_age_min) + 1)
            span = b_max - b_min + 1
            matched_age_ratio += float(ratio) * (overlap / span)
        age_score = min(1.0, matched_age_ratio) * 20.0
    else:
        age_score = 10.0

    # 3. Kecocokan daya beli spending_tier (maks 20 poin)
    spending_ratio = summary.get("spending_tier_ratio") or {}
    brand_tiers = set(_parse_json_list(brand.get("target_spending_tiers")))
    if spending_ratio and brand_tiers and sum(float(v) for v in spending_ratio.values()) > 0:
        matched_spending = sum(
            float(spending_ratio.get(tier, 0.0)) for tier in brand_tiers
        )
        spending_score = min(1.0, matched_spending) * 20.0
    else:
        spending_score = 10.0

    # 4. Kesesuaian kategori industri acara (maks 15 poin)
    clean_cats = {c.strip().lower() for c in target_categories if c and c.strip()}
    brand_cat = str(brand.get("category") or "").strip().lower()
    if not clean_cats:
        category_score = 10.0
    elif brand_cat in clean_cats:
        category_score = 15.0
    else:
        category_score = 3.0

    # 5. Kedekatan lokasi terhadap venue (maks 15 poin)
    dist_m = max(0.0, distance_km * 1000.0)
    radius_m = max(1.0, float(radius_meters))
    if dist_m <= radius_m:
        proximity_ratio = 1.0 - (dist_m / radius_m)
        distance_score = 10.0 + (5.0 * proximity_ratio)
    else:
        overflow_km = (dist_m - radius_m) / 1000.0
        distance_score = max(0.0, 5.0 - overflow_km * 0.25)

    breakdown = {
        "interest": round(interest_score, 1),
        "age": round(age_score, 1),
        "spending": round(spending_score, 1),
        "category": round(category_score, 1),
        "distance": round(distance_score, 1),
    }
    total = round(min(100.0, sum(breakdown.values())), 1)
    return total, breakdown


# ---------------------------------------------------------------------
# Deteksi Konflik Eksklusivitas (sub_category kembar)
# ---------------------------------------------------------------------
def detect_conflict_groups(
    candidate_brands: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Kelompokkan merek pesaing pada sub_category sama dan tandai konflik."""
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for brand in candidate_brands:
        sub_cat = str(brand.get("sub_category") or "").strip().lower()
        if sub_cat:
            grouped[sub_cat].append(brand)

    conflict_groups: list[dict[str, Any]] = []
    for sub_cat, members in sorted(grouped.items()):
        if len(members) < 2:
            for m in members:
                m["has_conflict"] = False
                m["conflict_with_codes"] = []
                m["conflict_sub_category"] = None
                m["exclusivity_note"] = None
            continue

        members_sorted = sorted(
            members,
            key=lambda b: (-float(b["fit_score"]), float(b["distance_km"]), str(b["brand_code"])),
        )
        all_codes = [str(m["brand_code"]) for m in members_sorted]
        recommended = members_sorted[0]

        for m in members_sorted:
            others = [code for code in all_codes if code != m["brand_code"]]
            m["has_conflict"] = True
            m["conflict_with_codes"] = others
            m["conflict_sub_category"] = sub_cat
            m["exclusivity_note"] = (
                f"Bersaing pada sub_category '{sub_cat}' dengan {', '.join(others)}."
            )

        conflict_groups.append(
            {
                "sub_category": sub_cat,
                "category": members_sorted[0]["category"],
                "brand_count": len(members_sorted),
                "brand_ids": [m["id"] for m in members_sorted],
                "brand_codes": all_codes,
                "brand_names": [m["name"] for m in members_sorted],
                "recommended_brand_id": recommended["id"],
                "recommended_brand_name": recommended["name"],
                "reason": (
                    f"Terdeteksi {len(members_sorted)} merek pesaing pada sub_category "
                    f"'{sub_cat}'. Pilih salah satu untuk menjaga eksklusivitas kategori."
                ),
            }
        )

    return conflict_groups


# ---------------------------------------------------------------------
# Tool 3: search_brand_directory
# ---------------------------------------------------------------------
def search_brand_directory(
    city: str,
    categories: list[str] | None = None,
    radius_meters: int = 5000,
    venue_lat: float | None = None,
    venue_lng: float | None = None,
    audience_summary: dict[str, Any] | None = None,
    valuation_result: dict[str, Any] | None = None,
    strict_category: bool = True,
    prefer_cache: bool = True,
    min_candidates: int = 5,
    limit: int = 15,
    allow_local_fallback: bool = True,
) -> dict[str, Any]:
    """Cari, beri skor fit_score, dan deteksi konflik eksklusivitas kandidat merek."""
    center_lat, center_lng, coord_source = _resolve_center_coords(
        city, venue_lat, venue_lng
    )
    clean_cats = [c.strip() for c in (categories or []) if c and c.strip()]
    cat_set_lower = {c.lower() for c in clean_cats}

    brands, brands_source = _fetch_brands_from_db(
        allow_local_fallback=allow_local_fallback
    )
    osm_points, geo_source, geo_cache_keys = _fetch_geo_places(
        city=city,
        lat=center_lat,
        lng=center_lng,
        radius_meters=radius_meters,
        categories=clean_cats,
        prefer_cache=prefer_cache,
    )

    radius_km = float(radius_meters) / 1000.0
    scored_candidates: list[dict[str, Any]] = []

    for row in brands:
        b_lat = row.get("lat")
        b_lng = row.get("lng")
        if b_lat is None or b_lng is None:
            continue

        b_cat = str(row.get("category") or "").strip()
        if strict_category and cat_set_lower and b_cat.lower() not in cat_set_lower:
            continue

        distance_km = haversine_km(center_lat, center_lng, float(b_lat), float(b_lng))
        if distance_km > radius_km:
            continue

        fit_score, breakdown = calculate_fit_score(
            brand=row,
            audience_summary=audience_summary,
            target_categories=clean_cats,
            distance_km=distance_km,
            radius_meters=radius_meters,
        )
        budget_min = int(row.get("budget_min") or 0)
        budget_max = int(row.get("budget_max") or 0)
        budget_fit, matched_tier = _evaluate_budget_fit(
            budget_min, budget_max, valuation_result
        )

        clean_name = _clean_brand_name(str(row.get("name") or ""))
        osm_verified = any(
            (clean_name and clean_name in p["name"].lower())
            or haversine_km(float(b_lat), float(b_lng), p["lat"], p["lng"]) <= 0.3
            for p in osm_points
        )

        scored_candidates.append(
            {
                "id": str(row.get("id")),
                "brand_code": str(row.get("brand_code")),
                "name": str(row.get("name")),
                "category": b_cat,
                "sub_category": str(row.get("sub_category") or ""),
                "city": str(row.get("city") or ""),
                "lat": float(b_lat),
                "lng": float(b_lng),
                "distance_km": round(distance_km, 2),
                "budget_min": budget_min,
                "budget_max": budget_max,
                "budget_fit": budget_fit,
                "matched_tier": matched_tier,
                "target_age_min": int(row.get("target_age_min") or 0),
                "target_age_max": int(row.get("target_age_max") or 100),
                "target_interests": _parse_json_list(row.get("target_interests")),
                "target_spending_tiers": _parse_json_list(row.get("target_spending_tiers")),
                "sandbox_email": str(row.get("sandbox_email") or ""),
                "is_synthetic": bool(row.get("is_synthetic", True)),
                "fit_score": fit_score,
                "score_breakdown": breakdown,
                "osm_verified": osm_verified,
            }
        )

    scored_candidates.sort(
        key=lambda b: (-float(b["fit_score"]), float(b["distance_km"]), str(b["brand_code"]))
    )
    selected = scored_candidates[:limit]
    conflict_groups = detect_conflict_groups(selected)

    needs_replan = len(selected) < min_candidates and radius_meters < 25000
    suggested_radius = min(25000, radius_meters * 2) if needs_replan else radius_meters

    return {
        "city": city,
        "center_coords": {"lat": center_lat, "lng": center_lng, "source": coord_source},
        "radius_meters": int(radius_meters),
        "categories": clean_cats,
        "brands_source": brands_source,
        "geo_source": geo_source,
        "geo_cache_keys": geo_cache_keys,
        "osm_places_count": len(osm_points),
        "osm_places_sample": osm_points[:10],
        "total_matched": len(selected),
        "total_available_in_radius": len(scored_candidates),
        "needs_replan": needs_replan,
        "suggested_radius_meters": suggested_radius,
        "candidate_brands": selected,
        "conflict_groups": conflict_groups,
    }


# ---------------------------------------------------------------------
# Endpoint FastAPI Anggota 2
# ---------------------------------------------------------------------
def _fetch_agent_run(run_id: str) -> dict[str, Any] | None:
    try:
        rows = (
            _supabase_request(
                "GET",
                "agent_runs",
                params={"id": f"eq.{run_id}", "select": "*", "limit": "1"},
            )
            or []
        )
        return rows[0] if rows else None
    except SupabaseError as exc:
        msg_lower = exc.message.lower()
        if "agent_runs" in msg_lower and (
            "pgrst205" in msg_lower or "does not exist" in msg_lower or exc.status_code == 404
        ):
            raise HTTPException(
                status_code=503,
                detail=(
                    "Tabel agent_runs belum tersedia di Supabase. "
                    "Jalankan docs/schemas/03_agent_and_assets.sql terlebih dahulu."
                ),
            ) from exc
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("/match/{run_id}")
def get_brand_matches(
    run_id: str,
    radius_meters: int | None = Query(
        default=None,
        ge=500,
        le=100000,
        description="Opsional: timpa radius pencarian (meter).",
    ),
    refresh: bool = Query(
        default=False,
        description="Hitung ulang kandidat merek secara langsung meski snapshot sudah ada.",
    ),
    prefer_cache: bool = Query(
        default=True,
        description="Prioritaskan geo_cache sebelum memanggil Overpass API live.",
    ),
    strict_category: bool = Query(
        default=True,
        description="Saring hanya merek yang kategorinya sesuai target acara.",
    ),
    limit: int = Query(default=15, ge=1, le=40),
) -> dict[str, Any]:
    """GET /api/brands/match/{run_id} — Daftar kandidat merek, fit_score, & grup konflik."""
    valid_run_id = _validate_uuid(run_id, "run_id")
    run = _fetch_agent_run(valid_run_id)
    if not run:
        raise HTTPException(
            status_code=404, detail=f"Sesi agen {valid_run_id} tidak ditemukan."
        )

    event_id = str(run.get("event_id") or "")
    replan_count = int(run.get("replan_count") or 0)
    saved_radius = int(run.get("search_radius_meters") or 0)
    effective_radius = (
        radius_meters
        if radius_meters is not None
        else (saved_radius if saved_radius > 0 else (10000 if replan_count > 0 else 5000))
    )

    saved_candidates = run.get("candidate_brands")
    saved_conflicts = run.get("conflict_groups") or []
    if not refresh and isinstance(saved_candidates, list) and saved_candidates:
        return {
            "run_id": valid_run_id,
            "event_id": event_id,
            "status": run.get("status"),
            "replan_count": replan_count,
            "radius_meters": effective_radius,
            "geo_source": run.get("geo_source"),
            "source": "agent_runs_snapshot",
            "total_matched": len(saved_candidates),
            "candidate_brands": saved_candidates,
            "conflict_groups": saved_conflicts,
        }

    try:
        event = _fetch_event(event_id)
    except SupabaseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    if not event:
        raise HTTPException(
            status_code=404, detail=f"Acara {event_id} untuk run {valid_run_id} tidak ditemukan."
        )

    audience_summary = run.get("audience_summary")
    if not isinstance(audience_summary, dict) or not audience_summary.get("total_attendees"):
        try:
            audience_summary = query_audience_db(event_id)
        except SupabaseError:
            audience_summary = {}

    result = search_brand_directory(
        city=str(event.get("city") or "Semarang"),
        categories=event.get("target_categories") or [],
        radius_meters=effective_radius,
        venue_lat=event.get("venue_lat"),
        venue_lng=event.get("venue_lng"),
        audience_summary=audience_summary,
        valuation_result=run.get("valuation_result"),
        strict_category=strict_category,
        prefer_cache=prefer_cache,
        limit=limit,
        allow_local_fallback=True,
    )

    return {
        "run_id": valid_run_id,
        "event_id": event_id,
        "status": run.get("status"),
        "replan_count": replan_count,
        "source": "live_computed",
        **result,
    }


# ---------------------------------------------------------------------
# Uji Mandiri CLI (sebelum agent_runs tersedia)
# ---------------------------------------------------------------------
def _run_cli_test(radius_meters: int, categories: list[str], live_overpass: bool) -> None:
    sample_audience_summary = {
        "total_attendees": 1500,
        "age_distribution": {"17-20": 0.25, "21-25": 0.55, "26-35": 0.20},
        "spending_tier_ratio": {"low": 0.19, "mid": 0.58, "high": 0.23},
        "top_interests": [
            {"interest": "musik_indie", "percentage": 89.0},
            {"interest": "kopi", "percentage": 62.0},
            {"interest": "kuliner", "percentage": 48.0},
            {"interest": "streetwear", "percentage": 44.0},
            {"interest": "skincare", "percentage": 34.0},
            {"interest": "fotografi", "percentage": 22.0},
            {"interest": "tekno_digital", "percentage": 18.0},
        ],
    }
    sample_valuation = {
        "tiers": [
            {
                "tier_name": "Title Partner",
                "floor_price": 9_000_000,
                "recommended_price": 10_000_000,
                "cap_price": 11_500_000,
            },
            {
                "tier_name": "Activation Partner",
                "floor_price": 4_600_000,
                "recommended_price": 5_150_000,
                "cap_price": 5_900_000,
            },
            {
                "tier_name": "Community Supporter",
                "floor_price": 2_100_000,
                "recommended_price": 2_350_000,
                "cap_price": 2_700_000,
            },
        ]
    }

    res = search_brand_directory(
        city="Semarang",
        categories=categories,
        radius_meters=radius_meters,
        venue_lat=-6.9932,
        venue_lng=110.4203,
        audience_summary=sample_audience_summary,
        valuation_result=sample_valuation,
        prefer_cache=not live_overpass,
        limit=15,
    )

    print(f"Sumber merek    : {res['brands_source']}")
    print(f"Sumber geo/OSM  : {res['geo_source']} (key: {res['geo_cache_keys']})")
    print(f"Titik OSM       : {res['osm_places_count']} titik")
    print(f"Radius / Kat    : {res['radius_meters']} m | {res['categories']}")
    print(
        f"Cocok / Total   : {res['total_matched']} / {res['total_available_in_radius']} "
        f"| needs_replan={res['needs_replan']} (saran radius={res['suggested_radius_meters']} m)"
    )
    print("\nTop Kandidat:")
    for b in res["candidate_brands"][:6]:
        flag = f" [KONFLIK: {','.join(b['conflict_with_codes'])}]" if b["has_conflict"] else ""
        print(
            f"- {b['brand_code']} {b['name']} | {b['category']}/{b['sub_category']} "
            f"| {b['distance_km']} km | fit={b['fit_score']} "
            f"| budget={b['budget_fit']} ({b['matched_tier']}){flag}"
        )
    print(f"\nGrup Konflik ({len(res['conflict_groups'])}):")
    for g in res["conflict_groups"]:
        print(
            f"- {g['sub_category']} ({g['brand_count']} merek): "
            f"{', '.join(g['brand_codes'])} -> rekomendasi: {g['recommended_brand_name']}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Uji mandiri Tool 3 Sponsy")
    parser.add_argument("--test", action="store_true", help="Jalankan simulasi lokal.")
    parser.add_argument("--radius", type=int, default=5000, help="Radius meter (default 5000).")
    parser.add_argument(
        "--categories",
        type=str,
        default="F&B,Gaya Hidup",
        help="Kategori dipisah koma, mis. 'F&B,Gaya Hidup' atau 'Skincare'.",
    )
    parser.add_argument(
        "--live-overpass",
        action="store_true",
        help="Paksa coba panggil OpenStreetMap Overpass API secara langsung.",
    )
    args = parser.parse_args()

    if args.test:
        cats = [c.strip() for c in args.categories.split(",") if c.strip()]
        _run_cli_test(args.radius, cats, args.live_overpass)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()