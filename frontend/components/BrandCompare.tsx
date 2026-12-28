"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Compass,
  Database,
  History,
  Layers,
  MapPin,
  MapPinOff,
  Plus,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from "lucide-react";

const SponsorMap = dynamic(() => import("@/components/SponsorMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[430px] w-full items-center justify-center rounded-xl border border-[#1E2230] bg-[#0B0D13] text-xs text-[#94A3B8]">
      Memuat peta interaktif Leaflet...
    </div>
  ),
});

export interface ScoreBreakdown {
  interest: number;
  age: number;
  spending: number;
  category: number;
  distance: number;
}

export interface BrandCandidate {
  id: string;
  brand_code: string;
  name: string;
  category: string;
  sub_category: string;
  city: string;
  lat: number | null;
  lng: number | null;
  distance_km: number | null;
  budget_min: number;
  budget_max: number;
  budget_fit: "cocok" | "bisa_nego" | "di_bawah_tier" | "perlu_cek";
  matched_tier?: string | null;
  target_age_min: number;
  target_age_max: number;
  target_interests: string[];
  target_spending_tiers: string[];
  sandbox_email?: string;
  is_synthetic?: boolean;
  fit_score: number;
  score_breakdown: ScoreBreakdown;
  osm_verified: boolean;
  has_conflict: boolean;
  conflict_with_codes: string[];
  conflict_sub_category?: string | null;
  exclusivity_note?: string | null;
  is_previous_sponsor?: boolean;
  has_location?: boolean;
  historical_tier?: string | null;
  historical_amount?: number | null;
}

export interface ConflictGroup {
  sub_category: string;
  category: string;
  brand_count: number;
  brand_ids: string[];
  brand_codes: string[];
  brand_names: string[];
  recommended_brand_id: string;
  recommended_brand_name: string;
  reason: string;
}

export interface BrandMatchResponse {
  run_id: string;
  event_id?: string | null;
  status?: string | null;
  replan_count?: number;
  city?: string;
  center_coords?: {
    lat: number;
    lng: number;
    source?: string;
  };
  radius_meters: number;
  brands_source?: string;
  geo_source?: string | null;
  source?: string;
  osm_places_count?: number;
  total_matched: number;
  total_available_in_radius?: number;
  needs_replan?: boolean;
  suggested_radius_meters?: number;
  candidate_brands: BrandCandidate[];
  conflict_groups: ConflictGroup[];
}

export interface BrandCompareProps {
  /** URL backend FastAPI (default NEXT_PUBLIC_API_URL atau localhost:8000) */
  apiBaseUrl?: string;
  /** ID run aktif dari Modul 02 (Agen AI & Approval) */
  runId?: string | null;
  /** Konteks kota & kategori acara dari Modul 01 */
  eventCity?: string | null;
  eventCategories?: string[];
  targetFund?: number | null;
  /** Koordinat pusat venue dari Modul 01 (fallback Simpang Lima Semarang) */
  venueLat?: number | null;
  venueLng?: number | null;
  venueName?: string | null;
  /** Opsional: data hasil fetch sebelumnya dari SponsyWorkspace */
  initialData?: BrandMatchResponse | null;
  /** Dipanggil saat data live (non-pratinjau) berhasil dimuat */
  onMatchReady?: (data: BrandMatchResponse) => void;
  /** Callback untuk lanjut ke Modul 04 (Proposal & Inbox) */
  onNextStep?: () => void;
  /** Memberi tahu header SponsyWorkspace saat mode pratinjau aktif/nonaktif */
  onPreviewChange?: (active: boolean) => void;
}

type SortOption = "fit_desc" | "distance_asc" | "budget_desc";

const DEFAULT_API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

const DEFAULT_CENTER_LAT = -6.9932;
const DEFAULT_CENTER_LNG = 110.4203;
const DEFAULT_VENUE_NAME = "Kawasan Simpang Lima Semarang";

