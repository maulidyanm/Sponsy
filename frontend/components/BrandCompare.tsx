"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  ConflictGroup,
  MatchedBrandCandidate,
} from "@/components/AgentTraceGate";

export type GeoSource = "openstreetmap_overpass" | "local_cache_fallback";

export interface BrandMatchResponse {
  run_id?: string;
  geo_source: GeoSource;
  total_matched: number;
  candidates: MatchedBrandCandidate[];
  conflict_groups: ConflictGroup[];
}

export interface BrandCompareProps {
  /** URL backend FastAPI (default NEXT_PUBLIC_API_URL atau localhost:8000) */
  apiBaseUrl?: string;
  /** Run ID live dari Modul 03 (null jika agen belum dijalankan di backend) */
  runId?: string | null;
  /** Info konteks acara dari Modul 01 */
  eventCity?: string | null;
  eventCategories?: string[];
  targetFund?: number | null;
  /** Opsional: data hasil fetch sebelumnya dari SponsyWorkspace */
  initialData?: BrandMatchResponse | null;
  /** Dipanggil saat data live (non-pratinjau) berhasil dimuat */
  onMatchReady?: (data: BrandMatchResponse) => void;
}

const DEFAULT_API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

const MAX_COMPARE_ITEMS = 3;

const GEO_SOURCE_META: Record<
  GeoSource,
  { label: string; className: string }
