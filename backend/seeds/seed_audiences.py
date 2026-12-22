"""Seeder data sintetis Anggota 1 (Modul Audiens & Valuasi) untuk Sponsy.

Mengisi:
1. pricing_rules : acuan tarif CPM/CPA per kategori industri
2. events        : 1 acara demo (Festival Musik Indie Semarang)
3. audiences     : 1.500 profil audiens sintetis terklaster (tanpa PII)

Cara pakai:
- Uji tanpa kirim ke Supabase : python backend/seeds/seed_audiences.py --dry-run
- Ekspor juga ke CSV lokal    : python backend/seeds/seed_audiences.py --dry-run --export-csv
- Kirim ke Supabase           : python backend/seeds/seed_audiences.py
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import random
from collections import Counter
from pathlib import Path
from typing import Any
from urllib import error, parse, request

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")

TOTAL_AUDIENCES = 1500
RANDOM_SEED = 2026

DEMO_EVENT: dict[str, Any] = {
    "title": "Festival Musik Indie Semarang",
    "event_type": "Festival Musik / Kreatif",
    "city": "Semarang",
    "venue_name": "Kawasan Simpang Lima Semarang",
    "venue_lat": -6.9932,
    "venue_lng": 110.4203,
    "capacity": 1500,
    "target_fund": 25_000_000,
    "target_categories": ["F&B", "Gaya Hidup"],
    "event_date": "2027-02-20",
    "is_demo": True,
}

PRICING_RULES: list[dict[str, Any]] = [
    {
        "category": "F&B",
        "base_cpm": 50_000,
        "base_cpa": 10_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    {
        "category": "Gaya Hidup",
        "base_cpm": 55_000,
        "base_cpa": 12_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    {
        "category": "Fesyen",
        "base_cpm": 50_000,
        "base_cpa": 11_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    {
        "category": "Skincare",
        "base_cpm": 60_000,
        "base_cpa": 15_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    {
        "category": "Fintech",
        "base_cpm": 70_000,
        "base_cpa": 20_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    {
        "category": "Telekomunikasi",
        "base_cpm": 65_000,
        "base_cpa": 15_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
    {
        "category": "Default",
        "base_cpm": 50_000,
        "base_cpa": 10_000,
        "min_floor_ratio": 0.90,
        "max_cap_ratio": 1.15,
        "exclusivity_multiplier": 1.25,
    },
]

# Total kuota kota = 1.500 baris (dominan Semarang: 78,4%)
CITY_QUOTAS: list[tuple[str, int]] = [
    ("Semarang", 1176),
    ("Ungaran", 84),
    ("Salatiga", 72),
    ("Kendal", 60),
    ("Demak", 48),
    ("Kudus", 30),
    ("Solo", 18),
    ("Yogyakarta", 12),
]

OCCUPATIONS_BY_BUCKET: dict[str, list[str]] = {
    "17-20": ["Mahasiswa", "Pelajar SMA/SMK", "Freelancer Muda"],
    "21-25": [
        "Mahasiswa Akhir",
        "Pekerja Muda",
        "Fresh Graduate",
        "Content Creator",
        "Desainer Grafis",
        "Barista",
    ],
    "26-35": [
        "Karyawan Swasta",
        "Wirausaha",
        "Desainer Kreatif",
        "Akademisi",
        "Manajer Proyek",
    ],
}

SPENDING_WEIGHTS_BY_BUCKET: dict[str, list[float]] = {
    "17-20": [0.45, 0.48, 0.07],  # low, mid, high
    "21-25": [0.14, 0.63, 0.23],
    "26-35": [0.05, 0.57, 0.38],
}

TICKET_BY_SPENDING: dict[str, tuple[list[str], list[float]]] = {
    "low": (["Early Bird", "Presale 1", "Reguler"], [0.55, 0.35, 0.10]),
    "mid": (["Early Bird", "Presale 1", "Reguler", "VIP"], [0.15, 0.40, 0.40, 0.05]),
    "high": (["Presale 1", "Reguler", "VIP"], [0.10, 0.45, 0.45]),
}


def _age_bucket(age: int) -> str:
    if age <= 20:
        return "17-20"
    if age <= 25:
        return "21-25"
    return "26-35"


def generate_audiences(
    total: int = TOTAL_AUDIENCES, seed: int = RANDOM_SEED
) -> list[dict[str, Any]]:
    """Hasilkan profil audiens sintetis terklaster (selaras dengan contracts.md)."""
    rng = random.Random(seed)

    # Kuota kelompok usia sesuai contracts.md: 17-20 (25%), 21-25 (55%), 26-35 (20%)
    n_17_20 = round(total * 0.25)
    n_21_25 = round(total * 0.55)
    n_26_35 = total - n_17_20 - n_21_25

    ages = (
        [rng.randint(17, 20) for _ in range(n_17_20)]
        + [rng.randint(21, 25) for _ in range(n_21_25)]
        + [rng.randint(26, 35) for _ in range(n_26_35)]
    )
    rng.shuffle(ages)

    if total == TOTAL_AUDIENCES:
        cities: list[str] = []
        for city_name, quota in CITY_QUOTAS:
            cities.extend([city_name] * quota)
        rng.shuffle(cities)
    else:
        names = [c[0] for c in CITY_QUOTAS]
        weights = [c[1] for c in CITY_QUOTAS]
        cities = rng.choices(names, weights=weights, k=total)

    rows: list[dict[str, Any]] = []
    for idx in range(total):
        age = ages[idx]
        bucket = _age_bucket(age)
        city = cities[idx]
        occupation = rng.choice(OCCUPATIONS_BY_BUCKET[bucket])
        spending_tier = rng.choices(
            ["low", "mid", "high"],
            weights=SPENDING_WEIGHTS_BY_BUCKET[bucket],
            k=1,
        )[0]
        ticket_choices, ticket_weights = TICKET_BY_SPENDING[spending_tier]
        ticket_tier = rng.choices(ticket_choices, weights=ticket_weights, k=1)[0]

        # Minat terklaster agar sesuai profil festival musik indie & merek lokal
        interests: list[str] = []
        if rng.random() < 0.89:
            interests.append("musik_indie")
        if rng.random() < (0.69 if bucket == "21-25" else 0.56):
            interests.append("kopi")
        if rng.random() < (0.49 if bucket in ("17-20", "21-25") else 0.25):
            interests.append("streetwear")
        if rng.random() < 0.48:
            interests.append("kuliner")
        if rng.random() < (0.37 if spending_tier in ("mid", "high") else 0.20):
            interests.append("skincare")
        if rng.random() < 0.22:
            interests.append("fotografi")
        if rng.random() < 0.18:
            interests.append("tekno_digital")

        if not interests:
            interests.append("musik_indie")

        rows.append(
            {
                "attendee_code": f"AUD-{idx + 1:04d}",
                "age": age,
                "city": city,
                "occupation": occupation,
                "spending_tier": spending_tier,
                "ticket_tier": ticket_tier,
                "interests": interests,
                "is_synthetic": True,
            }
        )

    return rows


def print_summary(rows: list[dict[str, Any]]) -> None:
    total = len(rows)
    age_counter = Counter(_age_bucket(r["age"]) for r in rows)
    city_counter = Counter(r["city"] for r in rows)
    spending_counter = Counter(r["spending_tier"] for r in rows)
    interest_counter: Counter[str] = Counter()
    for r in rows:
        interest_counter.update(r["interests"])

    print(f"Total profil sintetis : {total} baris")
    print("Distribusi usia       :", {k: round(age_counter[k] / total, 3) for k in ("17-20", "21-25", "26-35")})
    print("Top kota              :", [(c, round(n / total * 100, 1)) for c, n in city_counter.most_common(4)])
    print("Rasio daya beli       :", {k: round(spending_counter[k] / total, 3) for k in ("low", "mid", "high")})
    print("Top minat (%)         :", [(k, round(n / total * 100, 1)) for k, n in interest_counter.most_common(5)])


def export_csv(rows: list[dict[str, Any]], output_path: Path) -> None:
    fieldnames = [
        "attendee_code",
        "age",
        "city",
        "occupation",
        "spending_tier",
        "ticket_tier",
        "interests",
        "is_synthetic",
    ]
    with output_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in rows:
            item = dict(r)
            # Pakai pemisah ';' agar aman dibaca Excel & endpoint upload CSV
            item["interests"] = ";".join(r["interests"])
            writer.writerow(item)
    print(f"CSV sampel tersimpan  : {output_path}")


def _supabase_request(
    supabase_url: str,
    api_key: str,
    method: str,
    table_path: str,
    payload: Any = None,
    params: dict[str, str] | None = None,
    prefer: str | None = None,
) -> Any:
    base_url = f"{supabase_url.rstrip('/')}/rest/v1/{table_path.lstrip('/')}"
    if params:
        base_url = f"{base_url}?{parse.urlencode(params)}"

    headers = {
        "apikey": api_key,
        "Content-Type": "application/json",
    }
    # Kunci legacy JWT (eyJ...) butuh Bearer token; kunci baru sb_secret_ cukup apikey
    if not api_key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {api_key}"
    if prefer:
        headers["Prefer"] = prefer

    data = None
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    req = request.Request(base_url, data=data, headers=headers, method=method)
    try:
        with request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else None
    except error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(
            f"Supabase error {exc.code} pada {method} {table_path}: {detail}"
        ) from exc


def seed_to_supabase(rows: list[dict[str, Any]]) -> None:
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    api_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()

    if not supabase_url or not api_key:
        raise SystemExit(
            "SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum terisi di backend/.env"
        )

    # 1. Upsert pricing_rules
    _supabase_request(
        supabase_url,
        api_key,
        "POST",
        "pricing_rules",
        payload=PRICING_RULES,
        params={"on_conflict": "category"},
        prefer="resolution=merge-duplicates,return=minimal",
    )
    print(f"OK pricing_rules      : {len(PRICING_RULES)} kategori disinkronkan")

    # 2. Ambil atau buat 1 event demo (cegah duplikasi bila skrip dijalankan ulang)
    existing = _supabase_request(
        supabase_url,
        api_key,
        "GET",
        "events",
        params={
            "title": f"eq.{DEMO_EVENT['title']}",
            "is_demo": "eq.true",
            "select": "id",
            "limit": "1",
        },
    )
    if existing:
        event_id = existing[0]["id"]
        print(f"OK events (sudah ada) : {event_id}")
    else:
        created = _supabase_request(
            supabase_url,
            api_key,
            "POST",
            "events",
            payload=DEMO_EVENT,
            prefer="return=representation",
        )
        event_id = created[0]["id"]
        print(f"OK events (baru)      : {event_id}")

    # 3. Insert audiences per batch 250 baris (ignore duplikat jika dijalankan ulang)
    batch_size = 250
    for start in range(0, len(rows), batch_size):
        chunk = [
            {**row, "event_id": event_id}
            for row in rows[start : start + batch_size]
        ]
        _supabase_request(
            supabase_url,
            api_key,
            "POST",
            "audiences",
            payload=chunk,
            params={"on_conflict": "event_id,attendee_code"},
            prefer="resolution=ignore-duplicates,return=minimal",
        )
        print(f"OK audiences batch    : {min(start + batch_size, len(rows))}/{len(rows)}")

    print("Seeding selesai!")


def main() -> None:
    parser = argparse.ArgumentParser(description="Seeder audiens sintetis Sponsy")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Cek distribusi data saja tanpa mengirim ke Supabase.",
    )
    parser.add_argument(
        "--export-csv",
        action="store_true",
        help="Simpan contoh CSV 1.500 baris di backend/seeds/audiences_demo_1500.csv.",
    )
    args = parser.parse_args()

    rows = generate_audiences()
    print_summary(rows)

    if args.export_csv:
        export_csv(rows, Path(__file__).with_name("audiences_demo_1500.csv"))

    if not args.dry_run:
        seed_to_supabase(rows)


if __name__ == "__main__":
    main()