// Data pratinjau lokal diselaraskan dengan koordinat Simpang Lima & rumus brand_tool.py
const DEMO_BRAND_MATCH: BrandMatchResponse = {
  run_id: "demo-run-001",
  city: "Semarang",
  center_coords: {
    lat: DEFAULT_CENTER_LAT,
    lng: DEFAULT_CENTER_LNG,
    source: "event_coordinates",
  },
  radius_meters: 10000,
  replan_count: 1,
  brands_source: "preview_simulation",
  geo_source: "local_cache_fallback",
  osm_places_count: 18,
  total_matched: 6,
  total_available_in_radius: 6,
  needs_replan: false,
  suggested_radius_meters: 10000,
  candidate_brands: [
    {
      id: "uuid-brand-1",
      brand_code: "BRD-001",
      name: "Kopi Senja Nusantara (Sintetis)",
      category: "F&B",
      sub_category: "kedai_kopi",
      city: "Semarang",
      lat: -6.9842,
      lng: 110.4112,
      distance_km: 1.4,
      budget_min: 4_000_000,
      budget_max: 8_000_000,
      budget_fit: "cocok",
      matched_tier: "Activation Partner",
      target_age_min: 20,
      target_age_max: 26,
      target_interests: ["kopi", "musik_indie"],
      target_spending_tiers: ["mid", "high"],
      sandbox_email: "brand+kopisenja@sponsy.sandbox",
      is_synthetic: true,
      fit_score: 88.5,
      score_breakdown: {
        interest: 27.0,
        age: 18.0,
        spending: 16.0,
        category: 15.0,
        distance: 12.5,
      },
      osm_verified: true,
      has_conflict: true,
      conflict_with_codes: ["BRD-002"],
      conflict_sub_category: "kedai_kopi",
      exclusivity_note:
        "Bersaing pada sub_category 'kedai_kopi' dengan BRD-002.",
      is_previous_sponsor: true,
      has_location: true,
      historical_tier: "Activation Partner",
      historical_amount: 5_000_000,
    },
    {
      id: "uuid-brand-3",
      brand_code: "BRD-003",
      name: "Temu Rasa Kuliner (Sintetis)",
      category: "F&B",
      sub_category: "kuliner_modern",
      city: "Semarang",
      lat: -7.0045,
      lng: 110.4332,
      distance_km: 1.9,
      budget_min: 8_000_000,
      budget_max: 12_500_000,
      budget_fit: "cocok",
      matched_tier: "Title Partner",
      target_age_min: 19,
      target_age_max: 30,
      target_interests: ["kuliner", "musik_indie"],
      target_spending_tiers: ["mid", "high"],
      sandbox_email: "partnership+temurasa@sponsy.sandbox",
      is_synthetic: true,
      fit_score: 86.3,
      score_breakdown: {
        interest: 24.5,
        age: 18.0,
        spending: 16.0,
        category: 15.0,
        distance: 12.8,
      },
      osm_verified: true,
      has_conflict: false,
      conflict_with_codes: [],
      conflict_sub_category: null,
      exclusivity_note: null,
      is_previous_sponsor: false,
      has_location: true,
    },
    {
      id: "uuid-brand-2",
      brand_code: "BRD-002",
      name: "Kopi Rindu Kala (Sintetis)",
      category: "F&B",
      sub_category: "kedai_kopi",
      city: "Semarang",
      lat: -6.9865,
      lng: 110.443,
      distance_km: 2.6,
      budget_min: 3_500_000,
      budget_max: 6_000_000,
      budget_fit: "cocok",
      matched_tier: "Activation Partner",
      target_age_min: 18,
      target_age_max: 25,
      target_interests: ["kopi", "fotografi"],
      target_spending_tiers: ["low", "mid"],
      sandbox_email: "collab+kopirindu@sponsy.sandbox",
      is_synthetic: true,
      fit_score: 82.0,
      score_breakdown: {
        interest: 25.0,
        age: 16.0,
        spending: 14.0,
        category: 15.0,
        distance: 12.0,
      },
      osm_verified: true,
      has_conflict: true,
      conflict_with_codes: ["BRD-001"],
      conflict_sub_category: "kedai_kopi",
      exclusivity_note:
        "Bersaing pada sub_category 'kedai_kopi' dengan BRD-001.",
      is_previous_sponsor: false,
      has_location: true,
    },
    {
      id: "uuid-brand-6",
      brand_code: "BRD-006",
      name: "GlowNara Skincare (Sintetis)",
      category: "Skincare",
      sub_category: "skincare_lokal",
      city: "Semarang",
      lat: -7.0152,
      lng: 110.402,
      distance_km: 3.2,
      budget_min: 3_000_000,
      budget_max: 6_000_000,
      budget_fit: "cocok",
      matched_tier: "Activation Partner",
      target_age_min: 18,
      target_age_max: 28,
      target_interests: ["skincare", "musik_indie"],
      target_spending_tiers: ["mid", "high"],
      sandbox_email: "brand+glownara@sponsy.sandbox",
      is_synthetic: true,
      fit_score: 70.8,
      score_breakdown: {
        interest: 22.0,
        age: 18.0,
        spending: 16.0,
        category: 3.0,
        distance: 11.8,
      },
      osm_verified: false,
      has_conflict: false,
      conflict_with_codes: [],
      conflict_sub_category: null,
      exclusivity_note: null,
      is_previous_sponsor: false,
      has_location: true,
    },
    {
      id: "uuid-brand-4",
      brand_code: "BRD-004",
      name: "Surya Denim Lokal (Sintetis)",
      category: "Fesyen",
      sub_category: "streetwear_lokal",
      city: "Semarang",
      lat: -7.032,
      lng: 110.4545,
      distance_km: 5.7,
      budget_min: 2_000_000,
      budget_max: 4_000_000,
      budget_fit: "cocok",
      matched_tier: "Community Supporter",
      target_age_min: 18,
      target_age_max: 26,
      target_interests: ["streetwear", "musik_indie"],
      target_spending_tiers: ["low", "mid"],
      sandbox_email: "promo+suryadenim@sponsy.sandbox",
      is_synthetic: true,
      fit_score: 68.6,
      score_breakdown: {
        interest: 21.5,
        age: 18.0,
        spending: 14.0,
        category: 3.0,
        distance: 12.1,
      },
      osm_verified: false,
      has_conflict: false,
      conflict_with_codes: [],
      conflict_sub_category: null,
      exclusivity_note: null,
      is_previous_sponsor: false,
      has_location: true,
    },
    {
      id: "uuid-brand-5",
      brand_code: "BRD-005",
      name: "KilasPay Dompet Digital (Sintetis)",
      category: "Fintech",
      sub_category: "dompet_digital",
      city: "Semarang",
      lat: -6.9685,
      lng: 110.3925,
      distance_km: 4.1,
      budget_min: 2_000_000,
      budget_max: 4_500_000,
      budget_fit: "cocok",
      matched_tier: "Community Supporter",
      target_age_min: 18,
      target_age_max: 30,
      target_interests: ["tekno_digital", "kuliner"],
      target_spending_tiers: ["mid", "high"],
      sandbox_email: "marketing+kilaspay@sponsy.sandbox",
      is_synthetic: true,
      fit_score: 65.4,
      score_breakdown: {
        interest: 16.0,
        age: 17.5,
        spending: 16.0,
        category: 3.0,
        distance: 12.9,
      },
      osm_verified: true,
      has_conflict: false,
      conflict_with_codes: [],
      conflict_sub_category: null,
      exclusivity_note: null,
      is_previous_sponsor: false,
      has_location: true,
    },
  ],
  conflict_groups: [
    {
      sub_category: "kedai_kopi",
      category: "F&B",
      brand_count: 2,
      brand_ids: ["uuid-brand-1", "uuid-brand-2"],
      brand_codes: ["BRD-001", "BRD-002"],
      brand_names: [
        "Kopi Senja Nusantara (Sintetis)",
        "Kopi Rindu Kala (Sintetis)",
      ],
      recommended_brand_id: "uuid-brand-1",
      recommended_brand_name: "Kopi Senja Nusantara (Sintetis)",
      reason:
        "Terdeteksi 2 merek pesaing pada sub_category 'kedai_kopi'. Pilih salah satu untuk menjaga eksklusivitas kategori.",
    },
  ],
};

function hasValidDistance(
  km: number | null | undefined,
): km is number {
  return typeof km === "number" && Number.isFinite(km);
}

