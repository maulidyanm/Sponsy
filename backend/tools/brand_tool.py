"""Modul Anggota 2 (Direktori Merek & Lokasi) untuk Sponsy — Opsi B.

Alur utama (Tool 3: search_brand_directory):
1. Resolusi koordinat pusat venue (event_coordinates -> city_center_fallback -> default Semarang).
2. Ambil titik usaha asli bernama dari OpenStreetMap Overpass API (cache berbasis koordinat).
   - Utamakan maks 15 tempat bernama terdekat per kategori dari OSM.
   - Deduplikasi elemen node/way ganda & saring keluar entri sintetis (900001..900099).
3. Petakan tag OSM ke taxonomy kategori/sub_category baku Sponsy, lalu simulasikan atribut B2B
   (budget, target audiens, sandbox_email) secara deterministik (hash SHA-256).
4. Upsert otomatis tempat OSM ke tabel `brands` Supabase (on_conflict=brand_code) agar
   mendapat UUID sah dan aman terhadap Foreign Key `activation_bundles` serta guard `agent_tool.py`.
5. Bila Overpass API gagal/timeout/kosong, otomatis fallback ke data `brands` yang sudah ada.
6. Hitung `fit_score` deterministik (0-100), `budget_fit`, dan deteksi grup konflik `sub_category`.

FastAPI Router:
- GET /api/brands/match/{run_id} (menyertakan `city`, `venue_name`, dan `center_coords` pada snapshot)

Uji mandiri CLI (default TIDAK menulis ke Supabase):
- Default Semarang (preview)   : python backend/tools/brand_tool.py --test --live-overpass
- Uji kota lain (Surakarta)    : python backend/tools/brand_tool.py --test --city Surakarta --live-overpass
- Uji + sinkron ke Supabase    : python backend/tools/brand_tool.py --test --city Surakarta --live-overpass --sync-db
"""

from __future__ import annotations

import argparse
import hashlib
import difflib
import time
import json
import math
import os
import re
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
OVERPASS_FALLBACK_URL = os.getenv("OVERPASS_FALLBACK_URL", "").strip()
OVERPASS_TIMEOUT_SEC = 10
MAX_OSM_PER_CATEGORY = 15
OVERPASS_ELEMENT_LIMIT = 150

# Fallback koordinat pusat kota bila venue_lat/venue_lng pada tabel events bernilai NULL
CITY_CENTER_FALLBACK: dict[str, tuple[float, float]] = {
    "semarang": (-6.9932, 110.4203),
    "ungaran": (-7.1390, 110.4050),
    "salatiga": (-7.3305, 110.5084),
    "kendal": (-6.9261, 110.2037),
    "demak": (-6.8948, 110.6380),
    "kudus": (-6.8048, 110.8405),
    "solo": (-7.5755, 110.8243),
    "surakarta": (-7.5755, 110.8243),
    "yogyakarta": (-7.7956, 110.3695),
    "jogja": (-7.7956, 110.3695),
}

CANONICAL_CATEGORY_NAMES: dict[str, str] = {
    "f&b": "F&B",
    "gaya hidup": "Gaya Hidup",
    "fesyen": "Fesyen",
    "skincare": "Skincare",
    "fintech": "Fintech",
    "telekomunikasi": "Telekomunikasi",
}

STANDARD_CATEGORY_ORDER: list[str] = [
    "F&B",
    "Gaya Hidup",
    "Fesyen",
    "Skincare",
    "Fintech",
    "Telekomunikasi",
]

# Pemetaan kategori industri ke selector tag OpenStreetMap Overpass QL (wajib memiliki tag name)
CATEGORY_TO_OSM_FILTERS: dict[str, list[str]] = {
    "f&b": [
        'nwr["amenity"~"cafe|restaurant|fast_food|ice_cream"]["name"]',
        'nwr["shop"~"bakery|coffee|beverages|pastry"]["name"]',
    ],
    "gaya hidup": [
        'nwr["office"="coworking"]["name"]',
        'nwr["craft"="photographer"]["name"]',
        'nwr["shop"="music"]["name"]',
        'nwr["leisure"~"fitness_centre|sports_centre"]["name"]',
    ],
    "fesyen": [
        'nwr["shop"~"clothes|fashion|shoes|boutique|second_hand"]["name"]',
    ],
    "skincare": [
        'nwr["shop"~"cosmetics|beauty|chemist|perfumery"]["name"]',
    ],
    "fintech": [
        'nwr["amenity"="bank"]["name"]',
        'nwr["office"="financial"]["name"]',
        'nwr["amenity"="atm"]["name"]',
    ],
    "telekomunikasi": [
        'nwr["shop"~"mobile_phone|telecommunication"]["name"]',
        'nwr["office"="telecommunication"]["name"]',
    ],
}

# Profil simulasi B2B deterministik selaras dengan taxonomy ALLOWED_INTERESTS & ALLOWED_SPENDING_TIERS
SUB_CATEGORY_PROFILES: dict[str, dict[str, Any]] = {
    "kedai_kopi": {
        "budget_min_range": (3_000_000, 5_000_000),
        "budget_max_range": (6_500_000, 11_000_000),
        "age_min_range": (18, 22),
        "age_max_range": (26, 34),
        "interests": ["kopi", "musik_indie", "kuliner", "fotografi"],
        "spending": ["low", "mid", "high"],
    },
    "minuman_kekinian": {
        "budget_min_range": (2_500_000, 3_500_000),
        "budget_max_range": (5_500_000, 7_500_000),
        "age_min_range": (17, 19),
        "age_max_range": (24, 28),
        "interests": ["kuliner", "musik_indie", "kopi", "streetwear"],
        "spending": ["low", "mid"],
    },
    "dessert_kafe": {
        "budget_min_range": (3_500_000, 4_500_000),
        "budget_max_range": (7_000_000, 10_000_000),
        "age_min_range": (17, 20),
        "age_max_range": (26, 32),
        "interests": ["kuliner", "fotografi", "kopi"],
        "spending": ["mid", "high"],
    },
    "kuliner_cepat_saji": {
        "budget_min_range": (2_000_000, 3_500_000),
        "budget_max_range": (5_000_000, 8_000_000),
        "age_min_range": (17, 19),
        "age_max_range": (24, 28),
        "interests": ["kuliner", "musik_indie", "kopi"],
        "spending": ["low", "mid"],
    },
    "bakery_artisan": {
        "budget_min_range": (4_000_000, 5_500_000),
        "budget_max_range": (8_000_000, 12_000_000),
        "age_min_range": (20, 24),
        "age_max_range": (30, 38),
        "interests": ["kuliner", "kopi", "fotografi"],
        "spending": ["mid", "high"],
    },
    "restoran_lokal": {
        "budget_min_range": (3_500_000, 5_000_000),
        "budget_max_range": (7_000_000, 12_000_000),
        "age_min_range": (18, 22),
        "age_max_range": (28, 36),
        "interests": ["kuliner", "kopi", "musik_indie"],
        "spending": ["low", "mid", "high"],
    },
    "coworking_space": {
        "budget_min_range": (4_500_000, 6_000_000),
        "budget_max_range": (9_500_000, 13_000_000),
        "age_min_range": (19, 22),
        "age_max_range": (28, 35),
        "interests": ["tekno_digital", "kopi", "musik_indie", "fotografi"],
        "spending": ["mid", "high"],
    },
    "studio_foto": {
        "budget_min_range": (2_500_000, 3_500_000),
        "budget_max_range": (5_500_000, 7_500_000),
        "age_min_range": (17, 19),
        "age_max_range": (26, 30),
        "interests": ["fotografi", "musik_indie", "streetwear", "skincare"],
        "spending": ["low", "mid", "high"],
    },
    "gym_wellness": {
        "budget_min_range": (5_000_000, 7_000_000),
        "budget_max_range": (10_000_000, 14_000_000),
        "age_min_range": (19, 23),
        "age_max_range": (30, 38),
        "interests": ["skincare", "tekno_digital", "kuliner"],
        "spending": ["mid", "high"],
    },
    "komunitas_kreatif": {
        "budget_min_range": (2_500_000, 4_000_000),
        "budget_max_range": (5_500_000, 8_500_000),
        "age_min_range": (17, 20),
        "age_max_range": (27, 32),
        "interests": ["musik_indie", "kopi", "fotografi", "streetwear"],
        "spending": ["low", "mid", "high"],
    },
    "boardgame_lounge": {
        "budget_min_range": (2_500_000, 3_500_000),
        "budget_max_range": (5_500_000, 7_000_000),
        "age_min_range": (17, 19),
        "age_max_range": (25, 29),
        "interests": ["kopi", "kuliner", "musik_indie"],
        "spending": ["low", "mid"],
    },
    "streetwear": {
        "budget_min_range": (4_500_000, 6_500_000),
        "budget_max_range": (9_000_000, 14_000_000),
        "age_min_range": (17, 19),
        "age_max_range": (25, 30),
        "interests": ["streetwear", "musik_indie", "fotografi", "kopi"],
        "spending": ["mid", "high"],
    },
    "sepatu_lokal": {
        "budget_min_range": (5_000_000, 6_500_000),
        "budget_max_range": (10_000_000, 14_000_000),
        "age_min_range": (18, 20),
        "age_max_range": (26, 32),
        "interests": ["streetwear", "musik_indie", "fotografi"],
        "spending": ["mid", "high"],
    },
    "thrifting": {
        "budget_min_range": (2_000_000, 3_000_000),
        "budget_max_range": (4_500_000, 6_000_000),
        "age_min_range": (17, 18),
        "age_max_range": (24, 27),
        "interests": ["streetwear", "musik_indie", "kopi"],
        "spending": ["low", "mid"],
    },
    "busana_kasual": {
        "budget_min_range": (4_000_000, 5_500_000),
        "budget_max_range": (8_000_000, 12_000_000),
        "age_min_range": (18, 22),
        "age_max_range": (28, 36),
        "interests": ["streetwear", "fotografi", "kuliner"],
        "spending": ["mid", "high"],
    },
    "skincare_lokal": {
        "budget_min_range": (5_000_000, 7_000_000),
        "budget_max_range": (10_000_000, 15_000_000),
        "age_min_range": (18, 20),
        "age_max_range": (28, 34),
        "interests": ["skincare", "fotografi", "musik_indie", "kopi"],
        "spending": ["mid", "high"],
    },
    "bodycare": {
        "budget_min_range": (3_500_000, 5_000_000),
        "budget_max_range": (7_000_000, 10_000_000),
        "age_min_range": (18, 20),
        "age_max_range": (26, 32),
        "interests": ["skincare", "streetwear", "fotografi"],
        "spending": ["low", "mid"],
    },
    "perbankan_lokal": {
        "budget_min_range": (8_000_000, 11_000_000),
        "budget_max_range": (15_000_000, 22_000_000),
        "age_min_range": (18, 21),
        "age_max_range": (30, 38),
        "interests": ["tekno_digital", "kuliner", "kopi"],
        "spending": ["low", "mid", "high"],
    },
    "investasi_mikro": {
        "budget_min_range": (7_000_000, 10_000_000),
        "budget_max_range": (14_000_000, 20_000_000),
        "age_min_range": (20, 23),
        "age_max_range": (30, 38),
        "interests": ["tekno_digital", "kopi", "musik_indie"],
        "spending": ["mid", "high"],
    },
    "provider_data": {
        "budget_min_range": (7_000_000, 11_000_000),
        "budget_max_range": (14_000_000, 22_000_000),
        "age_min_range": (17, 19),
        "age_max_range": (26, 32),
        "interests": ["tekno_digital", "musik_indie", "fotografi"],
        "spending": ["low", "mid", "high"],
    },
    "wifi_komunitas": {
        "budget_min_range": (5_000_000, 7_000_000),
        "budget_max_range": (10_000_000, 14_000_000),
        "age_min_range": (19, 21),
        "age_max_range": (29, 36),
        "interests": ["tekno_digital", "kopi", "musik_indie"],
        "spending": ["mid", "high"],
    },
}

