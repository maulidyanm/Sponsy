"""Seeder data sintetis Anggota 2 (Modul Direktori Merek & Lokasi) untuk Sponsy.

Mengisi:
1. brands    : 40 profil merek B2B lokal fiktif/sintetis (selaras dengan seed_audiences.py)
2. geo_cache : 3 snapshot fallback lokal berformat OpenStreetMap Overpass API

Cara pakai:
- Uji & validasi tanpa kirim ke Supabase : python backend/seeds/seed_brands.py --dry-run
- Kirim ke Supabase                      : python backend/seeds/seed_brands.py
"""

from __future__ import annotations

import argparse
import json
import math
import os
from collections import Counter
from pathlib import Path
from typing import Any
from urllib import error, parse, request

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")

# Acuan titik acara demo & nilai baku (selaras dengan backend/seeds/seed_audiences.py)
DEMO_CENTER_LAT = -6.9932
DEMO_CENTER_LNG = 110.4203

ALLOWED_CATEGORIES = {
    "F&B",
    "Gaya Hidup",
    "Fesyen",
    "Skincare",
    "Fintech",
    "Telekomunikasi",
}

ALLOWED_INTERESTS = {
    "musik_indie",
    "kopi",
    "kuliner",
    "streetwear",
    "skincare",
    "fotografi",
    "tekno_digital",
}

ALLOWED_SPENDING_TIERS = {"low", "mid", "high"}