function isMappedBrand(brand: BrandCandidate): boolean {
  if (brand.has_location === false) return false;
  return (
    typeof brand.lat === "number" &&
    Number.isFinite(brand.lat) &&
    typeof brand.lng === "number" &&
    Number.isFinite(brand.lng) &&
    !(brand.lat === 0 && brand.lng === 0)
  );
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatBudgetRangeShort(min: number, max: number): string {
  if (min <= 0 && max <= 0) return "—";
  const fmt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
  return `Rp${fmt.format(min / 1_000_000)}–${fmt.format(max / 1_000_000)} jt`;
}

function formatScore(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}

function formatDistance(km: number | null | undefined): string {
  if (!hasValidDistance(km)) return "Tanpa lokasi";
  return `${new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 1,
  }).format(km)} km`;
}

function formatSubCategory(raw: string): string {
  return raw
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function cleanDisplayName(name: string): string {
  return (name || "").replace(/\s*\(Sintetis\)\s*/gi, "").trim();
}

function getGeoBadgeMeta(geoSource: string | null | undefined): {
  label: string;
  isLive: boolean;
} {
  const raw = (geoSource ?? "").toLowerCase();
  if (raw.includes("openstreetmap_overpass") || raw.includes("overpass_live")) {
    return { label: "Live Overpass API", isLive: true };
  }
  if (raw.includes("cache")) {
    return { label: "Fallback Cache Lokal", isLive: false };
  }
  if (raw === "brand_directory_only") {
    return { label: "Direktori Lokal", isLive: false };
  }
  return { label: "Menunggu Sumber Geo", isLive: false };
}

function getBudgetFitBadge(fit: BrandCandidate["budget_fit"]): {
  label: string;
  className: string;
} {
  if (fit === "cocok") {
    return {
      label: "Cocok",
      className: "bg-[#C3F55B]/15 text-[#C3F55B] ring-1 ring-[#C3F55B]/35",
    };
  }
  if (fit === "bisa_nego") {
    return {
      label: "Bisa Nego",
      className: "bg-[#FBBF24]/15 text-[#FBBF24] ring-1 ring-[#FBBF24]/35",
    };
  }
  if (fit === "di_bawah_tier") {
    return {
      label: "Di Bawah Tier",
      className: "bg-[#FB7185]/15 text-[#FDA4AF] ring-1 ring-[#FB7185]/35",
    };
  }
  return {
    label: "Perlu Cek",
    className: "bg-[#1E2230] text-[#CBD5E1]",
  };
}

function normalizeMatchResponse(
  raw: Record<string, unknown>,
  fallbackRunId: string,
): BrandMatchResponse {
  const candidatesRaw = Array.isArray(raw.candidate_brands)
    ? raw.candidate_brands
    : [];
  const candidate_brands: BrandCandidate[] = candidatesRaw
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object",
    )
    .map((item) => {
      const sb =
        item.score_breakdown && typeof item.score_breakdown === "object"
          ? (item.score_breakdown as Record<string, unknown>)
          : {};
      const fitRaw = String(item.budget_fit ?? "perlu_cek");
      const budget_fit: BrandCandidate["budget_fit"] =
        fitRaw === "cocok" ||
        fitRaw === "bisa_nego" ||
        fitRaw === "di_bawah_tier"
          ? fitRaw
          : "perlu_cek";

      const rawLat =
        typeof item.lat === "number" && Number.isFinite(item.lat)
          ? item.lat
          : null;
      const rawLng =
        typeof item.lng === "number" && Number.isFinite(item.lng)
          ? item.lng
          : null;
      const rawDist =
        typeof item.distance_km === "number" &&
        Number.isFinite(item.distance_km)
          ? item.distance_km
          : null;
      const explicitHasLoc =
        typeof item.has_location === "boolean" ? item.has_location : null;
      const hasLocation =
        explicitHasLoc !== null
          ? explicitHasLoc &&
            rawLat !== null &&
            rawLng !== null &&
            !(rawLat === 0 && rawLng === 0)
          : rawLat !== null &&
            rawLng !== null &&
            !(rawLat === 0 && rawLng === 0);

      const rawHistAmt =
        typeof item.historical_amount === "number" &&
        Number.isFinite(item.historical_amount)
          ? item.historical_amount
          : null;

      return {
        id: String(item.id ?? ""),
        brand_code: String(item.brand_code ?? ""),
        name: String(item.name ?? "Merek Tanpa Nama"),
        category: String(item.category ?? "Lainnya"),
        sub_category: String(item.sub_category ?? ""),
        city: String(item.city ?? "Semarang"),
        lat: hasLocation ? rawLat : null,
        lng: hasLocation ? rawLng : null,
        distance_km: hasLocation ? rawDist : null,
        budget_min: typeof item.budget_min === "number" ? item.budget_min : 0,
        budget_max: typeof item.budget_max === "number" ? item.budget_max : 0,
        budget_fit,
        matched_tier:
          typeof item.matched_tier === "string" ? item.matched_tier : null,
        target_age_min:
          typeof item.target_age_min === "number" ? item.target_age_min : 0,
        target_age_max:
          typeof item.target_age_max === "number" ? item.target_age_max : 100,
        target_interests: Array.isArray(item.target_interests)
          ? item.target_interests.map(String)
          : [],
        target_spending_tiers: Array.isArray(item.target_spending_tiers)
          ? item.target_spending_tiers.map(String)
          : [],
        sandbox_email:
          typeof item.sandbox_email === "string" ? item.sandbox_email : "",
        is_synthetic:
          typeof item.is_synthetic === "boolean" ? item.is_synthetic : true,
        fit_score: typeof item.fit_score === "number" ? item.fit_score : 0,
        score_breakdown: {
          interest: typeof sb.interest === "number" ? sb.interest : 0,
          age: typeof sb.age === "number" ? sb.age : 0,
          spending: typeof sb.spending === "number" ? sb.spending : 0,
          category: typeof sb.category === "number" ? sb.category : 0,
          distance: typeof sb.distance === "number" ? sb.distance : 0,
        },
        osm_verified: Boolean(item.osm_verified),
        has_conflict: Boolean(item.has_conflict),
        conflict_with_codes: Array.isArray(item.conflict_with_codes)
          ? item.conflict_with_codes.map(String)
          : [],
        conflict_sub_category:
          typeof item.conflict_sub_category === "string"
            ? item.conflict_sub_category
            : null,
        exclusivity_note:
          typeof item.exclusivity_note === "string"
            ? item.exclusivity_note
            : null,
        is_previous_sponsor: Boolean(item.is_previous_sponsor),
        has_location: hasLocation,
        historical_tier:
          typeof item.historical_tier === "string"
            ? item.historical_tier
            : null,
        historical_amount: rawHistAmt,
      };
    })
    .filter((b) => b.id.length > 0);

  const conflictsRaw = Array.isArray(raw.conflict_groups)
    ? raw.conflict_groups
    : [];
  const conflict_groups: ConflictGroup[] = conflictsRaw
    .filter(
      (g): g is Record<string, unknown> => Boolean(g) && typeof g === "object",
    )
    .map((g) => ({
      sub_category: String(g.sub_category ?? ""),
      category: String(g.category ?? ""),
      brand_count: typeof g.brand_count === "number" ? g.brand_count : 0,
      brand_ids: Array.isArray(g.brand_ids) ? g.brand_ids.map(String) : [],
      brand_codes: Array.isArray(g.brand_codes)
        ? g.brand_codes.map(String)
        : [],
      brand_names: Array.isArray(g.brand_names)
        ? g.brand_names.map(String)
        : [],
      recommended_brand_id: String(g.recommended_brand_id ?? ""),
      recommended_brand_name: String(g.recommended_brand_name ?? ""),
      reason: String(g.reason ?? ""),
    }));

  const cc =
    raw.center_coords && typeof raw.center_coords === "object"
      ? (raw.center_coords as Record<string, unknown>)
      : null;

  return {
    run_id: String(raw.run_id ?? fallbackRunId),
    event_id: typeof raw.event_id === "string" ? raw.event_id : null,
    status: typeof raw.status === "string" ? raw.status : null,
    replan_count: typeof raw.replan_count === "number" ? raw.replan_count : 0,
    city: typeof raw.city === "string" ? raw.city : undefined,
    center_coords:
      cc && typeof cc.lat === "number" && typeof cc.lng === "number"
        ? {
            lat: cc.lat,
            lng: cc.lng,
            source: typeof cc.source === "string" ? cc.source : undefined,
          }
        : undefined,
    radius_meters:
      typeof raw.radius_meters === "number" ? raw.radius_meters : 5000,
    brands_source:
      typeof raw.brands_source === "string" ? raw.brands_source : undefined,
    geo_source: typeof raw.geo_source === "string" ? raw.geo_source : null,
    source: typeof raw.source === "string" ? raw.source : undefined,
    osm_places_count:
      typeof raw.osm_places_count === "number"
        ? raw.osm_places_count
        : undefined,
    total_matched:
      typeof raw.total_matched === "number"
        ? raw.total_matched
        : candidate_brands.length,
    total_available_in_radius:
      typeof raw.total_available_in_radius === "number"
        ? raw.total_available_in_radius
        : undefined,
    needs_replan: Boolean(raw.needs_replan),
    suggested_radius_meters:
      typeof raw.suggested_radius_meters === "number"
        ? raw.suggested_radius_meters
        : undefined,
    candidate_brands,
    conflict_groups,
  };
}

async function parseApiError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as {
      detail?: string | { message?: string };
    };
    if (typeof body.detail === "string") return body.detail;
    if (body.detail && typeof body.detail === "object" && body.detail.message) {
      return body.detail.message;
    }
  } catch {
    // Abaikan jika respons bukan JSON
  }
  return `Permintaan gagal (status ${res.status}).`;
}