> = {
  openstreetmap_overpass: {
    label: "Live Overpass API",
    className: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  local_cache_fallback: {
    label: "Fallback Cache Lokal",
    className: "bg-amber-100 text-amber-800 border-amber-200",
  },
};

// Angka fit_score sesuai formula deterministik:
// (0.35 * demografi) + (0.25 * kategori) + (0.20 * anggaran) + (0.20 * radius)
const DEMO_BRAND_MATCH: BrandMatchResponse = {
  run_id: "demo-match-preview",
  geo_source: "local_cache_fallback",
  total_matched: 6,
  candidates: [
    {
      brand_id: "uuid-brand-1",
      name: "Kopi Senja Nusantara (Sintetis)",
      category: "F&B",
      sub_category: "kedai_kopi",
      distance_km: 1.4,
      budget_range: [4_000_000, 8_000_000],
      fit_score: 88.5,
      fit_breakdown: { demografi: 92, kategori: 90, anggaran: 85, radius: 84 },
      reason: "Target usia 20–26 tahun sesuai 72% profil audiens festival musik.",
    },
    {
      brand_id: "uuid-brand-3",
      name: "Temu Rasa Kuliner (Sintetis)",
      category: "F&B",
      sub_category: "kuliner_modern",
      distance_km: 1.9,
      budget_range: [8_000_000, 12_500_000],
      fit_score: 86.3,
      fit_breakdown: { demografi: 88, kategori: 90, anggaran: 85, radius: 80 },
      reason: "Menu sharing cocok untuk pengunjung 21–25 thn di sekitar Simpang Lima.",
    },
    {
      brand_id: "uuid-brand-2",
      name: "Kopi Rindu Kala (Sintetis)",
      category: "F&B",
      sub_category: "kedai_kopi",
      distance_km: 2.6,
      budget_range: [3_500_000, 6_000_000],
      fit_score: 82.0,
      fit_breakdown: { demografi: 84, kategori: 88, anggaran: 78, radius: 75 },
      reason: "Aktif mendukung acara komunitas kopi & musik indie Semarang.",
    },
    {
      brand_id: "uuid-brand-6",
      name: "GlowNara Skincare (Sintetis)",
      category: "Skincare",
      sub_category: "skincare_lokal",
      distance_km: 3.2,
      budget_range: [3_000_000, 6_000_000],
      fit_score: 76.8,
      fit_breakdown: { demografi: 82, kategori: 70, anggaran: 75, radius: 78 },
      reason: "Minat skincare 33,3% pada audiens; cocok untuk booth sampling mini.",
    },
    {
      brand_id: "uuid-brand-4",
      name: "Surya Denim Lokal (Sintetis)",
      category: "Fesyen",
      sub_category: "streetwear",
      distance_km: 5.8,
      budget_range: [2_000_000, 4_000_000],
      fit_score: 76.4,
      fit_breakdown: { demografi: 84, kategori: 76, anggaran: 80, radius: 60 },
      reason: "Masuk jangkauan perluasan radius 10 km; minat streetwear 43,4%.",
    },
    {
      brand_id: "uuid-brand-5",
      name: "KilasPay Dompet Digital (Sintetis)",
      category: "Fintech",
      sub_category: "e_wallet",
      distance_km: 4.1,
      budget_range: [2_000_000, 4_500_000],
      fit_score: 74.8,
      fit_breakdown: { demografi: 80, kategori: 72, anggaran: 81, radius: 63 },
      reason: "Mendukung promo cashback tiket & transaksi QRIS di area tenant.",
    },
  ],
  conflict_groups: [
    {
      sub_category: "kedai_kopi",
      brand_ids: ["uuid-brand-1", "uuid-brand-2"],
      message:
        "Terdeteksi 2 merek kedai kopi yang bersaing; perlu validasi eksklusivitas.",
    },
  ],
};

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatSubCategory(raw: string): string {
  return raw
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function pickDefaultCompareIds(data: BrandMatchResponse): string[] {
  const firstConflict = data.conflict_groups[0];
  if (firstConflict && firstConflict.brand_ids.length >= 2) {
    const picked = [...firstConflict.brand_ids.slice(0, 2)];
    const extra = data.candidates.find((c) => !picked.includes(c.brand_id));
    if (extra) picked.push(extra.brand_id);
    return picked;
  }
  return data.candidates.slice(0, MAX_COMPARE_ITEMS).map((c) => c.brand_id);
}

function normalizeMatchResponse(
  raw: Record<string, unknown>,
  fallbackRunId: string,
): BrandMatchResponse {
  const geoSource: GeoSource =
    raw.geo_source === "openstreetmap_overpass"
      ? "openstreetmap_overpass"
      : "local_cache_fallback";

  const candidates = Array.isArray(raw.candidates)
    ? (raw.candidates as MatchedBrandCandidate[])
    : [];
  const conflictGroups = Array.isArray(raw.conflict_groups)
    ? (raw.conflict_groups as ConflictGroup[])
    : [];

  return {
    run_id: typeof raw.run_id === "string" ? raw.run_id : fallbackRunId,
    geo_source: geoSource,
    total_matched:
      typeof raw.total_matched === "number"
        ? raw.total_matched
        : candidates.length,
    candidates,
    conflict_groups: conflictGroups,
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

type SortKey = "fit_desc" | "distance_asc" | "budget_desc";

export default function BrandCompare({
  apiBaseUrl = DEFAULT_API_BASE,
  runId = null,
  eventCity = null,
  eventCategories = [],
  targetFund = null,
  initialData = null,
  onMatchReady,
}: BrandCompareProps) {
  const baseUrl = apiBaseUrl.replace(/\/$/, "");

  const [matchData, setMatchData] = useState<BrandMatchResponse | null>(
    initialData,
  );
  const [isPreview, setIsPreview] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [conflictOnly, setConflictOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("fit_desc");

  const [compareIds, setCompareIds] = useState<string[]>(() =>
    initialData ? pickDefaultCompareIds(initialData) : [],
  );

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const isAutoLoading = Boolean(
    runId && (!matchData || matchData.run_id !== runId) && !isPreview && !errorMsg,
  );

  // Otomatis muat hasil matching saat runId live dari Modul 03 tersedia
  useEffect(() => {
    if (!runId || (initialData && initialData.run_id === runId)) return;
    let cancelled = false;

    async function loadMatch() {
      try {
        const res = await fetch(
          `${baseUrl}/api/brands/match/${encodeURIComponent(runId!)}`,
        );
        if (!res.ok) throw new Error(await parseApiError(res));
        const raw = (await res.json()) as Record<string, unknown>;
        const normalized = normalizeMatchResponse(raw, runId!);
        if (!cancelled) {
          setIsPreview(false);
          setMatchData(normalized);
          setCompareIds(pickDefaultCompareIds(normalized));
          setErrorMsg(null);
          onMatchReady?.(normalized);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Gagal memuat data pencocokan merek dari /api/brands/match.",
          );
        }
      }
    }

    void loadMatch();
    return () => {
      cancelled = true;
    };
  }, [baseUrl, initialData, onMatchReady, runId]);

  const conflictBrandIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const group of matchData?.conflict_groups ?? []) {
      for (const id of group.brand_ids) {
        ids.add(id);
      }
    }
    return ids;
  }, [matchData?.conflict_groups]);

  const brandNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const candidate of matchData?.candidates ?? []) {
      map.set(candidate.brand_id, candidate.name);
    }
    return map;
  }, [matchData?.candidates]);

  const categories = useMemo(() => {
    const unique = new Set<string>();
    for (const candidate of matchData?.candidates ?? []) {
      unique.add(candidate.category);
    }
    return Array.from(unique);
  }, [matchData?.candidates]);

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = (matchData?.candidates ?? []).filter((candidate) => {
      if (selectedCategory !== "ALL" && candidate.category !== selectedCategory) {
        return false;
      }
      if (conflictOnly && !conflictBrandIdSet.has(candidate.brand_id)) {
        return false;
      }
      if (q) {
        const haystack =
          `${candidate.name} ${candidate.category} ${candidate.sub_category} ${candidate.reason}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "distance_asc") return a.distance_km - b.distance_km;
      if (sortBy === "budget_desc") return b.budget_range[1] - a.budget_range[1];
      return b.fit_score - a.fit_score;
    });
  }, [
    conflictBrandIdSet,
    conflictOnly,
    matchData?.candidates,
    searchQuery,
    selectedCategory,
    sortBy,
  ]);

  const comparedBrands = useMemo(() => {
    if (!matchData) return [];
    const byId = new Map(matchData.candidates.map((c) => [c.brand_id, c]));
    return compareIds
      .map((id) => byId.get(id))
      .filter((item): item is MatchedBrandCandidate => Boolean(item));
  }, [compareIds, matchData]);

  const avgFitScore = useMemo(() => {
    const list = matchData?.candidates ?? [];
    if (list.length === 0) return 0;
    const total = list.reduce((sum, item) => sum + item.fit_score, 0);
    return Math.round((total / list.length) * 10) / 10;
  }, [matchData?.candidates]);

  const totalMaxBudget = useMemo(() => {
    return (matchData?.candidates ?? []).reduce(
      (sum, item) => sum + item.budget_range[1],
      0,
    );
  }, [matchData?.candidates]);

  const bestBreakdown = useMemo(() => {
    if (comparedBrands.length === 0) return null;
    return {
      demografi: Math.max(...comparedBrands.map((b) => b.fit_breakdown.demografi)),
      kategori: Math.max(...comparedBrands.map((b) => b.fit_breakdown.kategori)),
      anggaran: Math.max(...comparedBrands.map((b) => b.fit_breakdown.anggaran)),
      radius: Math.max(...comparedBrands.map((b) => b.fit_breakdown.radius)),
      fit_score: Math.max(...comparedBrands.map((b) => b.fit_score)),
      distance_km: Math.min(...comparedBrands.map((b) => b.distance_km)),
      budget_max: Math.max(...comparedBrands.map((b) => b.budget_range[1])),
    };
  }, [comparedBrands]);

  const effectiveTargetFund = targetFund ?? 25_000_000;
  const budgetCoveragePct =
    effectiveTargetFund > 0
      ? Math.round((totalMaxBudget / effectiveTargetFund) * 1000) / 10
      : 0;

  async function handleRefreshLive() {
    if (!runId) {
      setErrorMsg(
        "Jalankan agen di tab 03 Agen AI & Approval terlebih dahulu untuk mendapatkan run_id live.",
      );
      return;
    }

    setErrorMsg(null);
    setStatusMsg(null);
    setIsRefreshing(true);
    try {
      const res = await fetch(
        `${baseUrl}/api/brands/match/${encodeURIComponent(runId)}`,
      );
      if (!res.ok) throw new Error(await parseApiError(res));
      const raw = (await res.json()) as Record<string, unknown>;
      const normalized = normalizeMatchResponse(raw, runId);
      setIsPreview(false);
      setMatchData(normalized);
      setCompareIds(pickDefaultCompareIds(normalized));
      setSelectedCategory("ALL");
      setConflictOnly(false);
      setStatusMsg(
        `Berhasil memuat ${normalized.candidates.length} kandidat merek dari backend.`,
      );
      onMatchReady?.(normalized);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal menghubungi endpoint /api/brands/match.",
      );
    } finally {
      setIsRefreshing(false);
    }
  }

  function handleOpenPreview() {
    setErrorMsg(null);
    setIsPreview(true);
    setMatchData(DEMO_BRAND_MATCH);
    setCompareIds(pickDefaultCompareIds(DEMO_BRAND_MATCH));
    setSelectedCategory("ALL");
    setConflictOnly(false);
    setSearchQuery("");
    setSortBy("fit_desc");
    setStatusMsg(
      "Menampilkan 6 profil merek sintetis di Semarang (simulasi lokal, belum terhubung ke backend Anggota 2).",
    );
  }

  function toggleCompare(brandId: string) {
    setCompareIds((prev) => {
      if (prev.includes(brandId)) {
        return prev.filter((id) => id !== brandId);
      }
      if (prev.length >= MAX_COMPARE_ITEMS) {
        setStatusMsg(
          `Maksimal ${MAX_COMPARE_ITEMS} merek dapat dibandingkan berdampingan. Hapus salah satu dulu untuk mengganti.`,
        );
        return prev;
      }
      return [...prev, brandId];
    });
  }

  const geoMeta = matchData ? GEO_SOURCE_META[matchData.geo_source] : null;

  return (
    <section className="w-full rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-sm sm:p-6">
      {/* Header Modul */}
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Merek &amp; Lokasi
            </h2>
            {isPreview && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                Mode Pratinjau
              </span>
            )}
            {geoMeta && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${geoMeta.className}`}
              >
                {geoMeta.label}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Bandingkan kecocokan sponsor (fit_score), sebaran jarak dari venue,
            dan deteksi bentrok eksklusivitas sub-kategori.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleOpenPreview}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Lihat Pratinjau Demo
          </button>
          <button
            type="button"
            onClick={() => void handleRefreshLive()}
            disabled={!runId || isRefreshing}
            title={
              runId
                ? `Panggil GET /api/brands/match/${runId}`
                : "Jalankan agen di tab 03 untuk mendapatkan run_id live"
            }
            className="rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isRefreshing ? "Memuat..." : "Muat Data Live"}
          </button>
        </div>
      </div>

      {/* Info Konteks Singkat */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span>
            Kota:{" "}
            <strong className="text-slate-900">
              {eventCity ?? "Semarang (Pratinjau)"}
            </strong>
          </span>
          <span>
            Kategori sasaran:{" "}
            <strong className="text-slate-900">
              {eventCategories.length > 0
                ? eventCategories.join(", ")
                : "F&B, Gaya Hidup"}
            </strong>
          </span>
          <span className="font-mono text-[11px]">
            run_id: {runId ?? "belum dijalankan"}
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-500">
          Fit = 0.35·Demo + 0.25·Kat + 0.20·Ang + 0.20·Rad
        </span>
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
      {isAutoLoading && (
        <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          Memuat kandidat merek dari{" "}
          <code className="font-mono text-xs">
            /api/brands/match/{runId}
          </code>
          ...
        </div>
      )}

      {/* Empty State */}
      {!matchData && !isAutoLoading && (
        <div className="mt-5 rounded-xl border border-dashed border-slate-300 p-6 text-center">
          <p className="text-sm font-medium text-slate-800">
            Belum ada hasil pencocokan merek untuk ditampilkan.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Klik <strong>Lihat Pratinjau Demo</strong> untuk melihat simulasi 6
            merek sintetis Semarang beserta tabel perbandingan berdampingan.
          </p>
        </div>
      )}

      {/* Konten Utama */}
      {matchData && (
        <div className="mt-5 space-y-6">
          {/* KPI Ringkas */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Total Kandidat Cocok
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {matchData.total_matched}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Profil B2B sintetis
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Rata-Rata Fit Score
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-sky-700">
                {avgFitScore.toLocaleString("id-ID", {
                  maximumFractionDigits: 1,
                })}
                <span className="text-xs font-normal text-slate-500">/100</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Bobot deterministik
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Potensi Anggaran Maks.
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-900 sm:text-xl">
                {formatRupiah(totalMaxBudget)}
              </p>
              <p className="mt-0.5 text-[11px] font-medium tabular-nums text-emerald-700">
                {budgetCoveragePct.toLocaleString("id-ID", {
                  maximumFractionDigits: 1,
                })}
                % dari target dana
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Grup Bentrok Eksklusivitas
              </p>
              <p
                className={`mt-1 text-2xl font-bold tabular-nums ${
                  matchData.conflict_groups.length > 0
                    ? "text-rose-700"
                    : "text-emerald-700"
                }`}
              >
                {matchData.conflict_groups.length}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {matchData.conflict_groups.length > 0
                  ? "Perlu validasi panitia"
                  : "Bebas bentrok sub-kategori"}
              </p>
            </div>
          </div>

          {/* Peringatan Konflik Sub-Kategori */}
          {matchData.conflict_groups.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
            >
              <p className="font-semibold">
                Deteksi Bentrok Eksklusivitas (sub_category)
              </p>
              <ul className="mt-1.5 space-y-1">
                {matchData.conflict_groups.map((group) => {
                  const names = group.brand_ids
                    .map((id) => brandNameById.get(id) ?? id)
                    .join(" vs ");
                  return (
                    <li key={group.sub_category}>
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                        {group.sub_category}
                      </span>{" "}
                      <strong className="font-semibold">{names}</strong> —{" "}
                      {group.message}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Tabel Perbandingan Berdampingan */}
          {comparedBrands.length >= 2 && bestBreakdown && (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/40 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Perbandingan Berdampingan ({comparedBrands.length}/
                    {MAX_COMPARE_ITEMS} merek)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Nilai tertinggi di tiap kriteria ditandai warna hijau.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCompareIds([])}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                >
                  Kosongkan Pilihan
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
                    <tr>
                      <th className="w-40 px-3.5 py-2.5 font-semibold">
                        Kriteria
                      </th>
                      {comparedBrands.map((brand) => (
                        <th key={brand.brand_id} className="px-3.5 py-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-slate-900">
                                {brand.name}
                              </p>
                              <p className="font-normal text-slate-500">
                                {brand.category} ·{" "}
                                {formatSubCategory(brand.sub_category)}
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label={`Hapus ${brand.name} dari perbandingan`}
                              onClick={() => toggleCompare(brand.brand_id)}
                              className="rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                            >
                              ×
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="px-3.5 py-2.5 font-medium text-slate-600">
                        Fit Score Total
                      </td>
                      {comparedBrands.map((b) => (
                        <td
                          key={b.brand_id}
                          className={`px-3.5 py-2.5 text-sm font-bold tabular-nums ${
                            b.fit_score === bestBreakdown.fit_score
                              ? "text-emerald-700"
                              : "text-slate-900"
                          }`}
                        >
                          {b.fit_score.toLocaleString("id-ID", {
                            maximumFractionDigits: 1,
                          })}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-medium text-slate-600">
                        Demografi (35%)
                      </td>
                      {comparedBrands.map((b) => (
                        <td
                          key={b.brand_id}
                          className={`px-3.5 py-2 tabular-nums ${
                            b.fit_breakdown.demografi === bestBreakdown.demografi
                              ? "font-semibold text-emerald-700"
                              : "text-slate-700"
                          }`}
                        >
                          {b.fit_breakdown.demografi}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-medium text-slate-600">
                        Kategori (25%)
                      </td>
                      {comparedBrands.map((b) => (
                        <td
                          key={b.brand_id}
                          className={`px-3.5 py-2 tabular-nums ${
                            b.fit_breakdown.kategori === bestBreakdown.kategori
                              ? "font-semibold text-emerald-700"
                              : "text-slate-700"
                          }`}
                        >
                          {b.fit_breakdown.kategori}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-medium text-slate-600">
                        Anggaran (20%)
                      </td>
                      {comparedBrands.map((b) => (
                        <td
                          key={b.brand_id}
                          className={`px-3.5 py-2 tabular-nums ${
                            b.fit_breakdown.anggaran === bestBreakdown.anggaran
                              ? "font-semibold text-emerald-700"
                              : "text-slate-700"
                          }`}
                        >
                          {b.fit_breakdown.anggaran}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-medium text-slate-600">
                        Radius (20%)
                      </td>
                      {comparedBrands.map((b) => (
                        <td
                          key={b.brand_id}
                          className={`px-3.5 py-2 tabular-nums ${
                            b.fit_breakdown.radius === bestBreakdown.radius
                              ? "font-semibold text-emerald-700"
                              : "text-slate-700"
                          }`}
                        >
                          {b.fit_breakdown.radius}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-medium text-slate-600">
                        Jarak ke Venue
                      </td>
                      {comparedBrands.map((b) => (
                        <td
                          key={b.brand_id}
                          className={`px-3.5 py-2 tabular-nums ${
                            b.distance_km === bestBreakdown.distance_km
                              ? "font-semibold text-emerald-700"
                              : "text-slate-700"
                          }`}
                        >
                          {b.distance_km.toLocaleString("id-ID")} km
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-medium text-slate-600">
                        Rentang Anggaran
                      </td>
                      {comparedBrands.map((b) => (
                        <td
                          key={b.brand_id}
                          className={`px-3.5 py-2 tabular-nums ${
                            b.budget_range[1] === bestBreakdown.budget_max
                              ? "font-semibold text-emerald-700"
                              : "text-slate-700"
                          }`}
                        >
                          {formatRupiah(b.budget_range[0])} –{" "}
                          {formatRupiah(b.budget_range[1])}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-medium text-slate-600">
                        Status Eksklusivitas
                      </td>
                      {comparedBrands.map((b) => {
                        const conflicted = conflictBrandIdSet.has(b.brand_id);
                        return (
                          <td key={b.brand_id} className="px-3.5 py-2">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                conflicted
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {conflicted ? "Bentrok sub-kategori" : "Aman"}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Filter & Sorting */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={selectedCategory === "ALL"}
                onClick={() => setSelectedCategory("ALL")}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  selectedCategory === "ALL"
                    ? "border-sky-600 bg-sky-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:border-sky-400"
                }`}
              >
                Semua
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={selectedCategory === cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    selectedCategory === cat
                      ? "border-sky-600 bg-sky-600 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:border-sky-400"
                  }`}
                >
                  {cat}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={conflictOnly}
                onClick={() => setConflictOnly((prev) => !prev)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  conflictOnly
                    ? "border-rose-600 bg-rose-600 text-white"
                    : "border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                }`}
              >
                Hanya Konflik
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau sub-kategori..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 sm:w-52"
              />
              <select
                aria-label="Urutkan kandidat merek"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
              >
                <option value="fit_desc">Fit Score Tertinggi</option>
                <option value="distance_asc">Jarak Terdekat</option>
                <option value="budget_desc">Anggaran Maks. Tertinggi</option>
              </select>
            </div>
          </div>

          {/* Grid Kartu Kandidat Merek */}
          {filteredCandidates.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">
              Tidak ada merek yang cocok dengan filter saat ini.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredCandidates.map((candidate) => {
                const isCompared = compareIds.includes(candidate.brand_id);
                const isConflicted = conflictBrandIdSet.has(candidate.brand_id);

                return (
                  <article
                    key={candidate.brand_id}
                    className={`flex flex-col rounded-2xl border p-4 transition ${
                      isCompared
                        ? "border-sky-400 bg-sky-50/25 ring-1 ring-sky-100"
                        : isConflicted
                          ? "border-rose-200 bg-white"
                          : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="text-sm font-semibold text-slate-900">
                            {candidate.name}
                          </h4>
                          {isConflicted && (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                              Konflik
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {candidate.category} ·{" "}
                          {formatSubCategory(candidate.sub_category)} ·{" "}
                          <span className="tabular-nums">
                            {candidate.distance_km.toLocaleString("id-ID")} km
                          </span>
                        </p>
                      </div>

                      <div className="shrink-0 rounded-xl bg-slate-900 px-2.5 py-1.5 text-center text-white">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-slate-300">
                          Fit
                        </p>
                        <p className="text-sm font-bold leading-none tabular-nums">
                          {candidate.fit_score.toLocaleString("id-ID", {
                            maximumFractionDigits: 1,
                          })}
                        </p>
                      </div>
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                      {candidate.reason}
                    </p>

                    <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                      <span className="text-slate-500">Rentang Anggaran</span>
                      <span className="font-semibold tabular-nums text-slate-900">
                        {formatRupiah(candidate.budget_range[0])} –{" "}
                        {formatRupiah(candidate.budget_range[1])}
                      </span>
                    </div>

                    {/* Rincian Fit Breakdown */}
                    <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[11px]">
                      {(
                        [
                          ["Demografi (35%)", candidate.fit_breakdown.demografi, "bg-sky-500"],
                          ["Kategori (25%)", candidate.fit_breakdown.kategori, "bg-emerald-500"],
                          ["Anggaran (20%)", candidate.fit_breakdown.anggaran, "bg-amber-500"],
                          ["Radius (20%)", candidate.fit_breakdown.radius, "bg-indigo-500"],
                        ] as const
                      ).map(([label, score, barColor]) => (
                        <div key={label}>
                          <div className="mb-0.5 flex justify-between text-slate-600">
                            <span>{label}</span>
                            <span className="font-semibold tabular-nums text-slate-900">
                              {score}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${barColor}`}
                              style={{ width: `${clampScore(score)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                      <span className="font-mono text-[10px] text-slate-400">
                        {candidate.brand_id}
                      </span>
                      <button
                        type="button"
                        aria-pressed={isCompared}
                        onClick={() => toggleCompare(candidate.brand_id)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                          isCompared
                            ? "border-sky-600 bg-sky-600 text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:border-sky-400 hover:text-sky-700"
                        }`}
                      >
                        {isCompared ? "Sedang Dibandingkan" : "+ Bandingkan"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}