BRANDS: list[dict[str, Any]] = [
    # --- F&B (12 merek: BRD-001 s.d. BRD-012) ---
    {
        "brand_code": "BRD-001",
        "name": "Kopi Senja Nusantara (Sintetis)",
        "category": "F&B",
        "sub_category": "kedai_kopi",
        "city": "Semarang",
        "lat": -6.9830,
        "lng": 110.4125,
        "budget_min": 4_000_000,
        "budget_max": 8_000_000,
        "target_age_min": 20,
        "target_age_max": 26,
        "target_interests": ["kopi", "musik_indie", "kuliner"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "kopi-senja@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-002",
        "name": "Seduh Kala Pagi (Sintetis)",
        "category": "F&B",
        "sub_category": "kedai_kopi",
        "city": "Semarang",
        "lat": -6.9985,
        "lng": 110.4310,
        "budget_min": 3_000_000,
        "budget_max": 7_000_000,
        "target_age_min": 19,
        "target_age_max": 27,
        "target_interests": ["kopi", "musik_indie", "fotografi"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "seduh-kala@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-003",
        "name": "Kopi Titik Temu Semarang (Sintetis)",
        "category": "F&B",
        "sub_category": "kedai_kopi",
        "city": "Semarang",
        "lat": -6.9765,
        "lng": 110.4250,
        "budget_min": 5_000_000,
        "budget_max": 10_000_000,
        "target_age_min": 21,
        "target_age_max": 30,
        "target_interests": ["kopi", "kuliner", "tekno_digital"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "titik-temu@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-004",
        "name": "Roastery Pesisir Utara (Sintetis)",
        "category": "F&B",
        "sub_category": "kedai_kopi",
        "city": "Semarang",
        "lat": -6.9420,
        "lng": 110.4190,
        "budget_min": 6_000_000,
        "budget_max": 12_000_000,
        "target_age_min": 22,
        "target_age_max": 34,
        "target_interests": ["kopi", "musik_indie", "fotografi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "roastery-pesisir@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-005",
        "name": "Teh & Rimpang Kota Lama (Sintetis)",
        "category": "F&B",
        "sub_category": "minuman_kekinian",
        "city": "Semarang",
        "lat": -6.9685,
        "lng": 110.4275,
        "budget_min": 2_500_000,
        "budget_max": 6_000_000,
        "target_age_min": 17,
        "target_age_max": 25,
        "target_interests": ["kuliner", "musik_indie", "kopi"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "teh-rimpang@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-006",
        "name": "Segar Boba Pandanaran (Sintetis)",
        "category": "F&B",
        "sub_category": "minuman_kekinian",
        "city": "Semarang",
        "lat": -6.9885,
        "lng": 110.4090,
        "budget_min": 3_000_000,
        "budget_max": 6_500_000,
        "target_age_min": 17,
        "target_age_max": 24,
        "target_interests": ["kuliner", "streetwear", "musik_indie"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "segar-boba@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-007",
        "name": "Gelato Langit Sore (Sintetis)",
        "category": "F&B",
        "sub_category": "dessert_kafe",
        "city": "Semarang",
        "lat": -7.0070,
        "lng": 110.4265,
        "budget_min": 4_000_000,
        "budget_max": 9_000_000,
        "target_age_min": 18,
        "target_age_max": 28,
        "target_interests": ["kuliner", "fotografi", "kopi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "gelato-langit@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-008",
        "name": "Ayam Geprek Bara Muda (Sintetis)",
        "category": "F&B",
        "sub_category": "kuliner_cepat_saji",
        "city": "Semarang",
        "lat": -7.0185,
        "lng": 110.4320,
        "budget_min": 2_000_000,
        "budget_max": 5_000_000,
        "target_age_min": 17,
        "target_age_max": 25,
        "target_interests": ["kuliner", "musik_indie"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "bara-muda@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-009",
        "name": "Mie Pedes Malam Tugumuda (Sintetis)",
        "category": "F&B",
        "sub_category": "kuliner_cepat_saji",
        "city": "Semarang",
        "lat": -6.9845,
        "lng": 110.4025,
        "budget_min": 3_000_000,
        "budget_max": 7_000_000,
        "target_age_min": 17,
        "target_age_max": 26,
        "target_interests": ["kuliner", "kopi", "musik_indie"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "mie-tugumuda@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-010",
        "name": "Roti Sourdough Lawang (Sintetis)",
        "category": "F&B",
        "sub_category": "bakery_artisan",
        "city": "Semarang",
        "lat": -7.0490,
        "lng": 110.4310,
        "budget_min": 5_000_000,
        "budget_max": 11_000_000,
        "target_age_min": 22,
        "target_age_max": 35,
        "target_interests": ["kuliner", "kopi", "fotografi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "roti-lawang@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-011",
        "name": "Kopi Lereng Ungaran (Sintetis)",
        "category": "F&B",
        "sub_category": "kedai_kopi",
        "city": "Ungaran",
        "lat": -7.1390,
        "lng": 110.4050,
        "budget_min": 3_000_000,
        "budget_max": 6_000_000,
        "target_age_min": 20,
        "target_age_max": 30,
        "target_interests": ["kopi", "musik_indie", "fotografi"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "kopi-ungaran@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-012",
        "name": "Susu Murni Merbabu (Sintetis)",
        "category": "F&B",
        "sub_category": "minuman_kekinian",
        "city": "Salatiga",
        "lat": -7.3305,
        "lng": 110.5084,
        "budget_min": 4_000_000,
        "budget_max": 8_000_000,
        "target_age_min": 18,
        "target_age_max": 28,
        "target_interests": ["kuliner", "kopi"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "susu-merbabu@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    # --- Gaya Hidup (10 merek: BRD-013 s.d. BRD-022) ---
    {
        "brand_code": "BRD-013",
        "name": "Ruang Kerja Kolektif (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "coworking_space",
        "city": "Semarang",
        "lat": -6.9870,
        "lng": 110.4255,
        "budget_min": 5_000_000,
        "budget_max": 12_000_000,
        "target_age_min": 21,
        "target_age_max": 32,
        "target_interests": ["kopi", "tekno_digital", "musik_indie"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "ruang-kolektif@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-014",
        "name": "Hub Kreator Pandanaran (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "coworking_space",
        "city": "Semarang",
        "lat": -6.9905,
        "lng": 110.4080,
        "budget_min": 4_500_000,
        "budget_max": 9_500_000,
        "target_age_min": 20,
        "target_age_max": 30,
        "target_interests": ["tekno_digital", "fotografi", "kopi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "hub-kreator@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-015",
        "name": "Lensa Nusantara Studio (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "studio_foto",
        "city": "Semarang",
        "lat": -6.9795,
        "lng": 110.4360,
        "budget_min": 3_000_000,
        "budget_max": 6_500_000,
        "target_age_min": 18,
        "target_age_max": 28,
        "target_interests": ["fotografi", "musik_indie", "streetwear"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "lensa-nusantara@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-016",
        "name": "Potret Pagi Studio (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "studio_foto",
        "city": "Semarang",
        "lat": -7.0120,
        "lng": 110.4150,
        "budget_min": 2_500_000,
        "budget_max": 5_500_000,
        "target_age_min": 17,
        "target_age_max": 26,
        "target_interests": ["fotografi", "skincare", "musik_indie"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "potret-pagi@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-017",
        "name": "Nada Vinyl & Books (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "komunitas_kreatif",
        "city": "Semarang",
        "lat": -6.9720,
        "lng": 110.4240,
        "budget_min": 2_500_000,
        "budget_max": 5_000_000,
        "target_age_min": 18,
        "target_age_max": 29,
        "target_interests": ["musik_indie", "kopi", "fotografi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "nada-vinyl@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-018",
        "name": "Panggung Kecil Kolektif (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "komunitas_kreatif",
        "city": "Semarang",
        "lat": -7.0015,
        "lng": 110.4385,
        "budget_min": 3_000_000,
        "budget_max": 7_000_000,
        "target_age_min": 18,
        "target_age_max": 27,
        "target_interests": ["musik_indie", "streetwear", "kopi"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "panggung-kecil@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-019",
        "name": "Gerak Active Studio (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "gym_wellness",
        "city": "Semarang",
        "lat": -7.0430,
        "lng": 110.4200,
        "budget_min": 6_000_000,
        "budget_max": 12_000_000,
        "target_age_min": 21,
        "target_age_max": 35,
        "target_interests": ["skincare", "tekno_digital", "kuliner"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "gerak-active@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-020",
        "name": "Papan Dadu Cafe Space (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "boardgame_lounge",
        "city": "Semarang",
        "lat": -7.0560,
        "lng": 110.4400,
        "budget_min": 3_000_000,
        "budget_max": 6_000_000,
        "target_age_min": 17,
        "target_age_max": 26,
        "target_interests": ["kopi", "kuliner", "musik_indie"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "papan-dadu@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-021",
        "name": "Kampus Kreatif Bukit (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "coworking_space",
        "city": "Ungaran",
        "lat": -7.1250,
        "lng": 110.4100,
        "budget_min": 3_000_000,
        "budget_max": 7_000_000,
        "target_age_min": 19,
        "target_age_max": 27,
        "target_interests": ["tekno_digital", "kopi", "musik_indie"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "kampus-bukit@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-022",
        "name": "Studio Karya Jogja (Sintetis)",
        "category": "Gaya Hidup",
        "sub_category": "komunitas_kreatif",
        "city": "Yogyakarta",
        "lat": -7.7956,
        "lng": 110.3695,
        "budget_min": 6_000_000,
        "budget_max": 14_000_000,
        "target_age_min": 19,
        "target_age_max": 30,
        "target_interests": ["musik_indie", "fotografi", "streetwear"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "karya-jogja@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    # --- Fesyen (6 merek: BRD-023 s.d. BRD-028) ---
    {
        "brand_code": "BRD-023",
        "name": "Arus Streetwear Lab (Sintetis)",
        "category": "Fesyen",
        "sub_category": "streetwear",
        "city": "Semarang",
        "lat": -6.9950,
        "lng": 110.4110,
        "budget_min": 5_000_000,
        "budget_max": 11_000_000,
        "target_age_min": 17,
        "target_age_max": 26,
        "target_interests": ["streetwear", "musik_indie", "fotografi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "arus-streetwear@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-024",
        "name": "Kalcer Lokal Apparel (Sintetis)",
        "category": "Fesyen",
        "sub_category": "streetwear",
        "city": "Semarang",
        "lat": -6.9810,
        "lng": 110.4310,
        "budget_min": 4_000_000,
        "budget_max": 8_500_000,
        "target_age_min": 18,
        "target_age_max": 25,
        "target_interests": ["streetwear", "musik_indie", "kopi"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "kalcer-lokal@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-025",
        "name": "Langkah Kanvas ID (Sintetis)",
        "category": "Fesyen",
        "sub_category": "sepatu_lokal",
        "city": "Semarang",
        "lat": -7.0520,
        "lng": 110.4140,
        "budget_min": 6_000_000,
        "budget_max": 13_000_000,
        "target_age_min": 18,
        "target_age_max": 29,
        "target_interests": ["streetwear", "musik_indie", "fotografi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "langkah-kanvas@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-026",
        "name": "Pilah Preloved Corner (Sintetis)",
        "category": "Fesyen",
        "sub_category": "thrifting",
        "city": "Semarang",
        "lat": -6.9730,
        "lng": 110.3980,
        "budget_min": 2_000_000,
        "budget_max": 4_500_000,
        "target_age_min": 17,
        "target_age_max": 24,
        "target_interests": ["streetwear", "musik_indie", "kopi"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "pilah-preloved@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-027",
        "name": "Batik Muda Pesisir (Sintetis)",
        "category": "Fesyen",
        "sub_category": "busana_kasual",
        "city": "Kudus",
        "lat": -6.8048,
        "lng": 110.8405,
        "budget_min": 5_000_000,
        "budget_max": 10_000_000,
        "target_age_min": 22,
        "target_age_max": 35,
        "target_interests": ["fotografi", "kuliner", "streetwear"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "batik-pesisir@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-028",
        "name": "Bengawan Denim Works (Sintetis)",
        "category": "Fesyen",
        "sub_category": "streetwear",
        "city": "Solo",
        "lat": -7.5755,
        "lng": 110.8243,
        "budget_min": 7_000_000,
        "budget_max": 15_000_000,
        "target_age_min": 19,
        "target_age_max": 30,
        "target_interests": ["streetwear", "musik_indie", "kopi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "bengawan-denim@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    # --- Skincare (4 merek: BRD-029 s.d. BRD-032) ---
    {
        "brand_code": "BRD-029",
        "name": "Embun Botanika (Sintetis)",
        "category": "Skincare",
        "sub_category": "skincare_lokal",
        "city": "Semarang",
        "lat": -6.9965,
        "lng": 110.4020,
        "budget_min": 6_000_000,
        "budget_max": 14_000_000,
        "target_age_min": 18,
        "target_age_max": 30,
        "target_interests": ["skincare", "fotografi", "kopi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "embun-botanika@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-030",
        "name": "Rona Bersih Labs (Sintetis)",
        "category": "Skincare",
        "sub_category": "skincare_lokal",
        "city": "Semarang",
        "lat": -7.0390,
        "lng": 110.4530,
        "budget_min": 5_000_000,
        "budget_max": 12_000_000,
        "target_age_min": 19,
        "target_age_max": 32,
        "target_interests": ["skincare", "musik_indie", "kuliner"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "rona-bersih@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-031",
        "name": "Harum Pesisir Bodycare (Sintetis)",
        "category": "Skincare",
        "sub_category": "bodycare",
        "city": "Kendal",
        "lat": -6.9261,
        "lng": 110.2037,
        "budget_min": 3_500_000,
        "budget_max": 7_000_000,
        "target_age_min": 18,
        "target_age_max": 28,
        "target_interests": ["skincare", "streetwear"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "harum-pesisir@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-032",
        "name": "Seri Tropis Sunscreen (Sintetis)",
        "category": "Skincare",
        "sub_category": "skincare_lokal",
        "city": "Salatiga",
        "lat": -7.3190,
        "lng": 110.4980,
        "budget_min": 5_000_000,
        "budget_max": 10_000_000,
        "target_age_min": 18,
        "target_age_max": 30,
        "target_interests": ["skincare", "fotografi", "musik_indie"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "seri-tropis@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    # --- Fintech (4 merek: BRD-033 s.d. BRD-036) ---
    {
        "brand_code": "BRD-033",
        "name": "SakuCepat Digital (Sintetis)",
        "category": "Fintech",
        "sub_category": "dompet_digital",
        "city": "Semarang",
        "lat": -6.9890,
        "lng": 110.4220,
        "budget_min": 10_000_000,
        "budget_max": 20_000_000,
        "target_age_min": 18,
        "target_age_max": 32,
        "target_interests": ["tekno_digital", "kuliner", "kopi"],
        "target_spending_tiers": ["low", "mid", "high"],
        "sandbox_email": "sakucepat@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-034",
        "name": "KoinBijak EduPay (Sintetis)",
        "category": "Fintech",
        "sub_category": "dompet_digital",
        "city": "Semarang",
        "lat": -7.0640,
        "lng": 110.4120,
        "budget_min": 8_000_000,
        "budget_max": 16_000_000,
        "target_age_min": 20,
        "target_age_max": 34,
        "target_interests": ["tekno_digital", "musik_indie", "skincare"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "koinbijak@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-035",
        "name": "TumbuhBareng Invest (Sintetis)",
        "category": "Fintech",
        "sub_category": "investasi_mikro",
        "city": "Semarang",
        "lat": -7.0890,
        "lng": 110.4310,
        "budget_min": 9_000_000,
        "budget_max": 18_000_000,
        "target_age_min": 22,
        "target_age_max": 35,
        "target_interests": ["tekno_digital", "kopi"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "tumbuhbareng@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-036",
        "name": "BayarKilat Nusantara (Sintetis)",
        "category": "Fintech",
        "sub_category": "dompet_digital",
        "city": "Demak",
        "lat": -6.8948,
        "lng": 110.6380,
        "budget_min": 7_000_000,
        "budget_max": 15_000_000,
        "target_age_min": 19,
        "target_age_max": 32,
        "target_interests": ["tekno_digital", "kuliner"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "bayarkilat@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    # --- Telekomunikasi (4 merek: BRD-037 s.d. BRD-040) ---
    {
        "brand_code": "BRD-037",
        "name": "SinyalKita Muda (Sintetis)",
        "category": "Telekomunikasi",
        "sub_category": "provider_data",
        "city": "Semarang",
        "lat": -6.9910,
        "lng": 110.4180,
        "budget_min": 10_000_000,
        "budget_max": 22_000_000,
        "target_age_min": 17,
        "target_age_max": 28,
        "target_interests": ["tekno_digital", "musik_indie", "fotografi"],
        "target_spending_tiers": ["low", "mid", "high"],
        "sandbox_email": "sinyalkita@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-038",
        "name": "Gelombang Fiber Net (Sintetis)",
        "category": "Telekomunikasi",
        "sub_category": "wifi_komunitas",
        "city": "Semarang",
        "lat": -7.0470,
        "lng": 110.3910,
        "budget_min": 6_000_000,
        "budget_max": 12_000_000,
        "target_age_min": 20,
        "target_age_max": 34,
        "target_interests": ["tekno_digital", "kopi", "musik_indie"],
        "target_spending_tiers": ["mid", "high"],
        "sandbox_email": "gelombang-fiber@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-039",
        "name": "KuotaPesisir Connect (Sintetis)",
        "category": "Telekomunikasi",
        "sub_category": "provider_data",
        "city": "Kendal",
        "lat": -6.9350,
        "lng": 110.2280,
        "budget_min": 5_000_000,
        "budget_max": 11_000_000,
        "target_age_min": 17,
        "target_age_max": 27,
        "target_interests": ["tekno_digital", "musik_indie"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "kuotapesisir@sponsy-sandbox.local",
        "is_synthetic": True,
    },
    {
        "brand_code": "BRD-040",
        "name": "JaringData Pantura (Sintetis)",
        "category": "Telekomunikasi",
        "sub_category": "wifi_komunitas",
        "city": "Demak",
        "lat": -6.9010,
        "lng": 110.6250,
        "budget_min": 5_000_000,
        "budget_max": 10_000_000,
        "target_age_min": 19,
        "target_age_max": 32,
        "target_interests": ["tekno_digital", "kopi"],
        "target_spending_tiers": ["low", "mid"],
        "sandbox_email": "jaringdata@sponsy-sandbox.local",
        "is_synthetic": True,
    },
]

# Snapshot cadangan lokal berformat OpenStreetMap Overpass API
GEO_CACHE_ENTRIES: list[dict[str, Any]] = [
    {
        "cache_key": "semarang:f&b:5000",
        "city": "Semarang",
        "radius_meters": 5000,
        "category_tag": "f&b",
        "places_json": {
            "elements": [
                {"type": "node", "id": 900001, "lat": -6.9830, "lon": 110.4125, "tags": {"name": "Kopi Senja Nusantara (Sintetis)", "amenity": "cafe"}},
                {"type": "node", "id": 900002, "lat": -6.9985, "lon": 110.4310, "tags": {"name": "Seduh Kala Pagi (Sintetis)", "amenity": "cafe"}},
                {"type": "node", "id": 900003, "lat": -6.9765, "lon": 110.4250, "tags": {"name": "Kopi Titik Temu Semarang (Sintetis)", "amenity": "cafe"}},
                {"type": "node", "id": 900005, "lat": -6.9685, "lon": 110.4275, "tags": {"name": "Teh & Rimpang Kota Lama (Sintetis)", "amenity": "cafe"}},
                {"type": "node", "id": 900006, "lat": -6.9885, "lon": 110.4090, "tags": {"name": "Segar Boba Pandanaran (Sintetis)", "amenity": "fast_food"}},
                {"type": "node", "id": 900007, "lat": -7.0070, "lon": 110.4265, "tags": {"name": "Gelato Langit Sore (Sintetis)", "amenity": "ice_cream"}},
                {"type": "node", "id": 900008, "lat": -7.0185, "lon": 110.4320, "tags": {"name": "Ayam Geprek Bara Muda (Sintetis)", "amenity": "fast_food"}},
                {"type": "node", "id": 900009, "lat": -6.9845, "lon": 110.4025, "tags": {"name": "Mie Pedes Malam Tugumuda (Sintetis)", "amenity": "restaurant"}},
            ]
        },
        "source": "local_cache_fallback",
    },
    {
        "cache_key": "semarang:f&b:10000",
        "city": "Semarang",
        "radius_meters": 10000,
        "category_tag": "f&b",
        "places_json": {
            "elements": [
                {"type": "node", "id": 900001, "lat": -6.9830, "lon": 110.4125, "tags": {"name": "Kopi Senja Nusantara (Sintetis)", "amenity": "cafe"}},
                {"type": "node", "id": 900002, "lat": -6.9985, "lon": 110.4310, "tags": {"name": "Seduh Kala Pagi (Sintetis)", "amenity": "cafe"}},
                {"type": "node", "id": 900003, "lat": -6.9765, "lon": 110.4250, "tags": {"name": "Kopi Titik Temu Semarang (Sintetis)", "amenity": "cafe"}},
                {"type": "node", "id": 900004, "lat": -6.9420, "lon": 110.4190, "tags": {"name": "Roastery Pesisir Utara (Sintetis)", "amenity": "cafe"}},
                {"type": "node", "id": 900005, "lat": -6.9685, "lon": 110.4275, "tags": {"name": "Teh & Rimpang Kota Lama (Sintetis)", "amenity": "cafe"}},
                {"type": "node", "id": 900006, "lat": -6.9885, "lon": 110.4090, "tags": {"name": "Segar Boba Pandanaran (Sintetis)", "amenity": "fast_food"}},
                {"type": "node", "id": 900007, "lat": -7.0070, "lon": 110.4265, "tags": {"name": "Gelato Langit Sore (Sintetis)", "amenity": "ice_cream"}},
                {"type": "node", "id": 900008, "lat": -7.0185, "lon": 110.4320, "tags": {"name": "Ayam Geprek Bara Muda (Sintetis)", "amenity": "fast_food"}},
                {"type": "node", "id": 900009, "lat": -6.9845, "lon": 110.4025, "tags": {"name": "Mie Pedes Malam Tugumuda (Sintetis)", "amenity": "restaurant"}},
                {"type": "node", "id": 900010, "lat": -7.0490, "lon": 110.4310, "tags": {"name": "Roti Sourdough Lawang (Sintetis)", "shop": "bakery"}},
            ]
        },
        "source": "local_cache_fallback",
    },
    {
        "cache_key": "semarang:gaya_hidup:5000",
        "city": "Semarang",
        "radius_meters": 5000,
        "category_tag": "gaya_hidup",
        "places_json": {
            "elements": [
                {"type": "node", "id": 900013, "lat": -6.9870, "lon": 110.4255, "tags": {"name": "Ruang Kerja Kolektif (Sintetis)", "office": "coworking"}},
                {"type": "node", "id": 900014, "lat": -6.9905, "lon": 110.4080, "tags": {"name": "Hub Kreator Pandanaran (Sintetis)", "office": "coworking"}},
                {"type": "node", "id": 900015, "lat": -6.9795, "lon": 110.4360, "tags": {"name": "Lensa Nusantara Studio (Sintetis)", "craft": "photographer"}},
                {"type": "node", "id": 900016, "lat": -7.0120, "lon": 110.4150, "tags": {"name": "Potret Pagi Studio (Sintetis)", "craft": "photographer"}},
                {"type": "node", "id": 900017, "lat": -6.9720, "lon": 110.4240, "tags": {"name": "Nada Vinyl & Books (Sintetis)", "shop": "music"}},
                {"type": "node", "id": 900018, "lat": -7.0015, "lon": 110.4385, "tags": {"name": "Panggung Kecil Kolektif (Sintetis)", "amenity": "community_centre"}},
            ]
        },
        "source": "local_cache_fallback",
    },
]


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


def validate_brands(brands: list[dict[str, Any]]) -> None:
    """Pastikan seluruh profil memenuhi constraint 02_brands.sql & kontrak Modul 1."""
    if len(brands) != 40:
        raise ValueError(f"Jumlah merek wajib 40, ditemukan {len(brands)}.")

    codes = [b["brand_code"] for b in brands]
    emails = [b["sandbox_email"] for b in brands]
    if len(codes) != len(set(codes)):
        raise ValueError("Ditemukan duplikat brand_code.")
    if len(emails) != len(set(emails)):
        raise ValueError("Ditemukan duplikat sandbox_email.")

    for b in brands:
        code = b["brand_code"]
        if b["category"] not in ALLOWED_CATEGORIES:
            raise ValueError(f"{code}: category tidak sesuai standar ({b['category']}).")
        if not (-90 <= b["lat"] <= 90 and -180 <= b["lng"] <= 180):
            raise ValueError(f"{code}: koordinat di luar batas.")
        if not (0 < b["budget_min"] <= b["budget_max"]):
            raise ValueError(f"{code}: rentang budget tidak valid.")
        if not (0 <= b["target_age_min"] <= b["target_age_max"] <= 100):
            raise ValueError(f"{code}: rentang usia tidak valid.")
        bad_interests = set(b["target_interests"]) - ALLOWED_INTERESTS
        if bad_interests:
            raise ValueError(f"{code}: target_interests tidak baku: {sorted(bad_interests)}.")
        bad_tiers = set(b["target_spending_tiers"]) - ALLOWED_SPENDING_TIERS
        if bad_tiers:
            raise ValueError(f"{code}: target_spending_tiers tidak baku: {sorted(bad_tiers)}.")


def print_summary(brands: list[dict[str, Any]]) -> None:
    cat_counter = Counter(b["category"] for b in brands)
    city_counter = Counter(b["city"] for b in brands)
    distances = [
        haversine_km(DEMO_CENTER_LAT, DEMO_CENTER_LNG, b["lat"], b["lng"])
        for b in brands
    ]
    within_5km = sum(1 for d in distances if d <= 5.0)
    within_5_to_10km = sum(1 for d in distances if 5.0 < d <= 10.0)
    over_10km = sum(1 for d in distances if d > 10.0)

    sub_in_5km = Counter(
        b["sub_category"]
        for b, d in zip(brands, distances)
        if d <= 5.0
    )
    conflicts_5km = {k: v for k, v in sub_in_5km.items() if v >= 2}

    print(f"Total merek sintetis  : {len(brands)} profil")
    print("Distribusi kategori   :", dict(cat_counter.most_common()))
    print("Distribusi kota       :", dict(city_counter.most_common()))
    print(f"Jarak dari Simpang 5  : <=5 km: {within_5km} | 5-10 km: {within_5_to_10km} | >10 km: {over_10km}")
    print("Potensi konflik <=5km :", conflicts_5km)
    print(f"Snapshot geo_cache    : {len(GEO_CACHE_ENTRIES)} entri")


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


def seed_to_supabase(
    brands: list[dict[str, Any]], cache_entries: list[dict[str, Any]]
) -> None:
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    api_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()

    if not supabase_url or not api_key:
        raise SystemExit(
            "SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum terisi di backend/.env"
        )

    _supabase_request(
        supabase_url,
        api_key,
        "POST",
        "brands",
        payload=brands,
        params={"on_conflict": "brand_code"},
        prefer="resolution=merge-duplicates,return=minimal",
    )
    print(f"OK brands             : {len(brands)} merek disinkronkan")

    _supabase_request(
        supabase_url,
        api_key,
        "POST",
        "geo_cache",
        payload=cache_entries,
        params={"on_conflict": "cache_key"},
        prefer="resolution=merge-duplicates,return=minimal",
    )
    print(f"OK geo_cache          : {len(cache_entries)} snapshot disinkronkan")
    print("Seeding merek & geo_cache selesai!")


def main() -> None:
    parser = argparse.ArgumentParser(description="Seeder merek sintetis Sponsy")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validasi & tampilkan ringkasan saja tanpa mengirim ke Supabase.",
    )
    args = parser.parse_args()

    validate_brands(BRANDS)
    print_summary(BRANDS)

    if not args.dry_run:
        seed_to_supabase(BRANDS, GEO_CACHE_ENTRIES)


if __name__ == "__main__":
    main()