export default function BrandCompare({
  apiBaseUrl = DEFAULT_API_BASE,
  runId = null,
  eventCity = null,
  eventCategories = [],
  targetFund = null,
  venueLat = null,
  venueLng = null,
  venueName = null,
  initialData = null,
  onMatchReady,
  onNextStep,
  onPreviewChange,
}: BrandCompareProps) {
  const baseUrl = apiBaseUrl.replace(/\/$/, "");
  const hasLiveRun = Boolean(runId && !runId.startsWith("demo-"));

  const [matchData, setMatchData] = useState<BrandMatchResponse | null>(
    initialData,
  );
  const [isPreview, setIsPreview] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialData
      ? initialData.candidate_brands.slice(0, 3).map((b) => b.id)
      : [],
  );
  const [focusedBrandId, setFocusedBrandId] = useState<string | null>(
    () => initialData?.candidate_brands[0]?.id ?? null,
  );
  const [activeRadiusMeters, setActiveRadiusMeters] = useState<5000 | 10000>(
    () => (initialData && initialData.radius_meters > 5000 ? 10000 : 5000),
  );

  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [onlyConflict, setOnlyConflict] = useState(false);
  const [onlyPrevious, setOnlyPrevious] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("fit_desc");

  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const isAutoLoading = Boolean(
    hasLiveRun && !matchData && !isPreview && !errorMsg,
  );

  useEffect(() => {
    if (!hasLiveRun || initialData || isPreview) return;
    let cancelled = false;

    async function loadLive() {
      try {
        const res = await fetch(
          `${baseUrl}/api/brands/match/${encodeURIComponent(runId!)}`,
        );
        if (!res.ok) throw new Error(await parseApiError(res));
        const raw = (await res.json()) as Record<string, unknown>;
        const normalized = normalizeMatchResponse(raw, runId!);
        if (!cancelled) {
          setIsPreview(false);
          onPreviewChange?.(false);
          setMatchData(normalized);
          setSelectedIds(
            normalized.candidate_brands.slice(0, 3).map((b) => b.id),
          );
          setFocusedBrandId(normalized.candidate_brands[0]?.id ?? null);
          setActiveRadiusMeters(
            normalized.radius_meters > 5000 ? 10000 : 5000,
          );
          setErrorMsg(null);
          onMatchReady?.(normalized);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Gagal memuat kandidat merek dari /api/brands/match.",
          );
        }
      }
    }

    void loadLive();
    return () => {
      cancelled = true;
    };
  }, [
    baseUrl,
    hasLiveRun,
    initialData,
    isPreview,
    onMatchReady,
    onPreviewChange,
    runId,
  ]);

  const handleOpenPreview = useCallback(() => {
    setErrorMsg(null);
    setStatusMsg(
      "Menampilkan pratinjau 6 merek sintetis di sekitar Simpang Lima Semarang (termasuk bentrok kedai_kopi).",
    );
    setIsPreview(true);
    onPreviewChange?.(true);
    setMatchData(DEMO_BRAND_MATCH);
    setCategoryFilter("ALL");
    setOnlyConflict(false);
    setOnlyPrevious(false);
    setSearchQuery("");
    setSortBy("fit_desc");
    setSelectedIds(["uuid-brand-1", "uuid-brand-3", "uuid-brand-2"]);
    setFocusedBrandId("uuid-brand-1");
    setActiveRadiusMeters(10000);
  }, [onPreviewChange]);

  async function handleRefreshLive() {
    if (!hasLiveRun) {
      setErrorMsg(
        "Belum ada run_id live dari Modul 02. Jalankan agen AI terlebih dahulu atau gunakan Pratinjau Demo.",
      );
      return;
    }

    setErrorMsg(null);
    setStatusMsg(null);
    setIsLoadingLive(true);
    try {
      const res = await fetch(
        `${baseUrl}/api/brands/match/${encodeURIComponent(runId!)}?radius_meters=${activeRadiusMeters}&refresh=true`,
      );
      if (!res.ok) throw new Error(await parseApiError(res));
      const raw = (await res.json()) as Record<string, unknown>;
      const normalized = normalizeMatchResponse(raw, runId!);
      setIsPreview(false);
      onPreviewChange?.(false);
      setMatchData(normalized);
      setSelectedIds(normalized.candidate_brands.slice(0, 3).map((b) => b.id));
      setFocusedBrandId(normalized.candidate_brands[0]?.id ?? null);
      setStatusMsg(
        `Berhasil memuat ${normalized.candidate_brands.length} kandidat dari /api/brands/match (radius ${activeRadiusMeters / 1000} km).`,
      );
      onMatchReady?.(normalized);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memuat kandidat live dari backend Modul 03.",
      );
    } finally {
      setIsLoadingLive(false);
    }
  }

  function handleToggleCompare(brandId: string) {
    setErrorMsg(null);
    setSelectedIds((prev) => {
      if (prev.includes(brandId)) {
        return prev.filter((id) => id !== brandId);
      }
      if (prev.length >= 3) {
        setStatusMsg(
          "Maksimal 3 merek dapat dibandingkan berdampingan sekaligus. Hapus salah satu dulu.",
        );
        return prev;
      }
      return [...prev, brandId];
    });
    setFocusedBrandId(brandId);
  }

  function handleReviewConflicts() {
    setCategoryFilter("ALL");
    setOnlyPrevious(false);
    setOnlyConflict(true);
    setSearchQuery("");
    const firstConflict = matchData?.conflict_groups[0];
    if (firstConflict && firstConflict.brand_ids.length > 0) {
      setSelectedIds((prev) =>
        Array.from(new Set([...firstConflict.brand_ids, ...prev])).slice(0, 3),
      );
      setFocusedBrandId(firstConflict.brand_ids[0]);
    }
  }

  const handleSelectMapBrand = useCallback((brandId: string) => {
    setFocusedBrandId(brandId);
  }, []);

  const brandNameByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of matchData?.candidate_brands ?? []) {
      if (b.brand_code) {
        map.set(b.brand_code, cleanDisplayName(b.name));
      }
    }
    return map;
  }, [matchData]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>(eventCategories);
    for (const brand of matchData?.candidate_brands ?? []) {
      set.add(brand.category);
    }
    return ["ALL", ...Array.from(set)];
  }, [eventCategories, matchData]);

  const filteredBrands = useMemo(() => {
    const list = matchData?.candidate_brands ?? [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = list.filter((brand) => {
      if (categoryFilter !== "ALL" && brand.category !== categoryFilter) {
        return false;
      }
      if (onlyConflict && !brand.has_conflict) return false;
      if (onlyPrevious && !brand.is_previous_sponsor) return false;
      if (q) {
        const haystack =
          `${brand.name} ${brand.brand_code} ${brand.category} ${brand.sub_category}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === "distance_asc") {
        const da = hasValidDistance(a.distance_km)
          ? a.distance_km
          : Number.POSITIVE_INFINITY;
        const db = hasValidDistance(b.distance_km)
          ? b.distance_km
          : Number.POSITIVE_INFINITY;
        return da - db;
      }
      if (sortBy === "budget_desc") return b.budget_max - a.budget_max;
      return b.fit_score - a.fit_score;
    });
    return sorted;
  }, [categoryFilter, matchData, onlyConflict, onlyPrevious, searchQuery, sortBy]);

  const comparedBrands = useMemo(() => {
    if (!matchData) return [];
    const byId = new Map(matchData.candidate_brands.map((b) => [b.id, b]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((b): b is BrandCandidate => Boolean(b));
  }, [matchData, selectedIds]);

  const totalCandidates = matchData?.candidate_brands.length ?? 0;
  const avgFitScore = useMemo(() => {
    if (!matchData || matchData.candidate_brands.length === 0) return 0;
    const sum = matchData.candidate_brands.reduce(
      (acc, b) => acc + b.fit_score,
      0,
    );
    return Math.round((sum / matchData.candidate_brands.length) * 10) / 10;
  }, [matchData]);

  const totalMaxBudget = useMemo(() => {
    if (!matchData) return 0;
    return matchData.candidate_brands.reduce((acc, b) => acc + b.budget_max, 0);
  }, [matchData]);

  const effectiveTargetFund = targetFund ?? 25_000_000;
  const budgetCoveragePct =
    effectiveTargetFund > 0
      ? Math.round((totalMaxBudget / effectiveTargetFund) * 100)
      : 0;

  const conflictGroupCount = matchData?.conflict_groups.length ?? 0;
  const primaryConflict = matchData?.conflict_groups[0] ?? null;

  const in5kmCount = useMemo(
    () =>
      (matchData?.candidate_brands ?? []).filter(
        (b) => hasValidDistance(b.distance_km) && b.distance_km <= 5,
      ).length,
    [matchData],
  );
  const in10kmCount = useMemo(
    () =>
      (matchData?.candidate_brands ?? []).filter(
        (b) => hasValidDistance(b.distance_km) && b.distance_km <= 10,
      ).length,
    [matchData],
  );
  const previousCount = useMemo(
    () =>
      (matchData?.candidate_brands ?? []).filter((b) => b.is_previous_sponsor)
        .length,
    [matchData],
  );
  const unmappedCount = useMemo(
    () =>
      (matchData?.candidate_brands ?? []).filter((b) => !isMappedBrand(b))
        .length,
    [matchData],
  );
  const unmappedPrevCount = useMemo(
    () =>
      (matchData?.candidate_brands ?? []).filter(
        (b) => !isMappedBrand(b) && b.is_previous_sponsor,
      ).length,
    [matchData],
  );
  const hasAnyPreviousCompared = useMemo(
    () => comparedBrands.some((b) => b.is_previous_sponsor),
    [comparedBrands],
  );

  const centerLat =
    matchData?.center_coords?.lat ?? venueLat ?? DEFAULT_CENTER_LAT;
  const centerLng =
    matchData?.center_coords?.lng ?? venueLng ?? DEFAULT_CENTER_LNG;
  const displayVenue =
    venueName ??
    (eventCity || matchData?.city
      ? `Kawasan Simpang Lima ${eventCity ?? matchData?.city}`
      : DEFAULT_VENUE_NAME);

  const geoBadge = getGeoBadgeMeta(matchData?.geo_source);

  // Hitung nilai terbaik per baris untuk highlight Acid Lime pada matriks 03C
  const bestValues = useMemo(() => {
    if (comparedBrands.length === 0) return null;
    const validDistances = comparedBrands
      .map((b) => b.distance_km)
      .filter(hasValidDistance);
    return {
      fit_score: Math.max(...comparedBrands.map((b) => b.fit_score)),
      interest: Math.max(
        ...comparedBrands.map((b) => b.score_breakdown.interest),
      ),
      age: Math.max(...comparedBrands.map((b) => b.score_breakdown.age)),
      spending: Math.max(
        ...comparedBrands.map((b) => b.score_breakdown.spending),
      ),
      category: Math.max(
        ...comparedBrands.map((b) => b.score_breakdown.category),
      ),
      distanceScore: Math.max(
        ...comparedBrands.map((b) => b.score_breakdown.distance),
      ),
      distanceKm:
        validDistances.length > 0 ? Math.min(...validDistances) : null,
      budgetMax: Math.max(...comparedBrands.map((b) => b.budget_max)),
    };
  }, [comparedBrands]);

  return (
    <section className="flex flex-col gap-4">
      {/* Notifikasi Error / Status */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-4 py-3 text-xs text-[#FECDD3]"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#FB7185]" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && !errorMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C3F55B]/30 bg-[#C3F55B]/10 px-4 py-2.5 text-xs text-[#E5FBB3]">
          <span className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-[#C3F55B]" />
            <span>{statusMsg}</span>
          </span>
          {isPreview && (
            <span className="rounded-full bg-[#C3F55B]/20 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#C3F55B]">
              Mode Pratinjau
            </span>
          )}
        </div>
      )}

      {/* Top 4-Column Bento KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">
              Total Kandidat Cocok
            </span>
            <Layers className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums text-[#F8FAFC] sm:text-[34px]">
            {matchData ? totalCandidates : "—"}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            {matchData
              ? unmappedCount > 0
                ? `${in5kmCount} dalam 5 km · ${unmappedCount} tanpa pin peta`
                : `Profil B2B · ${in5kmCount} dalam 5 km`
              : "Siap membaca Direktori Merek"}
          </p>
        </div>

        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">
              Rata-Rata Fit Score
            </span>
            <Compass className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums text-[#F8FAFC] sm:text-[34px]">
            {matchData ? (
              <>
                {formatScore(avgFitScore)}
                <span className="ml-1 font-mono text-sm font-medium text-[#94A3B8]">
                  /100
                </span>
              </>
            ) : (
              "—"
            )}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            Bobot deterministik (30/20/20/15/15)
          </p>
        </div>

        <div className="sponsy-card-cobalt @container flex min-w-0 flex-col justify-between rounded-2xl p-4 @3xs:p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0 text-xs font-medium leading-snug text-[#CBD5E1]">
              Potensi Anggaran Maks.
            </span>
            {matchData && (
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#C3F55B] px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#090A0F] @3xs:px-2.5 @3xs:text-[11px]">
                {budgetCoveragePct}% target
              </span>
            )}
          </div>
          <p className="mt-3 whitespace-nowrap text-[20px] font-bold leading-tight tracking-tight tabular-nums text-[#F8FAFC] @3xs:text-[24px] @xs:text-[30px]">
            {matchData ? formatRupiah(totalMaxBudget) : "—"}
          </p>
          <p className="mt-2 text-[11px] text-[#CBD5E1]">
            {matchData
              ? `Akumulasi plafon ${totalCandidates} merek terverifikasi`
              : "Dari plafon anggaran kandidat"}
          </p>
        </div>

        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">
              Grup Bentrok Eksklusivitas
            </span>
            <AlertTriangle
              className={`h-4 w-4 ${conflictGroupCount > 0 ? "text-[#FB7185]" : "text-[#64748B]"}`}
              aria-hidden="true"
            />
          </div>
          <p
            className={`mt-3 text-3xl font-bold tracking-tight tabular-nums sm:text-[34px] ${
              conflictGroupCount > 0 ? "text-[#FB7185]" : "text-[#F8FAFC]"
            }`}
          >
            {matchData ? conflictGroupCount : "—"}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            {primaryConflict ? (
              <>
                Sub-kategori{" "}
                <code className="rounded bg-[#FB7185]/15 px-1 py-0.5 font-mono text-[10px] text-[#FDA4AF]">
                  {primaryConflict.sub_category}
                </code>
                {conflictGroupCount > 1 ? ` +${conflictGroupCount - 1} grup` : ""}
              </>
            ) : (
              "Tidak ada konflik sub-kategori"
            )}
          </p>
        </div>
      </div>

      {/* Empty State bila belum ada run live atau pratinjau */}
      {!matchData && !isAutoLoading && (
        <div className="sponsy-card flex flex-col items-center justify-center rounded-2xl border-dashed border-[#272D40] px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2563EB]/15 text-[#60A5FA] ring-1 ring-[#3B82F6]/30">
            <Radar className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[#F8FAFC]">
            Live Map & Direktori Merek Siap Dimuat
          </h2>
          <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-[#94A3B8]">
            Aktifkan <strong className="text-[#F8FAFC]">Pratinjau Demo</strong>{" "}
            untuk mengeksplorasi peta interaktif Simpang Lima Semarang, cincin
            radius <span className="font-mono text-[#60A5FA]">5 km</span> /{" "}
            <span className="font-mono text-[#FBBF24]">10 km</span>, dan deteksi
            konflik <span className="font-mono text-[#FDA4AF]">kedai_kopi</span>{" "}
            sambil menunggu <code className="font-mono">run_id</code> live dari
            Modul 02.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={handleOpenPreview}
              className="sponsy-glow-btn inline-flex items-center gap-1.5 rounded-full bg-[#C3F55B] px-5 py-2.5 text-xs font-bold text-[#090A0F] transition hover:bg-[#D4F982]"
            >
              <span>Pratinjau Demo & Live Map</span>
              <ArrowUpRight className="h-4 w-4" strokeWidth={2.25} />
            </button>
            <button
              type="button"
              onClick={() => void handleRefreshLive()}
              disabled={isLoadingLive}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#272D40] bg-[#151822] px-4 py-2.5 text-xs font-semibold text-[#E2E8F0] transition hover:border-[#475569] hover:bg-[#1E2230] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoadingLive ? "animate-spin" : ""}`}
              />
              <span>Muat Live API</span>
            </button>
          </div>
        </div>
      )}

      {isAutoLoading && (
        <div className="sponsy-card flex items-center gap-3 rounded-2xl px-5 py-4 text-xs text-[#93C5FD]">
          <RefreshCw className="h-4 w-4 animate-spin" />
          <span>
            Memuat kandidat merek dari{" "}
            <code className="font-mono">/api/brands/match/{runId}</code>...
          </span>
        </div>
      )}

      {/* Main Content */}
      {matchData && (
        <>
          {/* Coral-Rose Conflict Banner */}
          {primaryConflict && (
            <div className="flex flex-col gap-3 rounded-2xl border border-[#FB7185]/45 bg-[#FB7185]/[0.07] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5 text-xs text-[#FFE4E6]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FB7185]" />
                <p>
                  <strong className="font-semibold text-[#FDA4AF]">
                    Bentrok Eksklusivitas:{" "}
                    <code className="rounded bg-[#FB7185]/15 px-1.5 py-0.5 font-mono text-[11px] text-[#FDA4AF]">
                      {primaryConflict.sub_category}
                    </code>
                    {conflictGroupCount > 1
                      ? ` (+${conflictGroupCount - 1} grup lain)`
                      : ""}
                  </strong>{" "}
                  —{" "}
                  {primaryConflict.brand_names
                    .map(cleanDisplayName)
                    .join(" vs ")}{" "}
                  perlu validasi panitia sebelum pengiriman.
                </p>
              </div>
              <button
                type="button"
                onClick={handleReviewConflicts}
                className="inline-flex shrink-0 items-center justify-center gap-1 rounded-full border border-[#FB7185]/50 bg-[#090A0F]/60 px-3.5 py-1.5 text-[11px] font-semibold text-[#FDA4AF] transition hover:bg-[#FB7185]/15"
              >
                <span>Tinjau Pasangan Bentrok</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Filter & Search Toolbar */}
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {categoryOptions.map((cat) => {
                const active =
                  !onlyConflict && !onlyPrevious && categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setOnlyConflict(false);
                      setOnlyPrevious(false);
                      setCategoryFilter(cat);
                    }}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "border-[#C3F55B] bg-[#C3F55B] font-bold text-[#090A0F]"
                        : "border-[#1E2230] bg-[#101218] text-[#CBD5E1] hover:border-[#334155]"
                    }`}
                  >
                    {cat === "ALL" ? "Semua" : cat}
                  </button>
                );
              })}

              <button
                type="button"
                aria-pressed={onlyConflict}
                onClick={() => setOnlyConflict((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                  onlyConflict
                    ? "border-[#FB7185] bg-[#FB7185]/20 text-[#FFE4E6]"
                    : "border-[#FB7185]/40 bg-[#FB7185]/[0.06] text-[#FDA4AF] hover:bg-[#FB7185]/15"
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#FB7185]" />
                <span>Hanya Konflik</span>
              </button>

              {previousCount > 0 && (
                <button
                  type="button"
                  aria-pressed={onlyPrevious}
                  onClick={() => setOnlyPrevious((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    onlyPrevious
                      ? "border-[#FBBF24] bg-[#FBBF24]/20 text-[#FEF3C7]"
                      : "border-[#FBBF24]/40 bg-[#FBBF24]/[0.06] text-[#FDE68A] hover:bg-[#FBBF24]/15"
                  }`}
                >
                  <History className="h-3 w-3" aria-hidden="true" />
                  <span>Sponsor Lama ({previousCount})</span>
                </button>
              )}

              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] font-medium ${
                  geoBadge.isLive
                    ? "border-[#C3F55B]/40 bg-[#C3F55B]/10 text-[#C3F55B]"
                    : "border-[#FBBF24]/40 bg-[#FBBF24]/10 text-[#FBBF24]"
                }`}
              >
                <Database className="h-3 w-3" aria-hidden="true" />
                <span>{geoBadge.label}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-56 sm:flex-none">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari merek atau sub-kategori..."
                  className="w-full rounded-xl border border-[#1E2230] bg-[#101218] py-1.5 pl-8 pr-3 text-xs text-[#F8FAFC] outline-none transition placeholder:text-[#64748B] focus:border-[#3B82F6]"
                />
              </div>

              <select
                aria-label="Urutkan kandidat merek"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="rounded-xl border border-[#1E2230] bg-[#101218] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] outline-none transition focus:border-[#3B82F6]"
              >
                <option value="fit_desc">Fit Score Tertinggi</option>
                <option value="distance_asc">Jarak Terdekat</option>
                <option value="budget_desc">Anggaran Tertinggi</option>
              </select>

              <button
                type="button"
                onClick={() => void handleRefreshLive()}
                disabled={isLoadingLive}
                title="Muat ulang data dari backend"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#272D40] bg-[#151822] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition hover:border-[#475569] hover:text-[#F8FAFC] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingLive ? "animate-spin" : ""}`}
                />
                <span className="hidden sm:inline">Live</span>
              </button>
            </div>
          </div>

          {/* Asymmetric 2-Column Hero Workspace: 03A Live Map + 03B Candidate List */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* LEFT — 03A Peta Sebaran Sponsor (Live Map) */}
            <div className="sponsy-card flex flex-col gap-3 rounded-2xl p-4 sm:p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <span className="font-mono text-xs font-bold text-[#3B82F6]">
                    03A
                  </span>
                  <span>Peta Sebaran Sponsor (Live Map)</span>
                </h2>
                <span className="flex items-center gap-1.5 font-mono text-[11px] text-[#94A3B8]">
                  <MapPin className="h-3.5 w-3.5 text-[#60A5FA]" />
                  <span>
                    {displayVenue} ({centerLat.toFixed(4)},{" "}
                    {centerLng.toFixed(4)})
                  </span>
                </span>
              </div>

              <div className="relative isolate z-0 overflow-hidden rounded-xl">
                <SponsorMap
                  centerLat={centerLat}
                  centerLng={centerLng}
                  venueName={displayVenue}
                  activeRadiusMeters={activeRadiusMeters}
                  brands={filteredBrands}
                  conflictGroups={matchData.conflict_groups}
                  selectedIds={selectedIds}
                  focusedBrandId={focusedBrandId}
                  onSelectBrand={handleSelectMapBrand}
                />

                {/* Floating Radius Toggle Pill (Top-Right) */}
                <div className="absolute right-3 top-3 z-[400] flex items-center rounded-full border border-[#272D40] bg-[#090A0F]/90 p-1 backdrop-blur-md">
                  <button
                    type="button"
                    aria-pressed={activeRadiusMeters === 5000}
                    onClick={() => setActiveRadiusMeters(5000)}
                    className={`rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition ${
                      activeRadiusMeters === 5000
                        ? "bg-[#2563EB] text-white"
                        : "text-[#94A3B8] hover:text-[#F8FAFC]"
                    }`}
                  >
                    5 km ({in5kmCount})
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeRadiusMeters === 10000}
                    onClick={() => setActiveRadiusMeters(10000)}
                    className={`rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition ${
                      activeRadiusMeters === 10000
                        ? "bg-[#2563EB] text-white"
                        : "text-[#94A3B8] hover:text-[#F8FAFC]"
                    }`}
                  >
                    10 km ({in10kmCount})
                  </button>
                </div>

                {/* Floating Legend Strip (Bottom-Left) */}
                <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-3 rounded-full border border-[#272D40] bg-[#090A0F]/90 px-3.5 py-1.5 text-[10px] font-medium text-[#CBD5E1] backdrop-blur-md">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full border-2 border-[#2563EB] bg-[#F8FAFC]" />
                    Venue
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#C3F55B]" />
                    Terpilih
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#3B82F6]" />
                    Standar
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#FBBF24]" />
                    Sponsor Lama
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#FB7185]" />
                    Konflik
                  </span>
                </div>
              </div>
              {unmappedCount > 0 && (
                <p className="flex items-center gap-1.5 text-[11px] text-[#FDE68A]">
                  <MapPinOff className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
                  <span>
                    {unmappedPrevCount > 0 &&
                    unmappedPrevCount === unmappedCount
                      ? `+${unmappedPrevCount} sponsor tahun lalu tanpa lokasi peta — tetap tercantum di daftar kandidat kanan.`
                      : `+${unmappedCount} kandidat tanpa lokasi peta — tetap tercantum di daftar kandidat kanan.`}
                  </span>
                </p>
              )}
            </div>

            {/* RIGHT — 03B Daftar Kandidat */}
            <div className="sponsy-card flex flex-col gap-3 rounded-2xl p-4 sm:p-5 lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <span className="font-mono text-xs font-bold text-[#3B82F6]">
                    03B
                  </span>
                  <span>Daftar Kandidat</span>
                </h2>
                <span className="font-mono text-[11px] text-[#94A3B8]">
                  {filteredBrands.length}/{totalCandidates} merek ·{" "}
                  <span className="text-[#C3F55B]">
                    {selectedIds.length}/3 dibandingkan
                  </span>
                </span>
              </div>

              {filteredBrands.length === 0 ? (
                <div className="flex h-[430px] flex-col items-center justify-center rounded-xl border border-dashed border-[#272D40] px-4 text-center">
                  <p className="text-xs font-medium text-[#CBD5E1]">
                    Tidak ada kandidat yang cocok dengan filter saat ini.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter("ALL");
                      setOnlyConflict(false);
                      setOnlyPrevious(false);
                      setSearchQuery("");
                    }}
                    className="mt-3 rounded-full border border-[#272D40] bg-[#151822] px-3 py-1.5 text-[11px] font-medium text-[#60A5FA] hover:border-[#3B82F6]"
                  >
                    Reset Filter
                  </button>
                </div>
              ) : (
                <div className="flex max-h-[430px] flex-col gap-2.5 overflow-y-auto pr-1">
                  {filteredBrands.map((brand) => {
                    const isSelected = selectedIds.includes(brand.id);
                    const isFocused = brand.id === focusedBrandId;
                    const noLocation = !isMappedBrand(brand);
                    const outside5km =
                      hasValidDistance(brand.distance_km) &&
                      brand.distance_km > 5;
                    const rivalLabels = brand.conflict_with_codes.map(
                      (code) => brandNameByCode.get(code) ?? code,
                    );

                    return (
                      <article
                        key={brand.id}
                        onClick={() => setFocusedBrandId(brand.id)}
                        className={`cursor-pointer rounded-xl border p-3.5 transition ${
                          isFocused
                            ? "border-[#3B82F6]/70 bg-[#151A28] shadow-[0_0_20px_-10px_rgba(59,130,246,0.9)]"
                            : isSelected
                              ? "border-[#2A334A] bg-[#131620] hover:border-[#3B82F6]/50"
                              : "border-[#1E2230] bg-[#0B0D13] hover:border-[#2E3548]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="truncate text-[13px] font-semibold text-[#F8FAFC]">
                                {cleanDisplayName(brand.name)}
                              </h3>
                              {brand.is_previous_sponsor && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#FBBF24]/15 px-2 py-0.5 text-[10px] font-semibold text-[#FDE68A] ring-1 ring-[#FBBF24]/35">
                                  <History className="h-2.5 w-2.5" />
                                  Sponsor Lama
                                </span>
                              )}
                              {brand.has_conflict && (
                                <span className="rounded-full bg-[#FB7185]/15 px-2 py-0.5 text-[10px] font-semibold text-[#FDA4AF] ring-1 ring-[#FB7185]/35">
                                  Konflik
                                </span>
                              )}
                              {noLocation && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#1E2230] px-2 py-0.5 font-mono text-[10px] text-[#94A3B8]">
                                  <MapPinOff className="h-2.5 w-2.5" />
                                  Tanpa pin peta
                                </span>
                              )}
                              {outside5km && (
                                <span className="rounded-full bg-[#FBBF24]/15 px-2 py-0.5 font-mono text-[10px] font-medium text-[#FBBF24] ring-1 ring-[#FBBF24]/30">
                                  Radius 10 km
                                </span>
                              )}
                            </div>
                            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#94A3B8]">
                              <span>{brand.category}</span>
                              <span className="text-[#475569]">·</span>
                              <span>
                                {formatSubCategory(brand.sub_category)}
                              </span>
                              <span className="text-[#475569]">·</span>
                              <span className="font-mono tabular-nums text-[#CBD5E1]">
                                {formatDistance(brand.distance_km)}
                              </span>
                              <span className="text-[#475569]">·</span>
                              <span className="font-mono tabular-nums text-[#E2E8F0]">
                                {formatBudgetRangeShort(
                                  brand.budget_min,
                                  brand.budget_max,
                                )}
                              </span>
                            </p>
                            {brand.has_conflict && rivalLabels.length > 0 && (
                              <p className="mt-1 text-[10px] text-[#FDA4AF]/90">
                                Bentrok dengan: {rivalLabels.join(", ")}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <div className="text-right">
                              <span className="block font-mono text-xs font-bold tabular-nums text-[#F8FAFC]">
                                Fit {formatScore(brand.fit_score)}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleCompare(brand.id);
                              }}
                              aria-label={
                                isSelected
                                  ? `Hapus ${brand.name} dari perbandingan`
                                  : `Tambahkan ${brand.name} ke perbandingan`
                              }
                              className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                                isSelected && isFocused
                                  ? "sponsy-glow-btn bg-[#C3F55B] text-[#090A0F] hover:bg-[#D4F982]"
                                  : isSelected
                                    ? "bg-[#F8FAFC] text-[#090A0F] hover:bg-[#E2E8F0]"
                                    : "border border-[#272D40] bg-[#151822] text-[#CBD5E1] hover:border-[#60A5FA] hover:text-[#F8FAFC]"
                              }`}
                            >
                              {isSelected ? (
                                <ArrowUpRight
                                  className="h-3.5 w-3.5"
                                  strokeWidth={2.5}
                                />
                              ) : (
                                <Plus className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#1E2230]">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isSelected
                                  ? isFocused
                                    ? "bg-gradient-to-r from-[#2563EB] to-[#C3F55B]"
                                    : "bg-[#3B82F6]"
                                  : "bg-[#334155]"
                              }`}
                              style={{
                                width: `${Math.min(100, brand.fit_score)}%`,
                              }}
                            />
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleCompare(brand.id);
                            }}
                            className={`shrink-0 text-[10px] font-medium transition ${
                              isSelected
                                ? "inline-flex items-center gap-1 text-[#93C5FD]"
                                : "text-[#94A3B8] hover:text-[#F8FAFC]"
                            }`}
                          >
                            {isSelected ? (
                              <>
                                <Check className="h-3 w-3" />
                                Sedang Dibandingkan
                              </>
                            ) : (
                              "+ Bandingkan"
                            )}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* BOTTOM FULL-WIDTH — 03C Perbandingan Berdampingan (maks. 3 merek) */}
          <div className="sponsy-card rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2230] pb-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                <span className="font-mono text-xs font-bold text-[#3B82F6]">
                  03C
                </span>
                <span>
                  Perbandingan Berdampingan ({comparedBrands.length}/3 Merek)
                </span>
              </h2>
              <span className="font-mono text-[11px] text-[#94A3B8]">
                Nilai terbaik tiap baris disorot{" "}
                <span className="text-[#C3F55B]">Acid Lime</span>
              </span>
            </div>

            {comparedBrands.length === 0 || !bestValues ? (
              <p className="py-8 text-center text-xs text-[#94A3B8]">
                Pilih minimal 1 kandidat merek (maksimal 3) di panel{" "}
                <span className="font-mono text-[#60A5FA]">03B</span> untuk
                membandingkan rincian skor deterministiknya.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1E2230] text-[11px] text-[#94A3B8]">
                      <th className="w-56 py-3 pr-4 font-medium">
                        Parameter Penilaian
                      </th>
                      {comparedBrands.map((brand) => (
                        <th key={brand.id} className="px-4 py-3 font-semibold">
                          <div className="flex items-center gap-1.5 text-[#F8FAFC]">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                brand.has_conflict
                                  ? "bg-[#FB7185]"
                                  : brand.is_previous_sponsor
                                    ? "bg-[#FBBF24]"
                                    : "bg-[#C3F55B]"
                              }`}
                            />
                            <span>{cleanDisplayName(brand.name)}</span>
                            <span className="font-mono text-[11px] font-medium text-[#94A3B8]">
                              ({formatScore(brand.fit_score)})
                            </span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2230]/80">
                    <tr>
                      <td className="py-3 pr-4 font-medium text-[#CBD5E1]">
                        Fit Score Total
                      </td>
                      {comparedBrands.map((brand) => {
                        const isBest = brand.fit_score === bestValues.fit_score;
                        return (
                          <td
                            key={brand.id}
                            className={`px-4 py-3 font-mono text-sm font-bold tabular-nums ${
                              isBest ? "text-[#C3F55B]" : "text-[#F8FAFC]"
                            }`}
                          >
                            {formatScore(brand.fit_score)}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 pr-4 text-[#94A3B8]">
                        Minat Audiens{" "}
                        <span className="font-mono text-[10px]">(maks 30)</span>
                      </td>
                      {comparedBrands.map((brand) => {
                        const val = brand.score_breakdown.interest;
                        return (
                          <td
                            key={brand.id}
                            className={`px-4 py-2.5 font-mono tabular-nums ${
                              val === bestValues.interest
                                ? "font-semibold text-[#C3F55B]"
                                : "text-[#E2E8F0]"
                            }`}
                          >
                            {formatScore(val)}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 pr-4 text-[#94A3B8]">
                        Rentang Usia{" "}
                        <span className="font-mono text-[10px]">(maks 20)</span>
                      </td>
                      {comparedBrands.map((brand) => {
                        const val = brand.score_breakdown.age;
                        return (
                          <td
                            key={brand.id}
                            className={`px-4 py-2.5 font-mono tabular-nums ${
                              val === bestValues.age
                                ? "font-semibold text-[#C3F55B]"
                                : "text-[#E2E8F0]"
                            }`}
                          >
                            {formatScore(val)}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 pr-4 text-[#94A3B8]">
                        Daya Beli / Spending{" "}
                        <span className="font-mono text-[10px]">(maks 20)</span>
                      </td>
                      {comparedBrands.map((brand) => {
                        const val = brand.score_breakdown.spending;
                        return (
                          <td
                            key={brand.id}
                            className={`px-4 py-2.5 font-mono tabular-nums ${
                              val === bestValues.spending
                                ? "font-semibold text-[#C3F55B]"
                                : "text-[#E2E8F0]"
                            }`}
                          >
                            {formatScore(val)}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 pr-4 text-[#94A3B8]">
                        Kesesuaian Kategori{" "}
                        <span className="font-mono text-[10px]">(maks 15)</span>
                      </td>
                      {comparedBrands.map((brand) => {
                        const val = brand.score_breakdown.category;
                        return (
                          <td
                            key={brand.id}
                            className={`px-4 py-2.5 font-mono tabular-nums ${
                              val === bestValues.category
                                ? "font-semibold text-[#C3F55B]"
                                : "text-[#E2E8F0]"
                            }`}
                          >
                            {formatScore(val)}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 pr-4 text-[#94A3B8]">
                        Kedekatan Jarak / Radius{" "}
                        <span className="font-mono text-[10px]">(maks 15)</span>
                      </td>
                      {comparedBrands.map((brand) => {
                        const val = brand.score_breakdown.distance;
                        return (
                          <td
                            key={brand.id}
                            className={`px-4 py-2.5 font-mono tabular-nums ${
                              val === bestValues.distanceScore
                                ? "font-semibold text-[#C3F55B]"
                                : "text-[#E2E8F0]"
                            }`}
                          >
                            {formatScore(val)}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 pr-4 text-[#94A3B8]">
                        Jarak ke Venue
                      </td>
                      {comparedBrands.map((brand) => (
                        <td
                          key={brand.id}
                          className={`px-4 py-2.5 font-mono tabular-nums ${
                            hasValidDistance(brand.distance_km) &&
                            bestValues.distanceKm !== null &&
                            brand.distance_km === bestValues.distanceKm
                              ? "font-semibold text-[#C3F55B]"
                              : hasValidDistance(brand.distance_km)
                                ? "text-[#E2E8F0]"
                                : "text-[#94A3B8]"
                          }`}
                        >
                          {formatDistance(brand.distance_km)}
                        </td>
                      ))}
                    </tr>

                    <tr>
                      <td className="py-2.5 pr-4 text-[#94A3B8]">
                        Rentang Anggaran
                      </td>
                      {comparedBrands.map((brand) => (
                        <td
                          key={brand.id}
                          className={`px-4 py-2.5 font-mono tabular-nums ${
                            brand.budget_max > 0 &&
                            brand.budget_max === bestValues.budgetMax
                              ? "font-semibold text-[#C3F55B]"
                              : "text-[#E2E8F0]"
                          }`}
                        >
                          {formatBudgetRangeShort(
                            brand.budget_min,
                            brand.budget_max,
                          )}
                        </td>
                      ))}
                    </tr>

                    <tr>
                      <td className="py-2.5 pr-4 text-[#94A3B8]">
                        Kecocokan Budget (Tier)
                      </td>
                      {comparedBrands.map((brand) => {
                        const badge = getBudgetFitBadge(brand.budget_fit);
                        return (
                          <td key={brand.id} className="px-4 py-2.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                            >
                              {badge.label}
                              {brand.matched_tier
                                ? ` · ${brand.matched_tier.split(" ")[0]}`
                                : ""}
                            </span>
                          </td>
                        );
                      })}
                    </tr>

                    {hasAnyPreviousCompared && (
                      <tr>
                        <td className="py-2.5 pr-4 text-[#94A3B8]">
                          Riwayat Sponsor
                        </td>
                        {comparedBrands.map((brand) => (
                          <td key={brand.id} className="px-4 py-2.5">
                            {brand.is_previous_sponsor ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#FBBF24]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#FDE68A] ring-1 ring-[#FBBF24]/35">
                                <History className="h-2.5 w-2.5" />
                                Tahun Lalu
                                {brand.historical_amount &&
                                brand.historical_amount > 0
                                  ? ` · ${formatRupiah(brand.historical_amount)}`
                                  : brand.historical_tier
                                    ? ` · ${brand.historical_tier}`
                                    : ""}
                              </span>
                            ) : (
                              <span className="text-[11px] text-[#64748B]">
                                Kandidat Baru
                              </span>
                            )}
                          </td>
                        ))}
                      </tr>
                    )}

                    <tr>
                      <td className="py-3 pr-4 text-[#94A3B8]">
                        Status Eksklusivitas
                      </td>
                      {comparedBrands.map((brand) => (
                        <td key={brand.id} className="px-4 py-3">
                          {brand.has_conflict ? (
                            <span className="inline-flex items-center rounded-full border border-[#FB7185]/45 bg-[#FB7185]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#FDA4AF]">
                              Bentrok
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-[#C3F55B] px-2.5 py-0.5 text-[10px] font-bold text-[#090A0F]">
                              Aman
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {onNextStep && (
              <div className="mt-4 flex items-center justify-end border-t border-[#1E2230] pt-3.5">
                <button
                  type="button"
                  onClick={onNextStep}
                  className="sponsy-glow-btn inline-flex items-center gap-1.5 rounded-full bg-[#C3F55B] px-4 py-2 text-xs font-bold text-[#090A0F] transition hover:bg-[#D4F982]"
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  <span>Lanjut ke 04/ Proposal & Inbox</span>
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.5} />
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}