DEFAULT_SUB_CATEGORY_PROFILE: dict[str, Any] = {
    "budget_min_range": (3_000_000, 4_500_000),
    "budget_max_range": (6_500_000, 10_000_000),
    "age_min_range": (18, 21),
    "age_max_range": (27, 34),
    "interests": ["musik_indie", "kopi", "kuliner"],
    "spending": ["low", "mid"],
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


def _canonical_category(category: str) -> str:
    key = " ".join(category.strip().lower().split())
    return CANONICAL_CATEGORY_NAMES.get(key, category.strip() or "F&B")

def _make_cache_key(
    city: str,
    lat: float,
    lng: float,
    category: str,
    radius_meters: int,
) -> str:
    """Kunci geo_cache berbasis grid koordinat (~1,1 km) agar lokasi berbeda dalam 1 kota terpisah."""
    city_slug = city.strip().lower().replace(" ", "_") or "unknown"
    cat_slug = category.strip().lower().replace(" ", "_")
    return f"{city_slug}:{lat:.2f},{lng:.2f}:{cat_slug}:{int(radius_meters)}"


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

    raw_city = city.strip().lower()
    stripped_city = re.sub(r"^(?:kota|kabupaten|kab\.?)\s+", "", raw_city).strip()
    fallback = CITY_CENTER_FALLBACK.get(raw_city) or CITY_CENTER_FALLBACK.get(stripped_city)
    if fallback:
        return fallback[0], fallback[1], "city_center_fallback"
    return (
        CITY_CENTER_FALLBACK["semarang"][0],
        CITY_CENTER_FALLBACK["semarang"][1],
        "default_semarang_fallback",
    )


def _clean_brand_name(name: str) -> str:
    return name.replace("(Sintetis)", "").strip().lower()


def _det_int(digest: bytes, offset: int, low: int, high: int, step: int = 1) -> int:
    """Ambil bilangan bulat deterministik dalam rentang [low, high] dengan kelipatan step."""
    if high <= low or step <= 0:
        return low
    raw = int.from_bytes(digest[offset : offset + 2], "big")
    steps = ((high - low) // step) + 1
    return low + (raw % steps) * step


# ---------------------------------------------------------------------
# Pemetaan Titik OpenStreetMap -> Record Tabel `public.brands`
# ---------------------------------------------------------------------
def _extract_osm_point(
    element: dict[str, Any],
    default_category: str = "F&B",
    source: str = "openstreetmap_overpass",
) -> dict[str, Any] | None:
    lat = element.get("lat")
    lng = element.get("lon")
    if lat is None or lng is None:
        center = element.get("center") or {}
        lat = center.get("lat")
        lng = center.get("lon")
    if lat is None or lng is None:
        return None

    lat_f = float(lat)
    lng_f = float(lng)
    if not (-90.0 <= lat_f <= 90.0 and -180.0 <= lng_f <= 180.0):
        return None

    osm_type = str(element.get("type") or "node").strip().lower()
    raw_id = str(element.get("id") or "").strip()
    tags = element.get("tags") or {}
    raw_name = str(tags.get("name") or "").strip()
    if len(raw_name) > 120:
        raw_name = raw_name[:120].strip()

    tag_val = str(
        tags.get("amenity")
        or tags.get("shop")
        or tags.get("office")
        or tags.get("craft")
        or tags.get("leisure")
        or "poi"
    ).strip().lower()

    return {
        "osm_id": f"{osm_type}/{raw_id}",
        "osm_type": osm_type,
        "osm_num": raw_id,
        "name": raw_name or "(Tanpa Nama OSM)",
        "lat": lat_f,
        "lng": lng_f,
        "tag": tag_val,
        "category": _canonical_category(default_category),
        "source": source,
    }


NON_SPONSOR_KEYWORDS = (
    "unit pelayanan", "balai pertemuan", "balai warga", "balai rw", "balai rt",
    "gedung serbaguna", "kantor ", "dinas ", "kelurahan", "kecamatan",
    "pos yandu", "posyandu", "puskesmas", "masjid", "mushola", "gereja",
    "toko terigu", "bahan kue", "tenongan", "mural",
)


def _is_real_osm_point(point: dict[str, Any]) -> bool:
    """Saring keluar titik tanpa nama dan data seed sintetis dari seed_brands.py."""
    name = str(point.get("name") or "").strip()
    if len(name) < 2 or name == "(Tanpa Nama OSM)" or "(sintetis)" in name.lower():
        return False
    low_name = name.lower()
    if any(kw in low_name for kw in NON_SPONSOR_KEYWORDS):
        return False
    osm_num = str(point.get("osm_num") or "")
    if not osm_num or not osm_num.isdigit():
        return False
    if point.get("source") != "openstreetmap_overpass":
        return False
    # Abaikan ID dummy seed_brands.py (900001..900099)
    if point.get("osm_type") == "node" and 900000 <= int(osm_num) <= 900099:
        return False
    return True


def _infer_sub_category(category: str, tag: str, name: str) -> str:
    cat_low = " ".join(category.strip().lower().split())
    tag_low = tag.strip().lower()
    name_low = name.strip().lower()

    def _has_word(keywords: tuple[str, ...]) -> bool:
        pattern = r"\b(?:" + "|".join(re.escape(k) for k in keywords) + r")\b"
        return bool(re.search(pattern, name_low))

    if cat_low == "f&b":
        if any(
            kw in name_low
            for kw in ("kucingan", "angkringan", "warung makan", "soto", "bakso", "mie ayam")
        ):
            return "restoran_lokal"
        if tag_low in ("ice_cream", "confectionery") or any(
            kw in name_low for kw in ("gelato", "es krim", "ice cream", "dessert")
        ):
            return "dessert_kafe"
        if tag_low in ("bakery", "pastry") or any(
            kw in name_low for kw in ("bakery", "roti", "pastry", "cake")
        ):
            return "bakery_artisan"
        if tag_low in ("beverages", "juice") or _has_word(
            ("boba", "es teh", "teh", "tea", "jus", "juice", "susu")
        ):
            return "minuman_kekinian"
        if tag_low in ("cafe", "coffee") or any(
            kw in name_low for kw in ("kopi", "coffee", "espresso", "roastery", "kafe", "cafe")
        ):
            return "kedai_kopi"
        if tag_low == "fast_food":
            return "kuliner_cepat_saji"
        return "restoran_lokal"

    if cat_low == "gaya hidup":
        if tag_low == "coworking" or "coworking" in name_low or "working space" in name_low:
            return "coworking_space"
        if tag_low == "photographer" or "foto" in name_low or "photo" in name_low:
            return "studio_foto"
        if tag_low in ("fitness_centre", "sports_centre") or any(
            kw in name_low for kw in ("gym", "fitness", "pilates", "yoga")
        ):
            return "gym_wellness"
        if "board" in name_low or "game" in name_low:
            return "boardgame_lounge"
        return "komunitas_kreatif"

    if cat_low == "fesyen":
        if tag_low == "shoes" or "sepatu" in name_low or "shoes" in name_low:
            return "sepatu_lokal"
        if tag_low in ("second_hand", "charity") or "thrift" in name_low or "preloved" in name_low:
            return "thrifting"
        if any(kw in name_low for kw in ("streetwear", "distro", "apparel", "denim")):
            return "streetwear"
        return "busana_kasual"

    if cat_low == "skincare":
        if tag_low in ("chemist", "perfumery") or any(
            kw in name_low for kw in ("parfum", "perfume", "bodycare", "body ")
        ):
            return "bodycare"
        return "skincare_lokal"

    if cat_low == "fintech":
        if tag_low in ("financial", "insurance", "investment"):
            return "investasi_mikro"
        return "perbankan_lokal"

    if cat_low == "telekomunikasi":
        if tag_low in ("telecommunication", "") and _has_word(
            ("fiber", "wifi", "internet", "isp", "broadband", "net")
        ):
            return "wifi_komunitas"
        return "provider_data"

    if cat_low in ("otomotif", "automotive", "kendaraan", "bengkel"):
        if tag_low in ("car_wash",) or _has_word(
            ("cuci", "car wash", "carwash", "detailing", "coating", "salon mobil")
        ):
            return "cuci_detailing"
        if tag_low in ("car_repair", "motorcycle_repair") or _has_word(
            ("bengkel", "servis", "service", "tune up", "radiator", "modifikasi")
        ):
            return "bengkel_servis"
        if tag_low in ("car_parts", "motorcycle_parts") or _has_word(
            ("sparepart", "spare part", "onderdil", "aksesoris", "variasi", "helm", "ban", "aki", "oli")
        ):
            return "sparepart_otomotif"
        if tag_low in ("car", "motorcycle") or _has_word(
            ("dealer", "showroom", "mobil", "motor", "auto")
        ):
            return "dealer_kendaraan"
        return "otomotif_umum"

    # Fallback aman: jangan lempar kategori asing ke "komunitas_kreatif"
    cat_slug = re.sub(r"[^a-z0-9]+", "_", cat_low).strip("_")
    if not cat_slug or cat_slug in ("umum", "lainnya", "other"):
        return "umum"
    return f"{cat_slug}_umum"

def _osm_tag_priority(category: str, tag: str) -> int:
    """Prioritaskan entitas usaha nyata (mis. bank dibanding ATM pada Fintech)."""
    cat_low = category.strip().lower()
    tag_low = tag.strip().lower()
    if cat_low == "fintech":
        if tag_low == "bank":
            return 0
        if tag_low == "financial":
            return 1
        return 2
    if cat_low == "f&b":
        if tag_low in ("cafe", "coffee", "bakery", "ice_cream"):
            return 0
        if tag_low == "fast_food":
            return 1
        return 2
    return 0


def _build_osm_brand_record(
    point: dict[str, Any], city: str
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Konversi 1 titik OSM menjadi (record ketat public.brands, metadata tambahan API)."""
    osm_type = str(point["osm_type"])
    osm_num = str(point["osm_num"])
    type_char = {"node": "N", "way": "W", "relation": "R"}.get(osm_type, "X")
    brand_code = f"OSM-{type_char}{osm_num}"
    sandbox_email = f"osm-{type_char.lower()}{osm_num}@sponsy-sandbox.local"

    category = _canonical_category(str(point.get("category") or "F&B"))
    name = str(point["name"]).strip()
    tag = str(point.get("tag") or "poi")
    sub_category = _infer_sub_category(category, tag, name)

    profile = SUB_CATEGORY_PROFILES.get(sub_category, DEFAULT_SUB_CATEGORY_PROFILE)
    digest = hashlib.sha256(brand_code.encode("utf-8")).digest()

    b_min_lo, b_min_hi = profile["budget_min_range"]
    b_max_lo, b_max_hi = profile["budget_max_range"]
    budget_min = max(500_000, _det_int(digest, 0, b_min_lo, b_min_hi, step=500_000))
    budget_max = max(budget_min, _det_int(digest, 2, b_max_lo, b_max_hi, step=500_000))

    a_min_lo, a_min_hi = profile["age_min_range"]
    a_max_lo, a_max_hi = profile["age_max_range"]
    target_age_min = max(0, _det_int(digest, 4, a_min_lo, a_min_hi, step=1))
    target_age_max = min(
        100, max(target_age_min, _det_int(digest, 6, a_max_lo, a_max_hi, step=1))
    )

    interest_pool = list(profile["interests"])
    target_interests = interest_pool[:3] if len(interest_pool) >= 3 else interest_pool

    spending_pool = list(profile["spending"])
    if len(spending_pool) == 3 and (digest[8] % 3 == 0):
        target_spending_tiers = ["low", "mid", "high"]
    elif len(spending_pool) >= 2:
        start = digest[8] % (len(spending_pool) - 1)
        target_spending_tiers = spending_pool[start : start + 2]
    else:
        target_spending_tiers = spending_pool

    # Record ketat: HANYA 15 kolom resmi public.brands (02_brands.sql) agar bebas PGRST204
    db_record = {
        "brand_code": brand_code,
        "name": name,
        "category": category,
        "sub_category": sub_category,
        "city": city.strip() or "Semarang",
        "lat": float(point["lat"]),
        "lng": float(point["lng"]),
        "budget_min": int(budget_min),
        "budget_max": int(budget_max),
        "target_age_min": int(target_age_min),
        "target_age_max": int(target_age_max),
        "target_interests": list(target_interests),
        "target_spending_tiers": list(target_spending_tiers),
        "sandbox_email": sandbox_email,
        "is_synthetic": True,
    }
    meta = {
        "osm_id": point["osm_id"],
        "osm_tag": tag,
        "data_origin": "openstreetmap_overpass_simulated_b2b",
    }
    return db_record, meta


def _prepare_osm_brands(
    osm_points: list[dict[str, Any]],
    city: str,
    center_lat: float,
    center_lng: float,
    radius_meters: int,
    per_category_cap: int = MAX_OSM_PER_CATEGORY,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    """Filter, deduplikasi, dan ambil maksimal N tempat OSM bernama terdekat per kategori."""
    radius_km = float(radius_meters) / 1000.0
    by_cat: dict[str, list[tuple[int, float, dict[str, Any]]]] = defaultdict(list)
    seen_name_loc: set[tuple[str, float, float]] = set()

    for pt in osm_points:
        if not _is_real_osm_point(pt):
            continue
        dist_km = haversine_km(center_lat, center_lng, float(pt["lat"]), float(pt["lng"]))
        if dist_km > radius_km:
            continue
        dedup_key = (
            re.sub(r"\s+", " ", pt["name"].strip().lower()),
            round(float(pt["lat"]), 3),
            round(float(pt["lng"]), 3),
        )
        if dedup_key in seen_name_loc:
            continue
        seen_name_loc.add(dedup_key)

        cat = _canonical_category(str(pt.get("category") or "F&B"))
        priority = _osm_tag_priority(cat, str(pt.get("tag") or ""))
        by_cat[cat].append((priority, dist_km, pt))

    db_records: list[dict[str, Any]] = []
    meta_by_code: dict[str, dict[str, Any]] = {}
    for cat in sorted(by_cat.keys()):
        items = sorted(by_cat[cat], key=lambda t: (t[0], t[1], str(t[2]["osm_id"])))
        for _, _, pt in items[:per_category_cap]:
            record, meta = _build_osm_brand_record(pt, city)
            db_records.append(record)
            meta_by_code[record["brand_code"]] = meta

    return db_records, meta_by_code


def _upsert_osm_brands_to_db(db_records: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    """Upsert tempat OSM ke tabel public.brands & kembalikan baris lengkap ber-UUID dari Supabase."""
    if not db_records:
        return None
    try:
        rows = _supabase_request(
            "POST",
            "brands",
            payload=db_records,
            params={"on_conflict": "brand_code"},
            prefer="resolution=merge-duplicates,return=representation",
        )
        if isinstance(rows, list) and rows and all(r.get("id") for r in rows):
            return rows
    except SupabaseError as exc:
        print(
            f"[brand_tool] Peringatan: upsert OSM ke tabel brands gagal ({exc.message}); "
            "fallback ke tabel brands yang tersedia.",
            file=sys.stderr,
        )
    return None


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


def _fetch_brands_from_db(
    allow_local_fallback: bool = True,
) -> tuple[list[dict[str, Any]], str]:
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


def _read_exact_live_geo_cache(cache_key: str) -> dict[str, Any] | None:
    """Ambil snapshot geo_cache yang persis cocok koordinatnya & berasal dari Overpass live."""
    try:
        rows = (
            _supabase_request(
                "GET",
                "geo_cache",
                params={
                    "cache_key": f"eq.{cache_key}",
                    "source": "eq.openstreetmap_overpass",
                    "select": "*",
                    "limit": "1",
                },
            )
            or []
        )
        return rows[0] if rows else None
    except SupabaseError:
        return None


def _read_fallback_geo_cache_from_db(
    cache_key: str, city: str, category: str, radius_meters: int
) -> dict[str, Any] | None:
    try:
        exact_rows = (
            _supabase_request(
                "GET",
                "geo_cache",
                params={"cache_key": f"eq.{cache_key}", "select": "*", "limit": "1"},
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
                key=lambda r: (
                    0 if r.get("source") == "openstreetmap_overpass" else 1,
                    abs(int(r.get("radius_meters") or 0) - int(radius_meters)),
                ),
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
        "city": city.strip() or "Semarang",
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
        pass


def _query_overpass_api(
    lat: float, lng: float, radius_meters: int, category: str
) -> dict[str, Any] | None:
    """Panggil OpenStreetMap Overpass API untuk menarik tempat bernama di sekitar venue."""
    cat_key = category.strip().lower()
    selectors = CATEGORY_TO_OSM_FILTERS.get(
        cat_key, ['nwr["amenity"~"cafe|restaurant"]["name"]']
    )
    selector_block = "\n".join(
        f"  {sel}(around:{int(radius_meters)},{lat:.6f},{lng:.6f});"
        for sel in selectors
    )
    ql = (
        f"[out:json][timeout:{OVERPASS_TIMEOUT_SEC}];\n"
        f"(\n{selector_block}\n);\n"
        f"out center tags {OVERPASS_ELEMENT_LIMIT};"
    )
    body = parse.urlencode({"data": ql}).encode("utf-8")
    urls = [OVERPASS_API_URL]
    if OVERPASS_FALLBACK_URL and OVERPASS_FALLBACK_URL != OVERPASS_API_URL:
        urls.append(OVERPASS_FALLBACK_URL)

    for url in urls:
        req = request.Request(
            url,
            data=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
                "User-Agent": "Sponsy-TechLeague2026/1.0 (hackathon-demo)",
            },
            method="POST",
        )
        try:
            with request.urlopen(req, timeout=OVERPASS_TIMEOUT_SEC + 4) as resp:
                raw = resp.read().decode("utf-8")
                parsed = json.loads(raw)
                if isinstance(parsed, dict) and isinstance(parsed.get("elements"), list):
                    return {"elements": parsed["elements"]}
        except (error.HTTPError, error.URLError, TimeoutError, OSError, json.JSONDecodeError):
            continue
    return None


def _fetch_geo_places(
    city: str,
    lat: float,
    lng: float,
    radius_meters: int,
    categories: list[str],
    prefer_cache: bool = True,
) -> tuple[list[dict[str, Any]], str, list[str]]:
    """Ambil titik lokasi OSM (cache koordinat eksak -> live Overpass -> fallback berlapis)."""
    target_cats = [_canonical_category(c) for c in (categories or ["F&B"]) if c and c.strip()]
    if not target_cats:
        target_cats = ["F&B"]

    dedup_elements: dict[str, dict[str, Any]] = {}
    sources_used: list[str] = []
    cache_keys: list[str] = []

    for cat in target_cats:
        cache_key = _make_cache_key(city, lat, lng, cat, radius_meters)
        cat_slug = cat.strip().lower().replace(" ", "_")
        cache_keys.append(cache_key)
        entry: dict[str, Any] | None = None

        # 1. Cache-first HANYA untuk snapshot Overpass live dengan koordinat eksak
        if prefer_cache:
            db_live_cached = _read_exact_live_geo_cache(cache_key)
            if db_live_cached and isinstance(db_live_cached.get("places_json"), dict):
                entry = db_live_cached
                sources_used.append("openstreetmap_overpass")

        # 2. Panggil OpenStreetMap Overpass API live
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

        # 3. Fallback ke geo_cache Supabase (bila Overpass gagal/timeout/kosong)
        if entry is None:
            db_cached = _read_fallback_geo_cache_from_db(
                cache_key, city, cat, radius_meters
            )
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
            entry_source = str(entry.get("source") or "local_cache_fallback")
            raw_elements = (entry.get("places_json") or {}).get("elements") or []
            for el in raw_elements:
                point = _extract_osm_point(el, default_category=cat, source=entry_source)
                if point and point["osm_id"] not in dedup_elements:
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
# Deteksi Konflik Eksklusivitas & Seleksi Kuota Adil per Kategori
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
            key=lambda b: (
                not bool(b.get("is_previous_sponsor", False)),
                -float(b["fit_score"]),
                float(b["distance_km"]) if b.get("distance_km") is not None else 9999.0,
                str(b["brand_code"]),
            ),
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


def _select_candidates_balanced(
    scored_candidates: list[dict[str, Any]],
    target_categories: list[str],
    limit: int,
) -> list[dict[str, Any]]:
    """Pastikan semua kategori target kebagian slot saat limit dipotong."""
    clean_order = list(
        dict.fromkeys(c.strip().lower() for c in target_categories if c and c.strip())
    )
    if len(scored_candidates) <= limit or len(clean_order) <= 1:
        return scored_candidates[:limit]

    by_cat: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for cand in scored_candidates:
        by_cat[str(cand.get("category") or "").strip().lower()].append(cand)

    quota = max(1, limit // len(clean_order))
    picked: list[dict[str, Any]] = []
    picked_ids: set[str] = set()

    for cat in clean_order:
        for cand in by_cat.get(cat, [])[:quota]:
            if len(picked) >= limit:
                break
            cid = str(cand["id"])
            if cid not in picked_ids:
                picked.append(cand)
                picked_ids.add(cid)

    for cand in scored_candidates:
        if len(picked) >= limit:
            break
        cid = str(cand["id"])
        if cid not in picked_ids:
            picked.append(cand)
            picked_ids.add(cid)

    picked.sort(
        key=lambda b: (
            -float(b["fit_score"]),
            float(b["distance_km"]) if b.get("distance_km") is not None else 9999.0,
            str(b["brand_code"]),
        )
    )
    return picked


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
    persist_osm_to_db: bool = True,
) -> dict[str, Any]:
    """Cari tempat OSM asli (upsert ke Supabase brands) dengan fallback aman ke tabel brands."""
    center_lat, center_lng, coord_source = _resolve_center_coords(
        city, venue_lat, venue_lng
    )
    clean_cats = list(
        dict.fromkeys(_canonical_category(c) for c in (categories or []) if c and c.strip())
    )
    cat_set_lower = {c.lower() for c in clean_cats}

    # 1. Tarik titik tempat dari OpenStreetMap Overpass API / geo_cache koordinat eksak
    osm_points, geo_source, geo_cache_keys = _fetch_geo_places(
        city=city,
        lat=center_lat,
        lng=center_lng,
        radius_meters=radius_meters,
        categories=clean_cats,
        prefer_cache=prefer_cache,
    )
    osm_db_records, osm_meta_by_code = _prepare_osm_brands(
        osm_points=osm_points,
        city=city,
        center_lat=center_lat,
        center_lng=center_lng,
        radius_meters=radius_meters,
        per_category_cap=MAX_OSM_PER_CATEGORY,
    )

    # Bila kategori dilonggarkan (replan terakhir) & kandidat OSM masih kurang, cek kategori lain
    if not strict_category and len(osm_db_records) < max(min_candidates, limit):
        already = {c.lower() for c in clean_cats}
        extra_cats = [c for c in STANDARD_CATEGORY_ORDER if c.lower() not in already]
        for extra_cat in extra_cats:
            if len(osm_db_records) >= max(min_candidates, limit):
                break
            extra_pts, extra_src, extra_keys = _fetch_geo_places(
                city=city,
                lat=center_lat,
                lng=center_lng,
                radius_meters=radius_meters,
                categories=[extra_cat],
                prefer_cache=prefer_cache,
            )
            geo_cache_keys.extend(extra_keys)
            if extra_src not in geo_source:
                geo_source = (
                    f"{geo_source}+{extra_src}"
                    if geo_source and geo_source != "brand_directory_only"
                    else extra_src
                )
            osm_points.extend(extra_pts)
            extra_recs, extra_meta = _prepare_osm_brands(
                osm_points=extra_pts,
                city=city,
                center_lat=center_lat,
                center_lng=center_lng,
                radius_meters=radius_meters,
                per_category_cap=MAX_OSM_PER_CATEGORY,
            )
            existing_codes = {r["brand_code"] for r in osm_db_records}
            for rec in extra_recs:
                if rec["brand_code"] not in existing_codes:
                    osm_db_records.append(rec)
                    osm_meta_by_code[rec["brand_code"]] = extra_meta[rec["brand_code"]]
                    existing_codes.add(rec["brand_code"])

    # 2. Opsi B: utamakan tempat asli OSM (di-upsert ke `brands` agar UUID & FK aman)
    brands: list[dict[str, Any]] = []
    brands_source = "supabase_brands_empty"
    using_live_osm_brands = False

    if osm_db_records:
        if persist_osm_to_db:
            upserted = _upsert_osm_brands_to_db(osm_db_records)
            if upserted:
                brands = upserted
                brands_source = "supabase_brands"
                using_live_osm_brands = True
        else:
            # Mode pratinjau CLI (--test tanpa --sync-db): jangan ubah Supabase
            brands = [
                {
                    **rec,
                    "id": str(uuid.uuid5(uuid.NAMESPACE_DNS, f"sponsy.{rec['brand_code']}")),
                }
                for rec in osm_db_records
            ]
            brands_source = "osm_preview_no_db"
            using_live_osm_brands = True

    # 3. Fallback ke isi tabel `brands` Supabase (bila Overpass mati/kosong atau upsert gagal)
    if not brands:
        brands, brands_source = _fetch_brands_from_db(
            allow_local_fallback=allow_local_fallback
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

        brand_code = str(row.get("brand_code") or "")
        meta = osm_meta_by_code.get(brand_code)
        if using_live_osm_brands and meta:
            osm_verified = True
            data_origin = meta["data_origin"]
            osm_id = meta["osm_id"]
            osm_tag = meta["osm_tag"]
        else:
            clean_name = _clean_brand_name(str(row.get("name") or ""))
            osm_verified = any(
                (clean_name and clean_name in p["name"].lower())
                or haversine_km(float(b_lat), float(b_lng), p["lat"], p["lng"]) <= 0.3
                for p in osm_points
            )
            data_origin = (
                "osm_cached_brand_fallback"
                if brand_code.startswith("OSM-")
                else "seed_synthetic_fallback"
            )
            osm_id = None
            osm_tag = None

        scored_candidates.append(
            {
                "id": str(row.get("id")),
                "brand_code": brand_code,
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
                "data_origin": data_origin,
                "osm_id": osm_id,
                "osm_tag": osm_tag,
                "fit_score": fit_score,
                "score_breakdown": breakdown,
                "osm_verified": osm_verified,
            }
        )

    scored_candidates.sort(
        key=lambda b: (-float(b["fit_score"]), float(b["distance_km"]), str(b["brand_code"]))
    )
    selected = _select_candidates_balanced(scored_candidates, clean_cats, limit)
    conflict_groups = detect_conflict_groups(selected)

    needs_replan = len(selected) < min_candidates and radius_meters < 25000
    suggested_radius = min(25000, radius_meters * 2) if needs_replan else radius_meters

    named_osm_sample = [pt for pt in osm_points if _is_real_osm_point(pt)]
    sample_out = [
        {
            "osm_id": p["osm_id"],
            "name": p["name"],
            "lat": p["lat"],
            "lng": p["lng"],
            "tag": p["tag"],
            "category": p["category"],
        }
        for p in (named_osm_sample or osm_points)[:10]
    ]

    return {
        "city": city,
        "center_coords": {"lat": center_lat, "lng": center_lng, "source": coord_source},
        "radius_meters": int(radius_meters),
        "categories": clean_cats,
        "brands_source": brands_source,
        "geo_source": geo_source,
        "geo_cache_keys": list(dict.fromkeys(geo_cache_keys)),
        "osm_places_count": len(named_osm_sample) if using_live_osm_brands else len(osm_points),
        "osm_places_sample": sample_out,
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
        description="Prioritaskan geo_cache koordinat eksak sebelum memanggil Overpass API live.",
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

    event: dict[str, Any] | None = None
    try:
        event = _fetch_event(event_id)
    except SupabaseError:
        event = None

    saved_candidates = run.get("candidate_brands")
    saved_conflicts = run.get("conflict_groups") or []
    if not refresh and isinstance(saved_candidates, list) and saved_candidates:
        city = str((event or {}).get("city") or "Semarang")
        center_lat, center_lng, coord_source = _resolve_center_coords(
            city=city,
            venue_lat=(event or {}).get("venue_lat"),
            venue_lng=(event or {}).get("venue_lng"),
        )
        return {
            "run_id": valid_run_id,
            "event_id": event_id,
            "city": city,
            "venue_name": (event or {}).get("venue_name"),
            "center_coords": {
                "lat": center_lat,
                "lng": center_lng,
                "source": coord_source,
            },
            "status": run.get("status"),
            "replan_count": replan_count,
            "radius_meters": effective_radius,
            "geo_source": run.get("geo_source"),
            "source": "agent_runs_snapshot",
            "total_matched": len(saved_candidates),
            "candidate_brands": saved_candidates,
            "conflict_groups": saved_conflicts,
        }

    if not event:
        raise HTTPException(
            status_code=404,
            detail=f"Acara {event_id} untuk run {valid_run_id} tidak ditemukan.",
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
        persist_osm_to_db=True,
    )

    return {
        "run_id": valid_run_id,
        "event_id": event_id,
        "venue_name": event.get("venue_name"),
        "status": run.get("status"),
        "replan_count": replan_count,
        "source": "live_computed",
        **result,
    }

# ---------------------------------------------------------------------
# Sponsor Tahun Sebelumnya: Geocoding Nominatim & Pencocokan 3 Lapis
# ---------------------------------------------------------------------
NOMINATIM_SEARCH_URL = os.getenv(
    "NOMINATIM_SEARCH_URL", "https://nominatim.openstreetmap.org/search"
).strip()
MAX_NOMINATIM_CALLS_PER_RUN = 12
PREVIOUS_SPONSOR_SCORE_BONUS = 12.0
_EXCLUDED_ADMIN_ADDRESSTYPES = {
    "city", "town", "village", "suburb", "county", "state",
    "country", "municipality", "administrative", "province",
}


def _normalize_brand_name(name: str) -> str:
    text = name.lower().replace("(sintetis)", " ")
    text = re.sub(r"^(?:pt\.?|cv\.?|tbk\.?|ud\.?)\s+", "", text.strip())
    text = re.sub(r"\s+(?:tbk\.?|indonesia|cabang.*|branch.*)$", "", text)
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _brand_names_match(name_a: str, name_b: str) -> float:
    na = _normalize_brand_name(name_a)
    nb = _normalize_brand_name(name_b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    # Cegah cocok palsu dari substring terlalu pendek (mis. "ko" di "kopi")
    if min(len(na), len(nb)) >= 4 and (na in nb or nb in na):
        tokens_a = set(na.split())
        tokens_b = set(nb.split())
        if tokens_a <= tokens_b or tokens_b <= tokens_a:
            return 0.92
    return difflib.SequenceMatcher(None, na, nb).ratio()


def _is_not_null_coord_error(exc: SupabaseError) -> bool:
    msg = exc.message.lower()
    is_not_null = "23502" in msg or "not-null" in msg or "not null" in msg
    return is_not_null and ("lat" in msg or "lng" in msg)


def _read_exact_geo_cache_any(cache_key: str) -> dict[str, Any] | None:
    try:
        rows = (
            _supabase_request(
                "GET",
                "geo_cache",
                params={"cache_key": f"eq.{cache_key}", "select": "*", "limit": "1"},
            )
            or []
        )
        return rows[0] if rows else None
    except SupabaseError:
        return None


def _query_nominatim_candidates(
    query: str,
    city: str,
    center_lat: float,
    center_lng: float,
) -> list[dict[str, Any]] | None:
    """Cari koordinat OSM lewat Nominatim dengan cache geo_cache; None berarti gagal jaringan."""
    city_slug = re.sub(r"[^a-z0-9]+", "_", city.strip().lower()).strip("_") or "unknown"
    q_hash = hashlib.sha256(query.strip().lower().encode("utf-8")).hexdigest()[:12]
    cache_key = f"nom:{city_slug}:{q_hash}"

    cached = _read_exact_geo_cache_any(cache_key)
    if cached and isinstance(cached.get("places_json"), dict):
        return cached["places_json"].get("results") or []

    params = parse.urlencode({
        "format": "jsonv2",
        "limit": 5,
        "addressdetails": 1,
        "countrycodes": "id",
        "q": query,
    })
    req = request.Request(
        f"{NOMINATIM_SEARCH_URL}?{params}",
        headers={
            "User-Agent": "Sponsy-TechLeague2026/1.0 (sponsorship-matching)",
            "Accept-Language": "id,en",
        },
        method="GET",
    )
    try:
        with request.urlopen(req, timeout=8) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
    except (error.HTTPError, error.URLError, TimeoutError, OSError, json.JSONDecodeError):
        return None

    if not isinstance(raw, list):
        return None

    cleaned: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        # Tolak batas kota/provinsi agar tidak salah pin di titik tengah kota
        if str(item.get("class") or "").lower() == "boundary":
            continue
        if str(item.get("addresstype") or "").lower() in _EXCLUDED_ADMIN_ADDRESSTYPES:
            continue
        try:
            lat_f = float(item["lat"])
            lng_f = float(item["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        dist_km = haversine_km(center_lat, center_lng, lat_f, lng_f)
        if dist_km > 60.0:
            continue
        cleaned.append({
            "name": str(item.get("name") or "").strip(),
            "display_name": str(item.get("display_name") or "").strip(),
            "lat": lat_f,
            "lng": lng_f,
            "distance_km": round(dist_km, 2),
        })

    _save_geo_cache_to_db(
        cache_key=cache_key,
        city=city,
        radius_meters=60000,
        category_tag="nominatim_lookup",
        places_json={"results": cleaned, "query": query},
        source="openstreetmap_nominatim",
    )
    return cleaned


def _build_prev_db_record(
    sponsor: dict[str, Any],
    city: str,
    lat: float | None,
    lng: float | None,
) -> tuple[dict[str, Any], str]:
    """Bangun record ketat 15 kolom public.brands untuk sponsor tahun sebelumnya (prefix PREV-)."""
    name = str(sponsor.get("name") or "").strip()[:120]
    address_hint = str(sponsor.get("address_hint") or "").strip()
    norm_key = f"{_normalize_brand_name(name)}|{address_hint.lower()}|{city.strip().lower()}"
    digest = hashlib.sha256(norm_key.encode("utf-8")).digest()
    code_hex = digest.hex()[:8].upper()
    brand_code = f"PREV-{code_hex}"

    raw_cat = str(sponsor.get("category") or "").strip()
    category = _canonical_category(raw_cat) if raw_cat else "F&B"

    # Hormati sub_category eksplisit jika tersedia di input; selain itu infer seperti biasa
    raw_sub_cat = str(sponsor.get("sub_category") or "").strip().lower()
    sub_category = (
        re.sub(r"[^a-z0-9]+", "_", raw_sub_cat).strip("_")
        if raw_sub_cat
        else _infer_sub_category(category, "", name)
    )
    profile = SUB_CATEGORY_PROFILES.get(sub_category, DEFAULT_SUB_CATEGORY_PROFILE)

    hist_amount = sponsor.get("historical_amount")
    if (
        isinstance(hist_amount, (int, float))
        and not isinstance(hist_amount, bool)
        and hist_amount > 0
    ):
        budget_min = max(500_000, int(round(hist_amount * 0.8)))
        budget_max = max(budget_min, int(round(hist_amount * 1.25)))
    else:
        b_min_lo, b_min_hi = profile["budget_min_range"]
        b_max_lo, b_max_hi = profile["budget_max_range"]
        budget_min = max(500_000, _det_int(digest, 0, b_min_lo, b_min_hi, step=500_000))
        budget_max = max(budget_min, _det_int(digest, 2, b_max_lo, b_max_hi, step=500_000))

    a_min_lo, a_min_hi = profile["age_min_range"]
    a_max_lo, a_max_hi = profile["age_max_range"]
    target_age_min = max(0, _det_int(digest, 4, a_min_lo, a_min_hi, step=1))
    target_age_max = min(
        100, max(target_age_min, _det_int(digest, 6, a_max_lo, a_max_hi, step=1))
    )

    email_pic = str(sponsor.get("email_pic") or "").strip()
    sandbox_email = (
        email_pic
        if "@" in email_pic
        else f"prev-{code_hex.lower()}@sponsy-sandbox.local"
    )

    # Simpan lat/lng hanya jika keduanya valid (hindari pasangan setengah NULL)
    has_coords = (
        isinstance(lat, (int, float))
        and not isinstance(lat, bool)
        and isinstance(lng, (int, float))
        and not isinstance(lng, bool)
    )

    db_record = {
        "brand_code": brand_code,
        "name": name,
        "category": category,
        "sub_category": sub_category,
        "city": city.strip() or "Semarang",
        "lat": float(lat) if has_coords else None,
        "lng": float(lng) if has_coords else None,
        "budget_min": int(budget_min),
        "budget_max": int(budget_max),
        "target_age_min": int(target_age_min),
        "target_age_max": int(target_age_max),
        "target_interests": list(profile["interests"][:3]),
        "target_spending_tiers": list(profile["spending"][:2]),
        "sandbox_email": sandbox_email,
        "is_synthetic": False,
    }
    return db_record, brand_code


def _upsert_prev_brand_to_db(
    db_record: dict[str, Any], fallback_lat: float, fallback_lng: float
) -> dict[str, Any]:
    """Upsert PREV-... ke public.brands; cegah timpa koordinat asli & bocor fallback 0 km."""
    is_missing_coord = db_record.get("lat") is None or db_record.get("lng") is None

    # Jika run ini tanpa koordinat, jangan timpa lat/lng lama yang mungkin sudah valid di DB
    if is_missing_coord:
        try:
            existing_rows = (
                _supabase_request(
                    "GET",
                    "brands",
                    params={
                        "brand_code": f"eq.{db_record['brand_code']}",
                        "select": "id",
                        "limit": "1",
                    },
                )
                or []
            )
            if existing_rows and existing_rows[0].get("id"):
                existing_id = existing_rows[0]["id"]
                patch_record = {
                    k: v
                    for k, v in db_record.items()
                    if k not in ("brand_code", "lat", "lng")
                }
                patched_rows = _supabase_request(
                    "PATCH",
                    "brands",
                    payload=patch_record,
                    params={"id": f"eq.{existing_id}"},
                    prefer="return=representation",
                )
                if patched_rows and patched_rows[0].get("id"):
                    return {**patched_rows[0], "lat": None, "lng": None}
        except SupabaseError:
            pass

    try:
        rows = _supabase_request(
            "POST",
            "brands",
            payload=[db_record],
            params={"on_conflict": "brand_code"},
            prefer="resolution=merge-duplicates,return=representation",
        )
        if rows and rows[0].get("id"):
            return (
                {**rows[0], "lat": None, "lng": None} if is_missing_coord else rows[0]
            )
    except SupabaseError as exc:
        if is_missing_coord and _is_not_null_coord_error(exc):
            safe_record = {**db_record, "lat": fallback_lat, "lng": fallback_lng}
            rows = _supabase_request(
                "POST",
                "brands",
                payload=[safe_record],
                params={"on_conflict": "brand_code"},
                prefer="resolution=merge-duplicates,return=representation",
            )
            if rows and rows[0].get("id"):
                return {**rows[0], "lat": None, "lng": None}
        raise
    raise RuntimeError(
        f"Upsert sponsor lama '{db_record['name']}' tidak mengembalikan UUID."
    )


def _apply_prev_sponsor_overlay(
    cand: dict[str, Any],
    sponsor: dict[str, Any],
    match_layer: str,
    has_location: bool,
    valuation_result: dict[str, Any] | None,
    matched_address: str | None = None,
) -> dict[str, Any]:
    out = dict(cand)
    out["is_previous_sponsor"] = True
    out["source_type"] = "previous_sponsor"
    out["match_layer"] = match_layer
    out["has_location"] = has_location
    out["historical_amount"] = sponsor.get("historical_amount")
    out["historical_tier"] = sponsor.get("historical_tier")
    out["historical_notes"] = sponsor.get("notes")
    out["address_hint"] = sponsor.get("address_hint")
    if matched_address:
        out["matched_address"] = matched_address

    email_pic = str(sponsor.get("email_pic") or "").strip()
    if "@" in email_pic:
        out["sandbox_email"] = email_pic

    hist_amount = sponsor.get("historical_amount")
    if isinstance(hist_amount, (int, float)) and hist_amount > int(out.get("budget_max") or 0):
        out["budget_max"] = int(round(hist_amount * 1.2))
        b_fit, m_tier = _evaluate_budget_fit(
            int(out.get("budget_min") or 0), out["budget_max"], valuation_result
        )
        out["budget_fit"] = b_fit
        out["matched_tier"] = m_tier

    breakdown = dict(out.get("score_breakdown") or {})
    if "previous_sponsor_bonus" not in breakdown:
        breakdown["previous_sponsor_bonus"] = PREVIOUS_SPONSOR_SCORE_BONUS
        out["score_breakdown"] = breakdown
        out["fit_score"] = round(
            min(100.0, float(out.get("fit_score") or 0.0) + PREVIOUS_SPONSOR_SCORE_BONUS), 1
        )
    if not has_location:
        out["lat"] = None
        out["lng"] = None
        out["distance_km"] = None
        out["osm_verified"] = False
    return out


def _build_candidate_from_row(
    row: dict[str, Any],
    center_lat: float,
    center_lng: float,
    audience_summary: dict[str, Any] | None,
    valuation_result: dict[str, Any] | None,
    target_categories: list[str],
    radius_meters: int,
    has_location: bool,
    data_origin: str,
) -> dict[str, Any]:
    effective_has_location = bool(
        has_location and row.get("lat") is not None and row.get("lng") is not None
    )

    if effective_has_location:
        lat_out: float | None = float(row["lat"])
        lng_out: float | None = float(row["lng"])
        dist_km: float | None = round(
            haversine_km(center_lat, center_lng, lat_out, lng_out), 2
        )
        score_dist = dist_km
    else:
        lat_out, lng_out, dist_km = None, None, None
        score_dist = radius_meters / 1000.0

    fit_score, breakdown = calculate_fit_score(
        brand=row,
        audience_summary=audience_summary,
        target_categories=target_categories,
        distance_km=score_dist,
        radius_meters=radius_meters,
    )
    if not effective_has_location:
        # Nilai jarak netral untuk brand online/tanpa alamat fisik
        old_d = breakdown.get("distance", 10.0)
        breakdown["distance"] = 7.5
        fit_score = round(min(100.0, max(0.0, fit_score - old_d + 7.5)), 1)

    budget_min = int(row.get("budget_min") or 0)
    budget_max = int(row.get("budget_max") or 0)
    budget_fit, matched_tier = _evaluate_budget_fit(
        budget_min, budget_max, valuation_result
    )

    return {
        "id": str(row["id"]),
        "brand_code": str(row.get("brand_code") or ""),
        "name": str(row.get("name") or ""),
        "category": str(row.get("category") or "F&B"),
        "sub_category": str(row.get("sub_category") or ""),
        "city": str(row.get("city") or ""),
        "lat": lat_out,
        "lng": lng_out,
        "distance_km": dist_km,
        "budget_min": budget_min,
        "budget_max": budget_max,
        "budget_fit": budget_fit,
        "matched_tier": matched_tier,
        "target_age_min": int(row.get("target_age_min") or 0),
        "target_age_max": int(row.get("target_age_max") or 100),
        "target_interests": _parse_json_list(row.get("target_interests")),
        "target_spending_tiers": _parse_json_list(row.get("target_spending_tiers")),
        "sandbox_email": str(row.get("sandbox_email") or ""),
        "is_synthetic": bool(row.get("is_synthetic", False)),
        "data_origin": data_origin,
        "osm_id": None,
        "osm_tag": None,
        "fit_score": fit_score,
        "score_breakdown": breakdown,
        "has_location": effective_has_location,
        "osm_verified": effective_has_location,
    }


def merge_previous_sponsors_into_candidates(
    candidates: list[dict[str, Any]],
    previous_sponsors: list[dict[str, Any]],
    city: str,
    venue_lat: float | None,
    venue_lng: float | None,
    audience_summary: dict[str, Any] | None,
    valuation_result: dict[str, Any] | None,
    target_categories: list[str],
    radius_meters: int,
    resolved_cache: dict[str, dict[str, Any]] | None = None,
    max_nominatim_calls: int = MAX_NOMINATIM_CALLS_PER_RUN,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    """Pencocokan 3 lapis: (1) Merge OSM sekitar venue, (2) public.brands, (3) Nominatim."""
    working = [
        {**c, "is_previous_sponsor": bool(c.get("is_previous_sponsor", False)), "has_location": c.get("lat") is not None and c.get("lng") is not None}
        for c in candidates
    ]
    if not previous_sponsors:
        return working, detect_conflict_groups(working), []

    center_lat, center_lng, _ = _resolve_center_coords(city, venue_lat, venue_lng)
    cache = resolved_cache if resolved_cache is not None else {}
    notes: list[str] = []
    nominatim_calls = 0
    db_brands_rows: list[dict[str, Any]] | None = None

    def _get_db_brands() -> list[dict[str, Any]]:
        nonlocal db_brands_rows
        if db_brands_rows is None:
            try:
                rows, _ = _fetch_brands_from_db(allow_local_fallback=False)
                # Abaikan baris PREV- lama agar fallback venue coords tidak dianggap alamat asli
                db_brands_rows = [
                    r for r in rows
                    if not str(r.get("brand_code") or "").startswith("PREV-")
                    and r.get("lat") is not None and r.get("lng") is not None
                ]
            except SupabaseError:
                db_brands_rows = []
        return db_brands_rows

    def _attach_or_merge_candidate(cand_to_add: dict[str, Any], sp: dict[str, Any], layer: str, has_loc: bool, addr: str | None = None) -> None:
        cid = str(cand_to_add["id"])
        for idx, existing in enumerate(working):
            if str(existing["id"]) == cid:
                working[idx] = _apply_prev_sponsor_overlay(existing, sp, layer, has_loc, valuation_result, addr)
                return
        working.append(_apply_prev_sponsor_overlay(cand_to_add, sp, layer, has_loc, valuation_result, addr))

    for sp in previous_sponsors:
        if not sp.get("selected", True):
            continue
        sp_name = str(sp.get("name") or "").strip()
        if not sp_name:
            continue
        address_hint = str(sp.get("address_hint") or "").strip()
        sp_key = f"{_normalize_brand_name(sp_name)}|{address_hint.lower()}"

        # Pakai hasil iterasi replan sebelumnya agar tidak memanggil Nominatim ulang
        if sp_key in cache:
            cached_info = cache[sp_key]
            _attach_or_merge_candidate(
                cached_info["candidate"], sp, cached_info["layer"],
                cached_info["has_location"], cached_info.get("matched_address"),
            )
            continue

        # --- LAPIS 1: Cocokkan langsung ke kandidat OSM sekitar venue (tanpa duplikat pin) ---
        if not address_hint:
            osm_hits = [
                (idx, _brand_names_match(sp_name, str(c.get("name") or "")))
                for idx, c in enumerate(working)
                if not c.get("is_previous_sponsor") and c.get("lat") is not None
            ]
            osm_hits = [(idx, sc) for idx, sc in osm_hits if sc >= 0.88]
            if len(osm_hits) == 1:
                idx = osm_hits[0][0]
                working[idx] = _apply_prev_sponsor_overlay(
                    working[idx], sp, "layer1_osm_merge", True, valuation_result
                )
                cache[sp_key] = {"candidate": working[idx], "layer": "layer1_osm_merge", "has_location": True}
                notes.append(f"{sp_name}: digabung ke pin OSM '{working[idx]['name']}'")
                continue

        # --- LAPIS 2: Cocokkan ke tabel public.brands (bila unik di kota yang sama) ---
        city_low = city.strip().lower()
        db_hits = [
            row for row in _get_db_brands()
            if _brand_names_match(sp_name, str(row.get("name") or "")) >= 0.90
            and (not row.get("city") or city_low in str(row.get("city") or "").lower() or str(row.get("city") or "").lower() in city_low)
        ]
        if len(db_hits) == 1 and not address_hint:
            matched_row = db_hits[0]
            cand = _build_candidate_from_row(
                matched_row, center_lat, center_lng, audience_summary,
                valuation_result, target_categories, radius_meters,
                has_location=True, data_origin="previous_sponsor_brands_db",
            )
            _attach_or_merge_candidate(cand, sp, "layer2_brands_db", True)
            cache[sp_key] = {"candidate": cand, "layer": "layer2_brands_db", "has_location": True}
            notes.append(f"{sp_name}: cocok dengan tabel brands ('{matched_row['brand_code']}')")
            continue

        # --- LAPIS 3: Geocode Nominatim (jika ada alamat atau tunggal di kota acara) ---
        matched_lat: float | None = None
        matched_lng: float | None = None
        matched_addr: str | None = None
        layer_label = "manual_no_location"

        if nominatim_calls < max_nominatim_calls:
            query = f"{sp_name} {address_hint}" if address_hint else f"{sp_name} {city}"
            if address_hint and city_low not in address_hint.lower():
                query = f"{query} {city}"

            # Jeda hanya bila benar-benar panggil jaringan (cache tidak perlu sleep)
            city_slug = re.sub(r"[^a-z0-9]+", "_", city_low).strip("_") or "unknown"
            q_hash = hashlib.sha256(query.strip().lower().encode("utf-8")).hexdigest()[:12]
            is_cached = _read_exact_geo_cache_any(f"nom:{city_slug}:{q_hash}") is not None
            if not is_cached and nominatim_calls > 0:
                time.sleep(1.05)
            if not is_cached:
                nominatim_calls += 1

            nom_results = _query_nominatim_candidates(query, city, center_lat, center_lng)
            if nom_results:
                name_filtered = [
                    r for r in nom_results
                    if _brand_names_match(sp_name, r["name"]) >= 0.75
                    or _normalize_brand_name(sp_name) in _normalize_brand_name(r["display_name"])
                ]
                chosen = None
                if address_hint:
                    chosen = name_filtered[0] if name_filtered else nom_results[0]
                elif len(name_filtered) == 1:
                    chosen = name_filtered[0]
                elif len(name_filtered) > 1:
                    layer_label = "no_location_ambiguous"

                if chosen:
                    matched_lat = chosen["lat"]
                    matched_lng = chosen["lng"]
                    matched_addr = chosen["display_name"]
                    layer_label = "layer3_nominatim"
            elif nom_results == []:
                layer_label = "no_location_not_found"

        # Jika koordinat Nominatim berjarak <= 250 m dari pin OSM bernama mirip, gabung saja (tanpa duplikat)
        if matched_lat is not None and matched_lng is not None:
            near_osm_idx = next(
                (
                    idx for idx, c in enumerate(working)
                    if not c.get("is_previous_sponsor")
                    and c.get("lat") is not None and c.get("lng") is not None
                    and _brand_names_match(sp_name, str(c.get("name") or "")) >= 0.80
                    and haversine_km(matched_lat, matched_lng, float(c["lat"]), float(c["lng"])) <= 0.25
                ),
                None,
            )
            if near_osm_idx is not None:
                working[near_osm_idx] = _apply_prev_sponsor_overlay(
                    working[near_osm_idx], sp, "layer1_osm_merge", True, valuation_result, matched_addr
                )
                cache[sp_key] = {
                    "candidate": working[near_osm_idx],
                    "layer": "layer1_osm_merge",
                    "has_location": True,
                    "matched_address": matched_addr,
                }
                notes.append(f"{sp_name}: alamat cocok & digabung ke pin OSM '{working[near_osm_idx]['name']}'")
                continue

        # Simpan/upsert PREV-... ke Supabase agar UUID & foreign key Tahap 4 sah
        has_loc = matched_lat is not None and matched_lng is not None
        db_record, _ = _build_prev_db_record(sp, city, matched_lat, matched_lng)
        saved_row = _upsert_prev_brand_to_db(db_record, center_lat, center_lng)
        if has_loc:
            saved_row = {**saved_row, "lat": matched_lat, "lng": matched_lng}
        cand = _build_candidate_from_row(
            saved_row, center_lat, center_lng, audience_summary,
            valuation_result, target_categories, radius_meters,
            has_location=has_loc,
            data_origin="previous_sponsor_geocoded" if has_loc else "previous_sponsor_manual",
        )
        _attach_or_merge_candidate(cand, sp, layer_label, has_loc, matched_addr)
        cache[sp_key] = {
            "candidate": cand,
            "layer": layer_label,
            "has_location": has_loc,
            "matched_address": matched_addr,
        }
        status_txt = "terpetakan via Nominatim" if has_loc else f"tanpa pin peta ({layer_label})"
        notes.append(f"{sp_name}: {status_txt}")

    working.sort(
        key=lambda b: (
            not bool(b.get("is_previous_sponsor", False)),
            -float(b["fit_score"]),
            float(b["distance_km"]) if b.get("distance_km") is not None else 9999.0,
            str(b["brand_code"]),
        )
    )
    return working, detect_conflict_groups(working), notes


# ---------------------------------------------------------------------
# Uji Mandiri CLI
# ---------------------------------------------------------------------
def _run_cli_test(
    city: str,
    radius_meters: int,
    categories: list[str],
    live_overpass: bool,
    venue_lat: float | None,
    venue_lng: float | None,
    sync_db: bool,
) -> None:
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
        city=city,
        categories=categories,
        radius_meters=radius_meters,
        venue_lat=venue_lat,
        venue_lng=venue_lng,
        audience_summary=sample_audience_summary,
        valuation_result=sample_valuation,
        prefer_cache=not live_overpass,
        limit=15,
        persist_osm_to_db=sync_db,
    )

    print(f"Kota / Pusat    : {res['city']} -> {res['center_coords']}")
    print(f"Sumber merek    : {res['brands_source']} (sync_db={sync_db})")
    print(f"Sumber geo/OSM  : {res['geo_source']} (key: {res['geo_cache_keys']})")
    print(f"Titik OSM       : {res['osm_places_count']} titik bernama")
    print(f"Radius / Kat    : {res['radius_meters']} m | {res['categories']}")
    print(
        f"Cocok / Total   : {res['total_matched']} / {res['total_available_in_radius']} "
        f"| needs_replan={res['needs_replan']} (saran radius={res['suggested_radius_meters']} m)"
    )
    print("\nTop Kandidat:")
    for b in res["candidate_brands"][:10]:
        flag = f" [KONFLIK: {','.join(b['conflict_with_codes'])}]" if b["has_conflict"] else ""
        print(
            f"- {b['brand_code']} {b['name']} | {b['category']}/{b['sub_category']} "
            f"| {b['distance_km']} km | fit={b['fit_score']} "
            f"| budget={b['budget_fit']} ({b['matched_tier']}) | {b['data_origin']}{flag}"
        )
    print(f"\nGrup Konflik ({len(res['conflict_groups'])}):")
    for g in res["conflict_groups"]:
        print(
            f"- {g['sub_category']} ({g['brand_count']} merek): "
            f"{', '.join(g['brand_codes'])} -> rekomendasi: {g['recommended_brand_name']}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Uji mandiri Tool 3 Sponsy (Opsi B)")
    parser.add_argument("--test", action="store_true", help="Jalankan simulasi CLI.")
    parser.add_argument("--city", type=str, default="Semarang", help="Nama kota (default Semarang).")
    parser.add_argument("--lat", type=float, default=None, help="Opsional: venue_lat eksplisit.")
    parser.add_argument("--lng", type=float, default=None, help="Opsional: venue_lng eksplisit.")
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
        help="Paksa panggil OpenStreetMap Overpass API langsung.",
    )
    parser.add_argument(
        "--sync-db",
        action="store_true",
        help="Ikut upsert kandidat OSM ke tabel public.brands Supabase.",
    )
    args = parser.parse_args()

    if args.test:
        cats = [c.strip() for c in args.categories.split(",") if c.strip()]
        _run_cli_test(
            city=args.city,
            radius_meters=args.radius,
            categories=cats,
            live_overpass=args.live_overpass,
            venue_lat=args.lat,
            venue_lng=args.lng,
            sync_db=args.sync_db,
        )
    else:
        parser.print_help()


if __name__ == "__main__":
    main()