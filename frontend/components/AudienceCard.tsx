"use client";

import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  type ChangeEvent,
  type FormEvent,
} from "react";
import dynamic from "next/dynamic";
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  MapPin,
  Percent,
  Plus,
  ShieldCheck,
  Tag,
  Utensils,
  X,
} from "lucide-react";

// Ubah daftar ini di satu tempat saja jika nanti ada penyesuaian kategori dari tim
export const CATEGORY_OPTIONS = [
  "F&B",
  "Gaya Hidup",
  "Fesyen",
  "Skincare",
  "Fintech",
  "Telekomunikasi",
] as const;

export interface EventData {
  id: string;
  title: string;
  event_type: string;
  city: string;
  venue_name?: string | null;
  venue_lat?: number | null;
  venue_lng?: number | null;
  capacity: number;
  target_fund: number;
  target_categories: string[];
  event_date?: string | null;
  is_demo: boolean;
  created_at?: string;
}

export interface CityStat {
  city: string;
  percentage: number;
}

export interface InterestStat {
  interest: string;
  percentage: number;
}

export interface AudienceSummary {
  event_id: string;
  total_attendees: number;
  age_distribution: Record<string, number>;
  top_cities: CityStat[];
  spending_tier_ratio: {
    low: number;
    mid: number;
    high: number;
  };
  top_interests: InterestStat[];
  dominant_persona: string;
}

export interface AppliedPricing {
  categories: string[];
  avg_cpm: number;
  avg_cpa: number;
  min_floor_ratio: number;
  max_cap_ratio: number;
  exclusivity_multiplier: number;
  is_exclusive: boolean;
  source: string;
}

export interface SponsorshipTier {
  tier_name: string;
  recommended_slots: number;
  recommended_price: number;
  floor_price: number;
  cap_price: number;
  estimated_impressions: number;
  estimated_claims: number;
  awareness_value: number;
  conversion_value: number;
  asset_value: number;
  exclusive_price: number;
  included_assets: string[];
}

export interface SponsorshipTiersResult {
  target_fund: number;
  total_attendees_used: number;
  applied_pricing: AppliedPricing;
  estimated_total_funding: number;
  target_coverage_pct: number;
  tiers: SponsorshipTier[];
}

export interface AudienceSummaryResponse {
  event: EventData;
  audience_summary: AudienceSummary;
  sponsorship_tiers: SponsorshipTiersResult;
}

interface UploadCsvResponse {
  event_id: string;
  filename: string;
  uploaded_count: number;
  skipped_count: number;
  sample_errors: string[];
}

export interface AudienceCardProps {
  /** URL backend FastAPI (default membaca NEXT_PUBLIC_API_URL atau localhost:8000) */
  apiBaseUrl?: string;
  /** Opsional: langsung muat ringkasan jika event sudah dibuat oleh halaman induk */
  initialEventId?: string;
  /** Opsional: langsung tampilkan data hasil fetch/SSR dari luar */
  initialData?: AudienceSummaryResponse | null;
  /** Opsional: dipanggil saat misi acara berhasil dibuat / dimuat */
  onEventReady?: (data: AudienceSummaryResponse) => void;
  /** Opsional: dipanggil saat pengguna klik panah lanjut ke Modul 02 */
  onNextStep?: () => void;
  /** Opsional: memberi tahu header SponsyWorkspace saat mode pratinjau aktif/nonaktif */
  onPreviewChange?: (active: boolean) => void;
}

// Data pratinjau selaras hasil live Supabase seed_audiences.py
const DEMO_PREVIEW_DATA: AudienceSummaryResponse = {
  event: {
    id: "demo-preview-local",
    title: "Festival Musik Indie Semarang",
    event_type: "Festival Musik / Kreatif",
    city: "Semarang",
    venue_name: "Kawasan Simpang Lima Semarang",
    venue_lat: -6.9932,
    venue_lng: 110.4203,
    capacity: 1500,
    target_fund: 25_000_000,
    target_categories: ["F&B", "Gaya Hidup"],
    event_date: "2027-02-20",
    is_demo: true,
  },
  audience_summary: {
    event_id: "demo-preview-local",
    total_attendees: 1500,
    age_distribution: {
      "17-20": 0.25,
      "21-25": 0.55,
      "26-35": 0.2,
    },
    top_cities: [
      { city: "Semarang", percentage: 78.4 },
      { city: "Ungaran", percentage: 5.6 },
      { city: "Salatiga", percentage: 4.8 },
      { city: "Kendal", percentage: 4.0 },
      { city: "Demak", percentage: 3.2 },
    ],
    spending_tier_ratio: {
      low: 0.2,
      mid: 0.58,
      high: 0.22,
    },
    top_interests: [
      { interest: "musik_indie", percentage: 88.7 },
      { interest: "kopi", percentage: 61.9 },
      { interest: "kuliner", percentage: 48.7 },
      { interest: "streetwear", percentage: 43.4 },
      { interest: "skincare", percentage: 33.3 },
      { interest: "fotografi", percentage: 22.9 },
    ],
    dominant_persona:
      "Mahasiswa Akhir & Content Creator di Semarang (21-25 thn), daya beli menengah",
  },
  sponsorship_tiers: {
    target_fund: 25_000_000,
    total_attendees_used: 1500,
    applied_pricing: {
      categories: ["F&B", "Gaya Hidup"],
      avg_cpm: 52_500,
      avg_cpa: 11_000,
      min_floor_ratio: 0.9,
      max_cap_ratio: 1.15,
      exclusivity_multiplier: 1.25,
      is_exclusive: false,
      source: "preview_simulation",
    },
    estimated_total_funding: 25_642_500,
    target_coverage_pct: 102.6,
    tiers: [
      {
        tier_name: "Title Partner",
        recommended_slots: 1,
        recommended_price: 10_192_500,
        floor_price: 9_173_250,
        cap_price: 11_721_375,
        estimated_impressions: 45_000,
        estimated_claims: 180,
        awareness_value: 2_362_500,
        conversion_value: 1_980_000,
        asset_value: 5_850_000,
        exclusive_price: 12_740_625,
        included_assets: [
          "1x Booth Utama (3x3m)",
          "1x Branding Panggung Utama",
          "1x Slot Ad-Libs MC",
          "1x Banner E-Ticket Digital",
        ],
      },
      {
        tier_name: "Activation Partner",
        recommended_slots: 2,
        recommended_price: 5_300_000,
        floor_price: 4_770_000,
        cap_price: 6_095_000,
        estimated_impressions: 20_000,
        estimated_claims: 100,
        awareness_value: 1_050_000,
        conversion_value: 1_100_000,
        asset_value: 3_150_000,
        exclusive_price: 6_625_000,
        included_assets: [
          "1x Booth Standar (2x2m)",
          "1x Slot Ad-Libs MC",
          "1x Banner E-Ticket Digital",
        ],
      },
      {
        tier_name: "Community Supporter",
        recommended_slots: 2,
        recommended_price: 2_425_000,
        floor_price: 2_182_500,
        cap_price: 2_788_750,
        estimated_impressions: 10_000,
        estimated_claims: 50,
        awareness_value: 525_000,
        conversion_value: 550_000,
        asset_value: 1_350_000,
        exclusive_price: 3_031_250,
        included_assets: [
          "1x Slot Ad-Libs MC",
          "1x Banner E-Ticket Digital",
        ],
      },
    ],
  },
};

