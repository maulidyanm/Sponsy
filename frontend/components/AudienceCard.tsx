"use client";

import {
  useState,
  useEffect,
  type ChangeEvent,
  type FormEvent,
} from "react";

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
}

// Data pratinjau selaras hasil dry-run seed_audiences.py & calculate_sponsorship_tiers
const DEMO_PREVIEW_DATA: AudienceSummaryResponse = {
  event: {
    id: "demo-preview-local",
    title: "Festival Musik Indie Semarang",
    event_type: "Festival Musik / Kreatif",
    city: "Semarang",
    venue_name: "Kawasan Simpang Lima Semarang",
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
    ],
    dominant_persona:
      "Mahasiswa Akhir & Pekerja Muda di Semarang (21-25 thn), daya beli menengah",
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

function formatInterestLabel(raw: string): string {
  return raw
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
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

export default function AudienceCard({
  apiBaseUrl = DEFAULT_API_BASE,
  initialEventId,
  initialData = null,
  onEventReady,
}: AudienceCardProps) {
  const baseUrl = apiBaseUrl.replace(/\/$/, "");

  const [activeTab, setActiveTab] = useState<"form" | "summary">(
    initialData ? "summary" : "form",
  );
  const [summaryData, setSummaryData] =
    useState<AudienceSummaryResponse | null>(initialData);
  const [isPreview, setIsPreview] = useState(false);
  const [isExclusive, setIsExclusive] = useState(
    initialData?.sponsorship_tiers.applied_pricing.is_exclusive ?? false,
  );

  // State form pembuatan acara baru
  const [title, setTitle] = useState("Festival Musik Indie Semarang");
  const [eventType, setEventType] = useState("Festival Musik / Kreatif");
  const [city, setCity] = useState("Semarang");
  const [venueName, setVenueName] = useState("Kawasan Simpang Lima Semarang");
  const [capacity, setCapacity] = useState("1500");
  const [targetFund, setTargetFund] = useState("25000000");
  const [eventDate, setEventDate] = useState("2027-02-20");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([
    "F&B",
    "Gaya Hidup",
  ]);
  const [csvFile, setCsvFile] = useState<File | null>(null);

  // Status proses & pesan umpan balik
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingCsv, setIsUploadingCsv] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!initialEventId) return;
    let cancelled = false;

    async function loadInitialEvent() {
      try {
        const res = await fetch(
          `${baseUrl}/api/events/${encodeURIComponent(initialEventId!)}/audience-summary?is_exclusive=false`,
        );
        if (!res.ok) {
          throw new Error(await parseApiError(res));
        }
        const json = (await res.json()) as AudienceSummaryResponse;
        if (!cancelled) {
          setSummaryData(json);
          setIsPreview(false);
          setIsExclusive(false);
          setActiveTab("summary");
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
  }, [baseUrl, initialEventId, onEventReady]);

  function toggleCategory(category: string) {
    setSelectedCategories((prev) =>
      prev.includes(category)
        ? prev.filter((item) => item !== category)
        : [...prev, category],
    );
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (file && !file.name.toLowerCase().endsWith(".csv")) {
      setErrorMsg("Format file harus .csv.");
      event.target.value = "";
      return;
    }
    setErrorMsg(null);
    setCsvFile(file);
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
    if (!res.ok) {
      throw new Error(await parseApiError(res));
    }
    return (await res.json()) as UploadCsvResponse;
  }

  async function fetchAudienceSummary(
    eventId: string,
    exclusiveFlag: boolean,
  ): Promise<AudienceSummaryResponse> {
    const res = await fetch(
      `${baseUrl}/api/events/${encodeURIComponent(eventId)}/audience-summary?is_exclusive=${exclusiveFlag}`,
    );
    if (!res.ok) {
      throw new Error(await parseApiError(res));
    }
    return (await res.json()) as AudienceSummaryResponse;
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
      setErrorMsg("Kapasitas penonton harus lebih besar dari 0.");
      return;
    }
    if (!Number.isFinite(parsedTargetFund) || parsedTargetFund <= 0) {
      setErrorMsg("Target dana sponsor harus lebih besar dari 0.");
      return;
    }

    setIsSubmitting(true);
    try {
      const createRes = await fetch(`${baseUrl}/api/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          event_type: eventType.trim() || "Festival Musik / Kreatif",
          city: city.trim(),
          venue_name: venueName.trim() || null,
          capacity: Math.round(parsedCapacity),
          target_fund: Math.round(parsedTargetFund),
          target_categories: selectedCategories,
          event_date: eventDate || null,
          is_demo: false,
        }),
      });

      if (!createRes.ok) {
        throw new Error(await parseApiError(createRes));
      }

      const createdEvent = (await createRes.json()) as EventData;
      let uploadNote = "";

      if (csvFile) {
        const uploadResult = await uploadCsvToEvent(createdEvent.id, csvFile);
        uploadNote = ` • ${formatNumber(uploadResult.uploaded_count)} profil CSV berhasil diunggah${
          uploadResult.skipped_count > 0
            ? ` (${uploadResult.skipped_count} baris dilewati)`
            : ""
        }.`;
        setCsvFile(null);
      }

      const summary = await fetchAudienceSummary(createdEvent.id, isExclusive);
      setSummaryData(summary);
      setIsPreview(false);
      setActiveTab("summary");
      setStatusMsg(`Acara "${createdEvent.title}" tersimpan${uploadNote}`);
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

  async function handleQuickCsvUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !summaryData || isPreview) return;

    if (!file.name.toLowerCase().endsWith(".csv")) {
      setErrorMsg("Format file harus .csv.");
      return;
    }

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
      setStatusMsg(
        `${formatNumber(uploadResult.uploaded_count)} profil dari "${uploadResult.filename}" tersimpan${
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
      "Menampilkan pratinjau lokal (angka simulasi dry-run 1.500 profil, belum terhubung ke Supabase).",
    );
    setIsPreview(true);
    setSummaryData(buildPreviewWithExclusivity(DEMO_PREVIEW_DATA, isExclusive));
    setActiveTab("summary");
  }

  const spending = summaryData?.audience_summary.spending_tier_ratio;
  const ageEntries = summaryData
    ? Object.entries(summaryData.audience_summary.age_distribution)
    : [];
  const maxCityPct = summaryData?.audience_summary.top_cities[0]?.percentage || 1;
  const pricingSourceLabel =
    summaryData?.sponsorship_tiers.applied_pricing.source ===
    "supabase_pricing_rules"
      ? "Tarif Supabase"
      : summaryData?.sponsorship_tiers.applied_pricing.source ===
          "preview_simulation"
        ? "Simulasi Lokal"
        : "Tarif Default";

  return (
    <section className="w-full rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-sm sm:p-6">
      {/* Header Modul */}
      <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Audiens &amp; Valuasi Paket
            </h2>
            {isPreview && activeTab === "summary" && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                Mode Pratinjau
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Atur misi acara, unggah profil audiens anonim (CSV), dan hitung
            harga wajar paket berbasis CPM/CPA.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("form")}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
              activeTab === "form"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Input Misi &amp; CSV
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("summary")}
            disabled={!summaryData}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
              activeTab === "summary"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Ringkasan &amp; Tier
          </button>
        </div>
      </div>

      {/* Notifikasi Status / Error */}
      {errorMsg && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {errorMsg}
        </div>
      )}
      {statusMsg && !errorMsg && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {statusMsg}
        </div>
      )}

      {/* TAB 1: Form Input Misi Acara + Upload CSV */}
      {activeTab === "form" && (
        <form onSubmit={handleCreateEvent} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="event-title"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Nama Acara
              </label>
              <input
                id="event-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Festival Musik Indie Semarang"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label
                htmlFor="event-type"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Jenis Acara
              </label>
              <input
                id="event-type"
                type="text"
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label
                htmlFor="event-date"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Tanggal Acara
              </label>
              <input
                id="event-date"
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label
                htmlFor="event-city"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Kota
              </label>
              <input
                id="event-city"
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label
                htmlFor="event-venue"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Lokasi / Venue
              </label>
              <input
                id="event-venue"
                type="text"
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label
                htmlFor="event-capacity"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Target Kapasitas Penonton
              </label>
              <input
                id="event-capacity"
                type="number"
                min={1}
                required
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div>
              <label
                htmlFor="event-target-fund"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Target Dana Sponsor (Rp)
              </label>
              <input
                id="event-target-fund"
                type="number"
                min={1}
                step={500000}
                required
                value={targetFund}
                onChange={(e) => setTargetFund(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
              />
            </div>
          </div>

          {/* Pilihan Kategori Sponsor */}
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">
              Kategori Sponsor Sasaran
            </p>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_OPTIONS.map((category) => {
                const selected = selectedCategories.includes(category);
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleCategory(category)}
                    className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
                      selected
                        ? "border-sky-600 bg-sky-600 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:border-sky-400 hover:text-sky-700"
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unggah CSV Audiens Opsional */}
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
            <label
              htmlFor="audience-csv-form"
              className="block text-sm font-medium text-slate-800"
            >
              Unggah CSV Audiens Anonim (Opsional)
            </label>
            <p className="mt-1 text-xs text-slate-500">
              Kolom wajib:{" "}
              <code className="rounded bg-slate-200 px-1 py-0.5 text-slate-800">
                attendee_code
              </code>
              ,{" "}
              <code className="rounded bg-slate-200 px-1 py-0.5 text-slate-800">
                age
              </code>
              ,{" "}
              <code className="rounded bg-slate-200 px-1 py-0.5 text-slate-800">
                city
              </code>
              ,{" "}
              <code className="rounded bg-slate-200 px-1 py-0.5 text-slate-800">
                spending_tier
              </code>{" "}
              (low/mid/high). Data pribadi seperti nama/email/no HP otomatis
              diabaikan.
            </p>
            <input
              id="audience-csv-form"
              type="file"
              accept=".csv"
              onChange={handleFileChange}
              className="mt-3 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900 file:px-3.5 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-slate-700"
            />
            {csvFile && (
              <p className="mt-2 text-xs font-medium text-emerald-700">
                Siap diunggah: {csvFile.name} (
                {Math.max(1, Math.round(csvFile.size / 1024))} KB)
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={handleOpenPreview}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              Lihat Pratinjau Data Demo
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting
                ? "Menyimpan & Menghitung..."
                : "Simpan Misi & Hitung Valuasi"}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: Ringkasan Audiens & Rekomendasi Tier */}
      {activeTab === "summary" && summaryData && (
        <div className="mt-5 space-y-6">
          {/* Baris Identitas Acara & Tombol Eksklusivitas / CSV */}
          <div className="flex flex-col gap-3 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {summaryData.event.title}
              </h3>
              <p className="mt-0.5 text-sm text-slate-600">
                {summaryData.event.city}
                {summaryData.event.venue_name
                  ? ` • ${summaryData.event.venue_name}`
                  : ""}{" "}
                • Target {formatRupiah(summaryData.event.target_fund)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isPreview && (
                <label
                  htmlFor="audience-csv-summary"
                  className={`cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 ${
                    isUploadingCsv ? "pointer-events-none opacity-60" : ""
                  }`}
                >
                  {isUploadingCsv ? "Mengunggah..." : "Unggah CSV Baru"}
                  <input
                    id="audience-csv-summary"
                    type="file"
                    accept=".csv"
                    onChange={handleQuickCsvUpload}
                    className="sr-only"
                  />
                </label>
              )}

              <button
                type="button"
                aria-pressed={isExclusive}
                disabled={isRefreshing}
                onClick={handleToggleExclusive}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${
                  isExclusive
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:border-emerald-500 hover:text-emerald-700"
                }`}
              >
                {isRefreshing
                  ? "Menghitung..."
                  : `Eksklusif Kategori (${summaryData.sponsorship_tiers.applied_pricing.exclusivity_multiplier}x)`}
              </button>
            </div>
          </div>

          {/* KPI Ringkas */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">
                Total Profil Audiens
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {formatNumber(summaryData.audience_summary.total_attendees)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {summaryData.audience_summary.total_attendees > 0
                  ? "Anonim & teragregasi"
                  : `Estimasi memakai kapasitas (${formatNumber(summaryData.sponsorship_tiers.total_attendees_used)})`}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">
                Proyeksi Total Dana
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {formatRupiah(
                  summaryData.sponsorship_tiers.estimated_total_funding,
                )}
              </p>
              <p className="mt-1 text-xs font-medium text-emerald-700 tabular-nums">
                {formatPercent(
                  summaryData.sponsorship_tiers.target_coverage_pct,
                )}{" "}
                dari target dana
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">
                  Acuan Tarif Rata-Rata
                </p>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {pricingSourceLabel}
                </span>
              </div>
              <p className="mt-1 text-sm font-semibold tabular-nums text-slate-900">
                CPM {formatRupiah(summaryData.sponsorship_tiers.applied_pricing.avg_cpm)}
              </p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                CPA {formatRupiah(summaryData.sponsorship_tiers.applied_pricing.avg_cpa)}
              </p>
            </div>
          </div>

          {/* Persona Dominan */}
          <div className="rounded-xl border border-sky-100 bg-sky-50/70 px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
              Persona Dominan
            </p>
            <p className="mt-1 text-sm font-medium text-slate-900">
              {summaryData.audience_summary.dominant_persona}
            </p>
          </div>

          {/* Distribusi Demografi & Minat */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Usia & Daya Beli */}
            <div className="space-y-4 rounded-xl border border-slate-200 p-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Distribusi Usia
                </h4>
                <div className="mt-3 space-y-2.5">
                  {ageEntries.map(([bucket, ratio]) => {
                    const pct = Math.round(ratio * 1000) / 10;
                    return (
                      <div key={bucket}>
                        <div className="mb-1 flex justify-between text-xs text-slate-600">
                          <span className="font-medium text-slate-800">
                            {bucket} tahun
                          </span>
                          <span className="tabular-nums">{formatPercent(pct)}</span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-sky-500 transition-all"
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {spending && (
                <div className="border-t border-slate-100 pt-4">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Proporsi Daya Beli
                  </h4>
                  <div className="mt-2.5 flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="bg-amber-400 transition-all"
                      style={{ width: `${spending.low * 100}%` }}
                      title={`Rendah ${formatPercent(spending.low * 100)}`}
                    />
                    <div
                      className="bg-sky-500 transition-all"
                      style={{ width: `${spending.mid * 100}%` }}
                      title={`Menengah ${formatPercent(spending.mid * 100)}`}
                    />
                    <div
                      className="bg-emerald-500 transition-all"
                      style={{ width: `${spending.high * 100}%` }}
                      title={`Tinggi ${formatPercent(spending.high * 100)}`}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                      Low:{" "}
                      <strong className="tabular-nums text-slate-900">
                        {formatPercent(spending.low * 100)}
                      </strong>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                      Mid:{" "}
                      <strong className="tabular-nums text-slate-900">
                        {formatPercent(spending.mid * 100)}
                      </strong>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                      High:{" "}
                      <strong className="tabular-nums text-slate-900">
                        {formatPercent(spending.high * 100)}
                      </strong>
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Kota Teratas & Minat */}
            <div className="space-y-4 rounded-xl border border-slate-200 p-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Kota Teratas
                </h4>
                {summaryData.audience_summary.top_cities.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Belum ada data kota. Unggah CSV audiens untuk melihat
                    sebaran.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {summaryData.audience_summary.top_cities.map((item) => (
                      <div key={item.city}>
                        <div className="mb-1 flex justify-between text-xs text-slate-600">
                          <span className="font-medium text-slate-800">
                            {item.city}
                          </span>
                          <span className="tabular-nums">
                            {formatPercent(item.percentage)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all"
                            style={{
                              width: `${Math.min(100, (item.percentage / maxCityPct) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-100 pt-4">
                <h4 className="text-sm font-semibold text-slate-900">
                  Minat Utama Audiens
                </h4>
                {summaryData.audience_summary.top_interests.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Belum ada data minat.
                  </p>
                ) : (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {summaryData.audience_summary.top_interests.map((item) => (
                      <span
                        key={item.interest}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-800"
                      >
                        {formatInterestLabel(item.interest)}
                        <span className="tabular-nums text-sky-700">
                          {formatPercent(item.percentage)}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Kartu Rekomendasi Paket Sponsor */}
          <div>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-900">
                Rekomendasi Tier &amp; Rentang Harga Wajar
              </h4>
              <p className="text-xs text-slate-500">
                Kategori:{" "}
                {summaryData.sponsorship_tiers.applied_pricing.categories.join(
                  ", ",
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {summaryData.sponsorship_tiers.tiers.map((tier, idx) => (
                <article
                  key={tier.tier_name}
                  className={`flex flex-col rounded-2xl border p-4 ${
                    idx === 0
                      ? "border-sky-300 bg-sky-50/40"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h5 className="text-sm font-semibold text-slate-900">
                      {tier.tier_name}
                    </h5>
                    <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                      {tier.recommended_slots} slot
                    </span>
                  </div>

                  <p className="mt-3 text-xl font-bold tabular-nums text-slate-900">
                    {formatRupiah(tier.recommended_price)}
                    <span className="text-xs font-normal text-slate-500">
                      {" "}
                      /slot
                    </span>
                  </p>

                  <p className="mt-1 text-xs tabular-nums text-slate-600">
                    Batas negosiasi: {formatRupiah(tier.floor_price)} –{" "}
                    {formatRupiah(tier.cap_price)}
                  </p>

                  <div className="mt-3 space-y-1 rounded-xl bg-white/80 p-3 text-xs text-slate-600 ring-1 ring-slate-100">
                    <div className="flex justify-between">
                      <span>
                        Awareness ({formatNumber(tier.estimated_impressions)}{" "}
                        impr)
                      </span>
                      <span className="font-medium tabular-nums text-slate-800">
                        {formatRupiah(tier.awareness_value)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>
                        Konversi ({formatNumber(tier.estimated_claims)} klaim)
                      </span>
                      <span className="font-medium tabular-nums text-slate-800">
                        {formatRupiah(tier.conversion_value)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Nilai Aset Fisik</span>
                      <span className="font-medium tabular-nums text-slate-800">
                        {formatRupiah(tier.asset_value)}
                      </span>
                    </div>
                  </div>

                  <ul className="mt-3 space-y-1 text-xs text-slate-700">
                    {tier.included_assets.map((asset) => (
                      <li key={asset} className="flex items-start gap-1.5">
                        <span
                          aria-hidden="true"
                          className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500"
                        />
                        <span>{asset}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}