const DEFAULT_API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

const VenuePickerMap = dynamic(() => import("./VenuePickerMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[220px] w-full items-center justify-center rounded-lg border border-[#1E2230] bg-[#101218] text-[11px] text-[#94A3B8]">
      Memuat peta lokasi...
    </div>
  ),
});

const AGE_COLORS = ["#3B82F6", "#C3F55B", "#64748B", "#818CF8", "#34D399"];

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("id-ID").format(value);
}

function formatPercent(value: number): string {
  return `${new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 1,
  }).format(value)}%`;
}

function buildPreviewWithExclusivity(
  base: AudienceSummaryResponse,
  isExclusive: boolean,
): AudienceSummaryResponse {
  const { applied_pricing, target_fund, tiers } = base.sponsorship_tiers;
  const adjustedTiers = tiers.map((tier) => {
    const fairValue =
      tier.awareness_value + tier.conversion_value + tier.asset_value;
    const price = isExclusive
      ? Math.round(fairValue * applied_pricing.exclusivity_multiplier)
      : fairValue;
    return {
      ...tier,
      recommended_price: price,
      floor_price: Math.round(price * applied_pricing.min_floor_ratio),
      cap_price: Math.round(price * applied_pricing.max_cap_ratio),
    };
  });

  const totalFunding = adjustedTiers.reduce(
    (sum, t) => sum + t.recommended_slots * t.recommended_price,
    0,
  );
  const coveragePct =
    target_fund > 0
      ? Math.round((totalFunding / target_fund) * 1000) / 10
      : 0;

  return {
    ...base,
    sponsorship_tiers: {
      ...base.sponsorship_tiers,
      applied_pricing: {
        ...applied_pricing,
        is_exclusive: isExclusive,
      },
      estimated_total_funding: totalFunding,
      target_coverage_pct: coveragePct,
      tiers: adjustedTiers,
    },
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

interface DonutSegment {
  label: string;
  pct: number;
  color: string;
  dashArray: string;
  dashOffset: number;
}

function AgeDonutChart({
  distribution,
}: {
  distribution: Record<string, number>;
}) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  const { segments, dominant } = useMemo(() => {
    const rawEntries = Object.entries(distribution)
      .map(([label, ratio]) => ({
        label,
        pct: Math.max(0, Math.round(ratio * 1000) / 10),
      }))
      .sort((a, b) => b.pct - a.pct);

    const total = rawEntries.reduce((sum, item) => sum + item.pct, 0) || 1;
    const computed = rawEntries.reduce<{
      accOffset: number;
      items: DonutSegment[];
    }>(
      (state, entry, index) => {
        const segmentLen = (entry.pct / total) * circumference;
        const gap = rawEntries.length > 1 ? 2 : 0;
        const visibleLen = Math.max(0, segmentLen - gap);
        return {
          accOffset: state.accOffset + segmentLen,
          items: [
            ...state.items,
            {
              label: entry.label,
              pct: entry.pct,
              color: AGE_COLORS[index % AGE_COLORS.length],
              dashArray: `${visibleLen} ${circumference - visibleLen}`,
              dashOffset: -state.accOffset,
            },
          ],
        };
      },
      { accOffset: 0, items: [] },
    );

    return {
      segments: computed.items,
      dominant: rawEntries[0] ?? { label: "-", pct: 0 },
    };
  }, [circumference, distribution]);

  return (
    <div className="flex flex-col items-center gap-3 2xl:flex-row 2xl:items-center 2xl:gap-4">
      <div className="relative h-28 w-28 shrink-0">
        <svg
          viewBox="0 0 120 120"
          className="h-full w-full -rotate-90"
          role="img"
          aria-label={`Distribusi usia dominan ${dominant.label} sebesar ${formatPercent(dominant.pct)}`}
        >
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#1E2230"
            strokeWidth="12"
          />
          {segments.map((seg) => (
            <circle
              key={seg.label}
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth="12"
              strokeDasharray={seg.dashArray}
              strokeDashoffset={seg.dashOffset}
              strokeLinecap="butt"
              className="transition-all duration-300"
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-lg font-bold leading-none tabular-nums text-[#F8FAFC]">
            {Math.round(dominant.pct)}%
          </span>
          <span className="mt-1 text-[10px] font-medium text-[#94A3B8]">
            {dominant.label}
          </span>
        </div>
      </div>

      <ul className="w-full space-y-2 text-xs">
        {segments.map((seg) => (
          <li key={seg.label} className="flex items-center justify-between gap-2">
            <span className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[#CBD5E1]">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: seg.color }}
              />
              <span>{seg.label}</span>
            </span>
            <span className="font-mono font-medium tabular-nums text-[#F8FAFC]">
              {formatPercent(seg.pct)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AudienceCard({
  apiBaseUrl = DEFAULT_API_BASE,
  initialEventId,
  initialData = null,
  onEventReady,
  onNextStep,
  onPreviewChange,
}: AudienceCardProps) {
  const baseUrl = apiBaseUrl.replace(/\/$/, "");

  const [summaryData, setSummaryData] =
    useState<AudienceSummaryResponse | null>(initialData);
  const [isPreview, setIsPreview] = useState(false);
  const [isExclusive, setIsExclusive] = useState(
    initialData?.sponsorship_tiers.applied_pricing.is_exclusive ?? false,
  );

  // State form misi acara (kosong di awal kecuali menerima initialData)
  const [title, setTitle] = useState(initialData?.event.title ?? "");
  const [eventType, setEventType] = useState(
    initialData?.event.event_type ?? "",
  );
  const [city, setCity] = useState(initialData?.event.city ?? "");
  const [venueName, setVenueName] = useState(
    initialData?.event.venue_name ?? "",
  );
  const [venueLat, setVenueLat] = useState(
    initialData?.event.venue_lat != null
      ? String(initialData.event.venue_lat)
      : "",
  );
  const [venueLng, setVenueLng] = useState(
    initialData?.event.venue_lng != null
      ? String(initialData.event.venue_lng)
      : "",
  );
  const [capacity, setCapacity] = useState(
    initialData?.event.capacity != null
      ? String(initialData.event.capacity)
      : "",
  );
  const [targetFund, setTargetFund] = useState(
    initialData?.event.target_fund != null
      ? String(initialData.event.target_fund)
      : "",
  );
  const [eventDate, setEventDate] = useState(
    initialData?.event.event_date ?? "",
  );
  const [selectedCategories, setSelectedCategories] = useState<string[]>(
    initialData?.event.target_categories?.length
      ? initialData.event.target_categories
      : [],
  );
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [showAllCategories, setShowAllCategories] = useState(
    !initialData?.event.target_categories?.length,
  );
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);
  const [showAllCities, setShowAllCities] = useState(false);
  const [mapResetKey, setMapResetKey] = useState(0);

  // Status proses & notifikasi
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingCsv, setIsUploadingCsv] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleSelectVenueLocation = useCallback((lat: number, lng: number) => {
    setVenueLat(lat.toFixed(6));
    setVenueLng(lng.toFixed(6));
  }, []);

  const handleSelectSearchPlace = useCallback(
    (place: { venueName?: string; city?: string }) => {
      if (place.venueName) setVenueName(place.venueName);
      if (place.city) setCity(place.city);
    },
    [],
  );

  useEffect(() => {
    if (!initialEventId) return;
    let cancelled = false;

    async function loadInitialEvent() {
      try {
        const res = await fetch(
          `${baseUrl}/api/events/${encodeURIComponent(initialEventId!)}/audience-summary?is_exclusive=false`,
        );
        if (!res.ok) throw new Error(await parseApiError(res));
        const json = (await res.json()) as AudienceSummaryResponse;
        if (!cancelled) {
          setSummaryData(json);
          setTitle(json.event.title);
          setEventType(json.event.event_type);
          setCity(json.event.city);
          setVenueName(json.event.venue_name ?? "");
          setVenueLat(
            json.event.venue_lat != null ? String(json.event.venue_lat) : "",
          );
          setVenueLng(
            json.event.venue_lng != null ? String(json.event.venue_lng) : "",
          );
          setCapacity(String(json.event.capacity));
          setTargetFund(String(json.event.target_fund));
          setEventDate(json.event.event_date ?? "");
          setSelectedCategories(json.event.target_categories ?? []);
          setShowAllCategories(false);
          setIsPreview(false);
          onPreviewChange?.(false);
          setIsExclusive(false);
          setErrorMsg(null);
          onEventReady?.(json);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Gagal memuat ringkasan audiens acara.",
          );
        }
      }
    }

    void loadInitialEvent();
    return () => {
      cancelled = true;
    };
  }, [baseUrl, initialEventId, onEventReady, onPreviewChange]);

  function toggleCategory(category: string) {
    if (selectedCategories.length === 0) {
      setShowAllCategories(true);
    }
    setSelectedCategories((prev) =>
      prev.includes(category)
        ? prev.filter((item) => item !== category)
        : [...prev, category],
    );
  }

  async function uploadCsvToEvent(
    eventId: string,
    file: File,
  ): Promise<UploadCsvResponse> {
    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch(
      `${baseUrl}/api/events/${encodeURIComponent(eventId)}/audiences/upload`,
      {
        method: "POST",
        body: formData,
      },
    );
    if (!res.ok) throw new Error(await parseApiError(res));
    return (await res.json()) as UploadCsvResponse;
  }

  async function fetchAudienceSummary(
    eventId: string,
    exclusiveFlag: boolean,
  ): Promise<AudienceSummaryResponse> {
    const res = await fetch(
      `${baseUrl}/api/events/${encodeURIComponent(eventId)}/audience-summary?is_exclusive=${exclusiveFlag}`,
    );
    if (!res.ok) throw new Error(await parseApiError(res));
    return (await res.json()) as AudienceSummaryResponse;
  }

  async function handleCsvInputChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".csv")) {
      setErrorMsg("Format file harus .csv.");
      return;
    }

    // Jika sedang membuka acara live di Supabase, langsung unggah ke acara aktif
    if (summaryData && !isPreview) {
      setErrorMsg(null);
      setStatusMsg(null);
      setIsUploadingCsv(true);
      try {
        const uploadResult = await uploadCsvToEvent(summaryData.event.id, file);
        const refreshed = await fetchAudienceSummary(
          summaryData.event.id,
          isExclusive,
        );
        setSummaryData(refreshed);
        setCsvFile(null);
        setStatusMsg(
          `${formatNumber(uploadResult.uploaded_count)} profil dari "${uploadResult.filename}" berhasil diunggah${
            uploadResult.skipped_count > 0
              ? ` (${uploadResult.skipped_count} baris dilewati)`
              : ""
          }.`,
        );
        onEventReady?.(refreshed);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal mengunggah file CSV.",
        );
      } finally {
        setIsUploadingCsv(false);
      }
      return;
    }

    // Jika belum ada acara live, simpan file untuk diunggah saat Simpan Misi diklik
    setErrorMsg(null);
    setCsvFile(file);
  }

  async function handleCreateEvent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const parsedCapacity = Number(capacity);
    const parsedTargetFund = Number(targetFund);

    if (!title.trim() || title.trim().length < 3) {
      setErrorMsg("Nama acara minimal 3 karakter.");
      return;
    }
    if (!city.trim()) {
      setErrorMsg("Kota acara wajib diisi.");
      return;
    }
    if (!Number.isFinite(parsedCapacity) || parsedCapacity <= 0) {
      setShowAdvancedFields(true);
      setErrorMsg("Kapasitas pengunjung wajib diisi dan lebih besar dari 0.");
      return;
    }
    if (!Number.isFinite(parsedTargetFund) || parsedTargetFund <= 0) {
      setErrorMsg("Target dana sponsor harus lebih besar dari 0.");
      return;
    }

    const hasLat = venueLat.trim() !== "";
    const hasLng = venueLng.trim() !== "";
    const parsedLat = hasLat ? Number(venueLat) : null;
    const parsedLng = hasLng ? Number(venueLng) : null;

    if (hasLat !== hasLng) {
      setShowAdvancedFields(true);
      setErrorMsg(
        "Lengkapi kedua koordinat (latitude dan longitude), atau kosongkan keduanya.",
      );
      return;
    }
    if (
      parsedLat !== null &&
      (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90)
    ) {
      setShowAdvancedFields(true);
      setErrorMsg("Latitude venue harus berada di antara -90 dan 90.");
      return;
    }
    if (
      parsedLng !== null &&
      (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180)
    ) {
      setShowAdvancedFields(true);
      setErrorMsg("Longitude venue harus berada di antara -180 dan 180.");
      return;
    }

    setIsSubmitting(true);
    try {
      const createRes = await fetch(`${baseUrl}/api/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          event_type: eventType.trim() || "Acara Umum",
          city: city.trim(),
          venue_name: venueName.trim() || null,
          venue_lat: parsedLat !== null ? Number(parsedLat.toFixed(6)) : null,
          venue_lng: parsedLng !== null ? Number(parsedLng.toFixed(6)) : null,
          capacity: Math.round(parsedCapacity),
          target_fund: Math.round(parsedTargetFund),
          target_categories: selectedCategories,
          event_date: eventDate || null,
          is_demo: false,
        }),
      });

      if (!createRes.ok) throw new Error(await parseApiError(createRes));
      const createdEvent = (await createRes.json()) as EventData;
      let uploadNote = "";

      if (csvFile) {
        const uploadResult = await uploadCsvToEvent(createdEvent.id, csvFile);
        uploadNote = ` · ${formatNumber(uploadResult.uploaded_count)} profil CSV berhasil diunggah${
          uploadResult.skipped_count > 0
            ? ` (${uploadResult.skipped_count} baris dilewati)`
            : ""
        }.`;
        setCsvFile(null);
      }

      const summary = await fetchAudienceSummary(createdEvent.id, isExclusive);
      setSummaryData(summary);
      setIsPreview(false);
      onPreviewChange?.(false);
      setStatusMsg(`Acara "${createdEvent.title}" tersimpan di Supabase${uploadNote}`);
      onEventReady?.(summary);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal terhubung ke backend FastAPI.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleToggleExclusive() {
    const nextValue = !isExclusive;
    setErrorMsg(null);
    setIsExclusive(nextValue);

    if (!summaryData) return;

    if (isPreview) {
      setSummaryData(buildPreviewWithExclusivity(DEMO_PREVIEW_DATA, nextValue));
      return;
    }

    setIsRefreshing(true);
    try {
      const refreshed = await fetchAudienceSummary(
        summaryData.event.id,
        nextValue,
      );
      setSummaryData(refreshed);
      onEventReady?.(refreshed);
    } catch (err) {
      setIsExclusive(!nextValue);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memperbarui perhitungan eksklusivitas.",
      );
    } finally {
      setIsRefreshing(false);
    }
  }

  function handleOpenPreview() {
    setErrorMsg(null);
    setStatusMsg(
      "Menampilkan pratinjau lokal (selaras dry-run 1.500 profil Supabase, siap untuk simulasi UI).",
    );
    setIsPreview(true);
    onPreviewChange?.(true);
    setTitle(DEMO_PREVIEW_DATA.event.title);
    setEventType(DEMO_PREVIEW_DATA.event.event_type);
    setCity(DEMO_PREVIEW_DATA.event.city);
    setVenueName(DEMO_PREVIEW_DATA.event.venue_name ?? "");
    setVenueLat(
      DEMO_PREVIEW_DATA.event.venue_lat != null
        ? String(DEMO_PREVIEW_DATA.event.venue_lat)
        : "",
    );
    setVenueLng(
      DEMO_PREVIEW_DATA.event.venue_lng != null
        ? String(DEMO_PREVIEW_DATA.event.venue_lng)
        : "",
    );
    setCapacity(String(DEMO_PREVIEW_DATA.event.capacity));
    setTargetFund(String(DEMO_PREVIEW_DATA.event.target_fund));
    setEventDate(DEMO_PREVIEW_DATA.event.event_date ?? "");
    setSelectedCategories(DEMO_PREVIEW_DATA.event.target_categories);
    setShowAllCategories(false);
    setSummaryData(buildPreviewWithExclusivity(DEMO_PREVIEW_DATA, isExclusive));
  }

  const totalSlots =
    summaryData?.sponsorship_tiers.tiers.reduce(
      (sum, t) => sum + t.recommended_slots,
      0,
    ) ?? 0;

  const hasActualAudience =
    (summaryData?.audience_summary.total_attendees ?? 0) > 0;
  const pricingSource = summaryData?.sponsorship_tiers.applied_pricing.source;
  const dominantAgeEntry = summaryData
    ? Object.entries(summaryData.audience_summary.age_distribution).sort(
        (a, b) => b[1] - a[1],
      )[0]
    : null;
  const spending = summaryData?.audience_summary.spending_tier_ratio;
  const citiesToShow = summaryData
    ? showAllCities
      ? summaryData.audience_summary.top_cities
      : summaryData.audience_summary.top_cities.slice(0, 3)
    : [];
  const maxCityPct = summaryData?.audience_summary.top_cities[0]?.percentage || 1;
  const interestsToShow =
    summaryData?.audience_summary.top_interests.slice(0, 5) ?? [];

  const visibleCategories =
    showAllCategories || selectedCategories.length === 0
      ? CATEGORY_OPTIONS
      : CATEGORY_OPTIONS.filter((cat) => selectedCategories.includes(cat));
  const hiddenCategoryCount = CATEGORY_OPTIONS.length - visibleCategories.length;

  const activeEventShortId = summaryData
    ? isPreview
      ? "SMG-DEMO"
      : summaryData.event.id.slice(0, 8)
    : "baru";

  const parsedLatInput = venueLat.trim() === "" ? null : Number(venueLat);
  const parsedLngInput = venueLng.trim() === "" ? null : Number(venueLng);
  const mapLat =
    parsedLatInput !== null &&
    Number.isFinite(parsedLatInput) &&
    parsedLatInput >= -90 &&
    parsedLatInput <= 90
      ? parsedLatInput
      : null;
  const mapLng =
    parsedLngInput !== null &&
    Number.isFinite(parsedLngInput) &&
    parsedLngInput >= -180 &&
    parsedLngInput <= 180
      ? parsedLngInput
      : null;

  return (
    <section className="flex flex-col gap-4">
      {/* Feedback Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-4 py-3 text-xs text-[#FECDD3]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FB7185]" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && !errorMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C3F55B]/30 bg-[#C3F55B]/10 px-4 py-2.5 text-xs text-[#E5FBB3]">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#C3F55B]" />
            <span>{statusMsg}</span>
          </span>
          {isPreview && (
            <span className="rounded-full bg-[#C3F55B]/20 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#C3F55B]">
              Mode Pratinjau
            </span>
          )}
        </div>
      )}

      {/* Top 4-Column Bento KPI Hero Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1 */}
        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">
              Profil Audiens Anonim
            </span>
            <ShieldCheck className="h-4 w-4 text-[#94A3B8]" aria-hidden="true" />
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight tabular-nums text-[#F8FAFC] 2xl:text-3xl">
            {summaryData
              ? formatNumber(summaryData.audience_summary.total_attendees)
              : "-"}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            {summaryData
              ? isPreview
                ? "simulasi lokal · tanpa PII & gender"
                : hasActualAudience
                  ? "data aktual · tanpa PII & gender"
                  : `proyeksi kapasitas (${formatNumber(summaryData.sponsorship_tiers.total_attendees_used)})`
              : "Muat demo atau buat acara baru"}
          </p>
        </div>

        {/* KPI 2 (Cobalt Highlight) */}
        <div className="sponsy-card-cobalt flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#CBD5E1]">
              Estimasi Pendanaan
            </span>
            {summaryData && (
              <span className="shrink-0 whitespace-nowrap rounded-md bg-[#C3F55B] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#090A0F]">
                {formatPercent(
                  summaryData.sponsorship_tiers.target_coverage_pct,
                )}{" "}
                target
              </span>
            )}
          </div>
          <p className="mt-3 whitespace-nowrap text-xl font-bold tracking-tight tabular-nums text-[#F8FAFC] xl:text-2xl 2xl:text-[28px]">
            {summaryData
              ? formatRupiah(
                  summaryData.sponsorship_tiers.estimated_total_funding,
                )
              : "-"}
          </p>
          <p className="mt-2 text-[11px] text-[#93C5FD]">
            {summaryData
              ? `Proyeksi gabungan ${totalSlots} slot aktif${isExclusive ? " · eksklusif 1.25x" : ""}`
              : "Berdasarkan valuasi CPM + CPA + aset"}
          </p>
        </div>

        {/* KPI 3 */}
        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">Avg CPM</span>
            <BarChart3 className="h-4 w-4 text-[#94A3B8]" aria-hidden="true" />
          </div>
          <p className="mt-3 whitespace-nowrap text-xl font-bold tracking-tight tabular-nums text-[#F8FAFC] xl:text-2xl 2xl:text-[28px]">
            {summaryData
              ? formatRupiah(summaryData.sponsorship_tiers.applied_pricing.avg_cpm)
              : "-"}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            {pricingSource ?? "Menunggu kategori acara"}
          </p>
        </div>

        {/* KPI 4 */}
        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">Avg CPA</span>
            <Percent className="h-4 w-4 text-[#94A3B8]" aria-hidden="true" />
          </div>
          <p className="mt-3 whitespace-nowrap text-xl font-bold tracking-tight tabular-nums text-[#F8FAFC] xl:text-2xl 2xl:text-[28px]">
            {summaryData
              ? formatRupiah(summaryData.sponsorship_tiers.applied_pricing.avg_cpa)
              : "-"}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            {dominantAgeEntry
              ? `Dominan ${dominantAgeEntry[0]} thn (${formatPercent(dominantAgeEntry[1] * 100)})`
              : "Proyeksi biaya per klaim"}
          </p>
        </div>
      </div>

      {/* Main 2-Column Asymmetric Workspace */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT COLUMN (38% -> 5 cols on 12) — 01A Parameter Misi Acara */}
        <form
          onSubmit={handleCreateEvent}
          className="sponsy-card flex flex-col gap-4 rounded-2xl p-5 lg:col-span-5 xl:col-span-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#1E2230] pb-3.5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              <span className="font-mono text-xs font-bold text-[#3B82F6]">
                01A
              </span>
              <span>Parameter Misi Acara</span>
            </h2>
            <span className="text-[11px] text-[#94A3B8]">
              ID: {activeEventShortId}
            </span>
          </div>

          {/* Nama Acara */}
          <div>
            <label
              htmlFor="event-title"
              className="mb-1.5 block text-[11px] font-medium text-[#94A3B8]"
            >
              Nama Acara
            </label>
            <input
              id="event-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Festival Musik, Seminar, atau Pameran"
              className="w-full rounded-xl border border-[#1E2230] bg-[#0B0D13] px-3.5 py-2.5 text-sm font-medium text-[#F8FAFC] outline-none transition placeholder:text-[#94A3B8] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#2563EB]/25"
            />
          </div>

          {/* Lokasi & Target Dana */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="event-city"
                className="mb-1.5 block text-[11px] font-medium text-[#94A3B8]"
              >
                Kota / Lokasi
              </label>
              <div className="relative">
                <MapPin
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
                  aria-hidden="true"
                />
                <input
                  id="event-city"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Contoh: Semarang"
                  className="w-full rounded-xl border border-[#1E2230] bg-[#0B0D13] py-2.5 pl-8 pr-3 text-xs font-medium text-[#F8FAFC] outline-none transition placeholder:text-[#94A3B8] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#2563EB]/25"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="event-target-fund"
                className="mb-1.5 block text-[11px] font-medium text-[#94A3B8]"
              >
                Target Dana (Rp)
              </label>
              <input
                id="event-target-fund"
                type="number"
                min={1}
                step={1}
                required
                value={targetFund}
                onChange={(e) => setTargetFund(e.target.value)}
                placeholder="Contoh: 25000000"
                className="w-full rounded-xl border border-[#1E2230] bg-[#0B0D13] px-3 py-2.5 font-mono text-xs font-medium tabular-nums text-[#F8FAFC] outline-none transition placeholder:text-[#94A3B8] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#2563EB]/25"
              />
            </div>
          </div>

          {/* Toggle Detail Tambahan (Peta, Venue, Jenis, Tanggal, Kapasitas) */}
          <button
            type="button"
            onClick={() => setShowAdvancedFields((prev) => !prev)}
            className="flex w-full items-center justify-between rounded-xl border border-[#1E2230] bg-[#0B0D13]/70 px-3 py-2 text-[11px] font-medium text-[#94A3B8] transition hover:border-[#2E3548] hover:text-[#E2E8F0]"
          >
            <span>
              {capacity.trim() && Number(capacity) > 0
                ? `Lokasi peta, venue, tanggal & kapasitas (${formatNumber(Number(capacity))} orang)`
                : "Lokasi peta, venue, tanggal & kapasitas"}
            </span>
            {showAdvancedFields ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showAdvancedFields && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#1E2230] bg-[#0B0D13]/50 p-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="event-venue"
                  className="mb-1 block text-[11px] font-medium text-[#94A3B8]"
                >
                  Nama Venue
                </label>
                <input
                  id="event-venue"
                  type="text"
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                  placeholder="Contoh: Gedung Serbaguna / Area Kampus"
                  className="w-full rounded-lg border border-[#1E2230] bg-[#101218] px-3 py-2 text-xs text-[#F8FAFC] outline-none placeholder:text-[#94A3B8] focus:border-[#3B82F6]"
                />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#94A3B8]">
                    Titik Lokasi Venue (Peta)
                  </span>
                  {(venueLat.trim() !== "" || venueLng.trim() !== "") && (
                    <button
                      type="button"
                      onClick={() => {
                        setVenueName("");
                        setVenueLat("");
                        setVenueLng("");
                        setMapResetKey((prev) => prev + 1);
                      }}
                      className="font-mono text-[10px] text-[#94A3B8] hover:text-[#FDA4AF] hover:underline"
                    >
                      Hapus Pin
                    </button>
                  )}
                </div>

                <VenuePickerMap
                  lat={mapLat}
                  lng={mapLng}
                  venueName={venueName || city}
                  resetKey={mapResetKey}
                  onSelectLocation={handleSelectVenueLocation}
                  onSelectSearchResult={handleSelectSearchPlace}
                />

                <p className="text-[10px] text-[#94A3B8]">
                  {mapLat !== null && mapLng !== null
                    ? "Klik di peta atau geser pin untuk menyesuaikan koordinat."
                    : "Belum ada titik dipilih: cari lokasi atau klik langsung di peta."}
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="event-venue-lat"
                      className="mb-1 block font-mono text-[10px] text-[#94A3B8]"
                    >
                      venue_lat
                    </label>
                    <input
                      id="event-venue-lat"
                      type="number"
                      step="any"
                      min={-90}
                      max={90}
                      value={venueLat}
                      onChange={(e) => setVenueLat(e.target.value)}
                      placeholder="Otomatis dari peta"
                      className="w-full rounded-lg border border-[#1E2230] bg-[#101218] px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-[#F8FAFC] outline-none placeholder:text-[#94A3B8] focus:border-[#3B82F6]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="event-venue-lng"
                      className="mb-1 block font-mono text-[10px] text-[#94A3B8]"
                    >
                      venue_lng
                    </label>
                    <input
                      id="event-venue-lng"
                      type="number"
                      step="any"
                      min={-180}
                      max={180}
                      value={venueLng}
                      onChange={(e) => setVenueLng(e.target.value)}
                      placeholder="Otomatis dari peta"
                      className="w-full rounded-lg border border-[#1E2230] bg-[#101218] px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-[#F8FAFC] outline-none placeholder:text-[#94A3B8] focus:border-[#3B82F6]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="event-type"
                  className="mb-1 block text-[11px] font-medium text-[#94A3B8]"
                >
                  Jenis Acara
                </label>
                <input
                  id="event-type"
                  type="text"
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value)}
                  placeholder="Contoh: Seminar, Festival, Pameran"
                  className="w-full rounded-lg border border-[#1E2230] bg-[#101218] px-3 py-2 text-xs text-[#F8FAFC] outline-none placeholder:text-[#94A3B8] focus:border-[#3B82F6]"
                />
              </div>

              <div>
                <label
                  htmlFor="event-date"
                  className="mb-1 block text-[11px] font-medium text-[#94A3B8]"
                >
                  Tanggal
                </label>
                <input
                  id="event-date"
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="w-full rounded-lg border border-[#1E2230] bg-[#101218] px-3 py-2 font-mono text-xs text-[#F8FAFC] outline-none focus:border-[#3B82F6]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="event-capacity"
                  className="mb-1 block text-[11px] font-medium text-[#94A3B8]"
                >
                  Target Kapasitas Pengunjung
                </label>
                <input
                  id="event-capacity"
                  type="number"
                  min={1}
                  required
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  placeholder="Contoh: 500"
                  className="w-full rounded-lg border border-[#1E2230] bg-[#101218] px-3 py-2 font-mono text-xs tabular-nums text-[#F8FAFC] outline-none placeholder:text-[#94A3B8] focus:border-[#3B82F6]"
                />
              </div>
            </div>
          )}

          {/* Kategori Merek Prioritas */}
          <div>
            <p className="mb-2 text-[11px] font-medium text-[#94A3B8]">
              Kategori Merek Prioritas
            </p>
            <div className="flex flex-wrap gap-2">
              {visibleCategories.map((category) => {
                const selected = selectedCategories.includes(category);
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleCategory(category)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      selected
                        ? "border-[#2563EB] bg-[#2563EB]/15 text-[#F8FAFC]"
                        : "border-[#1E2230] bg-[#0B0D13] text-[#CBD5E1] hover:border-[#334155]"
                    }`}
                  >
                    {category === "F&B" ? (
                      <Utensils className="h-3 w-3" aria-hidden="true" />
                    ) : category === "Gaya Hidup" ? (
                      <Tag className="h-3 w-3" aria-hidden="true" />
                    ) : null}
                    <span>{category}</span>
                    {showAllCategories && selected && (
                      <X className="h-3 w-3 opacity-70" aria-hidden="true" />
                    )}
                  </button>
                );
              })}

              {selectedCategories.length > 0 &&
                (showAllCategories || hiddenCategoryCount > 0) && (
                  <button
                    type="button"
                    onClick={() => setShowAllCategories((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#334155] bg-transparent px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#60A5FA] hover:text-[#F8FAFC]"
                  >
                    {showAllCategories ? (
                      <span>Tutup</span>
                    ) : (
                      <>
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        <span>Tambah ({hiddenCategoryCount})</span>
                      </>
                    )}
                  </button>
                )}
            </div>
          </div>

          {/* Dataset Audiens (CSV) */}
          <div>
            <p className="mb-2 text-[11px] font-medium text-[#94A3B8]">
              Dataset Audiens (CSV)
            </p>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-[#2E3548] bg-[#0B0D13] p-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#C3F55B]/10 text-[#C3F55B] ring-1 ring-[#C3F55B]/25">
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-medium text-[#F8FAFC]">
                    {csvFile
                      ? csvFile.name
                      : summaryData
                        ? "audiences_demo_1500.csv"
                        : "Belum ada file CSV"}
                  </p>
                  <p className="truncate text-[11px] text-[#94A3B8]">
                    {csvFile
                      ? `${Math.max(1, Math.round(csvFile.size / 1024))} KB · siap diunggah`
                      : summaryData
                        ? `${formatNumber(summaryData.audience_summary.total_attendees)} baris · ${isPreview ? "simulasi lokal anonim" : "terverifikasi anonim"}`
                        : "Opsional: attendee_code, age, city, spending_tier"}
                  </p>
                </div>
              </div>

              <label
                htmlFor="audience-csv-upload"
                className={`shrink-0 cursor-pointer rounded-lg border border-[#272D40] bg-[#151822] px-3 py-1.5 text-xs font-medium text-[#60A5FA] transition hover:border-[#3B82F6] hover:bg-[#1E2433] ${
                  isUploadingCsv ? "pointer-events-none opacity-60" : ""
                }`}
              >
                {isUploadingCsv
                  ? "Unggah..."
                  : summaryData || csvFile
                    ? "Ganti"
                    : "Pilih"}
                <input
                  id="audience-csv-upload"
                  type="file"
                  accept=".csv"
                  onChange={handleCsvInputChange}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {/* Toggle Eksklusif Kategori 1.25x */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#1E2230] bg-[#0B0D13] px-3.5 py-3">
            <div>
              <p className="text-xs font-semibold text-[#F8FAFC]">
                Eksklusif Kategori{" "}
                <span className="font-mono text-[#C3F55B]">
                  {summaryData?.sponsorship_tiers.applied_pricing.exclusivity_multiplier ?? 1.25}x
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                Pengali nilai slot untuk sponsor tunggal per kategori.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={isExclusive}
              aria-label="Aktifkan eksklusif kategori 1.25x"
              disabled={isRefreshing}
              onClick={handleToggleExclusive}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition disabled:opacity-50 ${
                isExclusive
                  ? "border-[#C3F55B] bg-[#C3F55B]"
                  : "border-[#334155] bg-[#1E2230]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full transition ${
                  isExclusive
                    ? "translate-x-6 bg-[#090A0F]"
                    : "translate-x-1 bg-[#94A3B8]"
                }`}
              />
            </button>
          </div>

          {/* Action Footer */}
          <div className="mt-auto flex flex-col gap-2 pt-1 sm:flex-row">
            <button
              type="button"
              onClick={handleOpenPreview}
              className="flex-1 rounded-xl border border-[#272D40] bg-[#151822] px-3.5 py-2.5 text-xs font-semibold text-[#E2E8F0] transition hover:border-[#475569] hover:bg-[#1E2230]"
            >
              Pratinjau Demo
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex flex-1 items-center justify-center rounded-lg bg-[#C3F55B] px-3.5 py-2.5 text-xs font-semibold text-[#090A0F] transition hover:bg-[#D4F982] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {isSubmitting ? "Menyimpan..." : "Simpan & Hitung"}
            </button>
          </div>
        </form>

        {/* RIGHT COLUMN (62% -> 7 cols / 8 cols) — 01B Intelijen Audiens + 3 Tier Cards */}
        <div className="flex flex-col gap-4 lg:col-span-7 xl:col-span-8">
          {!summaryData ? (
            <div className="sponsy-card flex flex-1 flex-col items-center justify-center rounded-2xl border-dashed border-[#272D40] p-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#1E2230] bg-[#151822] text-[#94A3B8]">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-[#F8FAFC]">
                Siap Menganalisis Audiens &amp; Valuasi Tier
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#94A3B8]">
                Klik <strong className="text-[#F8FAFC]">Pratinjau Demo</strong>{" "}
                untuk memuat profil 1.500 audiens sintetis secara instan, atau
                simpan parameter misi acara di panel{" "}
                <span className="font-mono text-[#60A5FA]">01A</span> untuk
                menghitung langsung dari Supabase.
              </p>
              <button
                type="button"
                onClick={handleOpenPreview}
                className="mt-5 inline-flex items-center justify-center rounded-lg bg-[#C3F55B] px-5 py-2.5 text-xs font-semibold text-[#090A0F] transition hover:bg-[#D4F982]"
              >
                Muat Pratinjau 1.500 Audiens
              </button>
            </div>
          ) : (
            <>
              {/* 01B Intelijen Audiens & Afinitas */}
              <div className="sponsy-card rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2230] pb-3.5">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                    <span className="font-mono text-xs font-bold text-[#3B82F6]">
                      01B
                    </span>
                    <span>Intelijen Audiens &amp; Afinitas</span>
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-medium ${
                        isPreview
                          ? "bg-[#FBBF24]/15 text-[#FBBF24] ring-1 ring-[#FBBF24]/30"
                          : hasActualAudience
                            ? "bg-[#C3F55B]/15 text-[#C3F55B] ring-1 ring-[#C3F55B]/30"
                            : "bg-[#FBBF24]/15 text-[#FBBF24] ring-1 ring-[#FBBF24]/30"
                      }`}
                    >
                      {isPreview
                        ? "Simulasi Lokal"
                        : hasActualAudience
                          ? "Data Aktual Anonim"
                          : "Proyeksi Kapasitas"}
                    </span>
                    <span className="text-[11px] tabular-nums text-[#94A3B8]">
                      n = {formatNumber(summaryData.audience_summary.total_attendees)} responden
                    </span>
                  </div>
                </div>

                {/* 3 Sub-Panels: Distribusi Usia | Top Kota | Minat Dominan */}
                <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-3">
                  {/* Usia Donut */}
                  <div className="min-w-0">
                    <p className="mb-3 text-[11px] font-medium text-[#94A3B8]">
                      Distribusi Usia
                    </p>
                    <AgeDonutChart
                      distribution={summaryData.audience_summary.age_distribution}
                    />
                  </div>

                  {/* Top Kota */}
                  <div>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <p className="text-[11px] font-medium text-[#94A3B8]">
                        Top Kota
                      </p>
                      {summaryData.audience_summary.top_cities.length > 3 && (
                        <button
                          type="button"
                          onClick={() => setShowAllCities((prev) => !prev)}
                          className="font-mono text-[10px] text-[#60A5FA] hover:underline"
                        >
                          {showAllCities
                            ? "Ringkas"
                            : `+${summaryData.audience_summary.top_cities.length - 3} kota`}
                        </button>
                      )}
                    </div>
                    <div className="space-y-3">
                      {citiesToShow.map((item) => (
                        <div key={item.city}>
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <span className="font-medium text-[#E2E8F0]">
                              {item.city}
                            </span>
                            <span className="font-mono tabular-nums text-[#CBD5E1]">
                              {formatPercent(item.percentage)}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[#181C27]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#60A5FA] transition-all duration-300"
                              style={{
                                width: `${Math.min(100, (item.percentage / maxCityPct) * 100)}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Minat Dominan */}
                  <div>
                    <p className="mb-3 text-[11px] font-medium text-[#94A3B8]">
                      Minat Dominan
                    </p>
                    <div className="space-y-2.5">
                      {interestsToShow.map((item, idx) => (
                        <div key={item.interest}>
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <span className="font-mono text-[11px] text-[#E2E8F0]">
                              {item.interest}
                            </span>
                            <span
                              className={`font-mono text-[11px] font-medium tabular-nums ${
                                idx === 0 ? "text-[#C3F55B]" : "text-[#CBD5E1]"
                              }`}
                            >
                              {formatPercent(item.percentage)}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[#181C27]">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                idx === 0
                                  ? "bg-gradient-to-r from-[#2563EB] to-[#C3F55B]"
                                  : "bg-[#2563EB]/80"
                              }`}
                              style={{
                                width: `${Math.min(100, item.percentage)}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Strip Persona Dominan + Daya Beli (Spending Tier) */}
                <div className="mt-5 flex flex-col gap-3 border-t border-[#1E2230] pt-4 xl:flex-row xl:items-center xl:justify-between">
                  <p className="text-xs text-[#CBD5E1]">
                    <span className="mr-2 text-[11px] font-semibold text-[#60A5FA]">
                      Persona
                    </span>
                    {summaryData.audience_summary.dominant_persona}
                  </p>

                  {spending && (
                    <div className="flex shrink-0 flex-wrap items-center gap-3 text-[11px]">
                      <span className="text-[#94A3B8]">Daya Beli:</span>
                      <div className="flex h-2 w-28 overflow-hidden rounded-full bg-[#181C27]">
                        <div
                          className="bg-[#FBBF24]"
                          style={{ width: `${spending.low * 100}%` }}
                          title={`Low ${formatPercent(spending.low * 100)}`}
                        />
                        <div
                          className="bg-[#3B82F6]"
                          style={{ width: `${spending.mid * 100}%` }}
                          title={`Mid ${formatPercent(spending.mid * 100)}`}
                        />
                        <div
                          className="bg-[#C3F55B]"
                          style={{ width: `${spending.high * 100}%` }}
                          title={`High ${formatPercent(spending.high * 100)}`}
                        />
                      </div>
                      <span className="font-mono text-[#CBD5E1]">
                        L {Math.round(spending.low * 100)}% · M{" "}
                        {Math.round(spending.mid * 100)}% · H{" "}
                        {Math.round(spending.high * 100)}%
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Label Kontrak Tool 2 + 3 Sponsorship Tier Cards */}
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                  <p className="text-[11px] font-medium text-[#94A3B8]">
                    Estimasi Paket Penuh{" "}
                    <span className="text-[#CBD5E1]">
                      (termasuk opsi kode aktivasi &amp; konversi CPA)
                    </span>
                  </p>
                  <p className="text-[11px] text-[#94A3B8]">
                    Kategori:{" "}
                    <span className="text-[#CBD5E1]">
                      {summaryData.sponsorship_tiers.applied_pricing.categories.join(
                        ", ",
                      ) || "Default"}
                    </span>
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
                  {summaryData.sponsorship_tiers.tiers.map((tier, idx) => {
                    const isPrimary = idx === 0;
                    return (
                      <article
                        key={tier.tier_name}
                        className={`flex flex-col justify-between rounded-2xl p-4 transition ${
                          isPrimary
                            ? "sponsy-card-cobalt"
                            : "sponsy-card hover:border-[#2E3548]"
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-semibold text-[#F8FAFC]">
                                {tier.tier_name}
                              </h3>
                              {isExclusive && (
                                <span className="mt-1 inline-block rounded bg-[#C3F55B]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#C3F55B]">
                                  Eksklusif 1.25x
                                </span>
                              )}
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
                                isPrimary
                                  ? "bg-[#2563EB]/25 text-[#93C5FD] ring-1 ring-[#3B82F6]/40"
                                  : "bg-[#181C27] text-[#CBD5E1]"
                              }`}
                            >
                              {tier.recommended_slots} slot
                            </span>
                          </div>

                          <p className="mt-3 text-xl font-bold tracking-tight tabular-nums text-[#F8FAFC] xl:text-[22px]">
                            {formatRupiah(tier.recommended_price)}
                          </p>
                          <p className="mt-1 text-[11px] text-[#94A3B8]">
                            {formatNumber(tier.estimated_impressions)} impresi ·{" "}
                            {formatNumber(tier.estimated_claims)} klaim
                          </p>

                          {/* Breakdown Ringkas Valuasi */}
                          <div className="mt-3 space-y-1 rounded-xl border border-[#1E2230]/80 bg-[#0B0D13]/70 px-2.5 py-2 text-[11px]">
                            <div className="flex items-center justify-between gap-2 text-[#94A3B8]">
                              <span className="min-w-0 truncate">Awareness</span>
                              <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-[#CBD5E1] 2xl:text-[11px]">
                                {formatRupiah(tier.awareness_value)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[#94A3B8]">
                              <span className="min-w-0 truncate">Konversi (CPA)</span>
                              <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-[#CBD5E1] 2xl:text-[11px]">
                                {formatRupiah(tier.conversion_value)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[#94A3B8]">
                              <span className="min-w-0 truncate">Aset Fisik</span>
                              <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-[#CBD5E1] 2xl:text-[11px]">
                                {formatRupiah(tier.asset_value)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[#1E2230]/80 pt-3">
                          <span
                            className="font-mono text-[11px] tabular-nums text-[#94A3B8]"
                            title="Rentang floor–cap negosiasi"
                          >
                            {formatRupiah(tier.floor_price)} –{" "}
                            {formatRupiah(tier.cap_price)}
                          </span>

                          <button
                            type="button"
                            onClick={onNextStep}
                            title="Lanjut ke 02/ Agen AI & Approval"
                            aria-label={`Lanjut ke Agen AI & Approval dari tier ${tier.tier_name}`}
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition hover:scale-105 sm:h-8 sm:w-8 ${
                              isPrimary
                                ? "sponsy-glow-btn bg-[#C3F55B] text-[#090A0F] hover:bg-[#D4F982]"
                                : "bg-[#F8FAFC] text-[#090A0F] hover:bg-[#E2E8F0]"
                            }`}
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.5} />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}