"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type AgentRunStatus =
  | "PENDING"
  | "RUNNING"
  | "REPLANNING"
  | "AWAITING_HUMAN_AUTHORIZATION"
  | "APPROVED_DISPATCHING"
  | "COMPLETED"
  | "FAILED";

export type ProposalStatus = "DRAFT" | "DISPATCHED" | "ACCEPTED" | "DECLINED";

export interface AgentLogEntry {
  id: string;
  step_number?: number;
  tool_name: string;
  status: string;
  message: string;
  payload_summary?: Record<string, unknown> | null;
  duration_ms?: number | null;
  created_at: string;
}

export interface FitBreakdown {
  demografi: number;
  kategori: number;
  anggaran: number;
  radius: number;
}

export interface MatchedBrandCandidate {
  brand_id: string;
  name: string;
  category: string;
  sub_category: string;
  distance_km: number;
  budget_range: [number, number];
  fit_score: number;
  fit_breakdown: FitBreakdown;
  reason: string;
}

export interface ConflictGroup {
  sub_category: string;
  brand_ids: string[];
  message: string;
}

export interface AllocatedAsset {
  asset_code: string;
  qty: number;
}

export interface ActivationBundle {
  bundle_id: string;
  brand_id: string;
  tier_name: string;
  package_price: number;
  discount_offer: string;
  coupon_code: string;
  estimated_claims: number;
  allocated_assets: AllocatedAsset[];
}

export interface DraftProposal {
  proposal_id: string;
  brand_id: string;
  proposal_pdf_url: string;
  mou_pdf_url: string;
  status: ProposalStatus;
}

export interface DispatchedInboxEntry {
  proposal_id: string;
  brand_name: string;
  status: ProposalStatus;
}

export interface AgentRunResponse {
  run_id: string;
  event_id: string;
  status: AgentRunStatus;
  replan_count?: number;
  radius_meters?: number;
  min_fit_score?: number;
  agent_logs: AgentLogEntry[];
  candidates?: MatchedBrandCandidate[];
  conflict_groups?: ConflictGroup[];
  bundles?: ActivationBundle[];
  proposals?: DraftProposal[];
  dispatched_inbox?: DispatchedInboxEntry[];
  approval_notes?: string | null;
  error_message?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AgentTraceGateProps {
  /** URL backend FastAPI (default NEXT_PUBLIC_API_URL atau localhost:8000) */
  apiBaseUrl?: string;
  /** Event ID aktif dari Modul 01 */
  eventId?: string | null;
  /** Opsional: tampilkan nama acara aktif */
  eventTitle?: string | null;
  /** Opsional: tampilkan target dana acara aktif */
  targetFund?: number | null;
  /** Opsional: langsung muat run yang sudah ada */
  initialRunId?: string | null;
  /** Opsional: langsung tampilkan state run dari parent */
  initialRunData?: AgentRunResponse | null;
  /** Dipanggil ketika run asli (non-pratinjau) mulai/berubah status */
  onRunReady?: (data: AgentRunResponse) => void;
}

const DEFAULT_API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

const ACTIVE_POLL_STATUSES = new Set<AgentRunStatus>([
  "PENDING",
  "RUNNING",
  "REPLANNING",
  "APPROVED_DISPATCHING",
]);

const STATUS_META: Record<
  AgentRunStatus,
  { label: string; className: string; desc: string }
> = {
  PENDING: {
    label: "PENDING",
    className: "bg-slate-100 text-slate-700 border-slate-200",
    desc: "Menunggu giliran eksekusi orkestrator agen.",
  },
  RUNNING: {
    label: "RUNNING",
    className: "bg-sky-100 text-sky-800 border-sky-200",
    desc: "Agen sedang memanggil tool secara berurutan.",
  },
  REPLANNING: {
    label: "REPLANNING",
    className: "bg-amber-100 text-amber-800 border-amber-200",
    desc: "Self-correction loop aktif: memperluas radius atau menyesuaikan batas fit score.",
  },
  AWAITING_HUMAN_AUTHORIZATION: {
    label: "AWAITING_HUMAN_AUTHORIZATION",
    className: "bg-amber-100 text-amber-900 border-amber-300",
    desc: "Berhenti di Checkpoint HITL. Tool 6 terkunci sampai panitia menyetujui kandidat.",
  },
  APPROVED_DISPATCHING: {
    label: "APPROVED_DISPATCHING",
    className: "bg-sky-100 text-sky-800 border-sky-200",
    desc: "Menjalankan Tool 6 (dispatch_sponsorship_offer) ke Mock Sponsor Inbox.",
  },
  COMPLETED: {
    label: "COMPLETED",
    className: "bg-emerald-100 text-emerald-800 border-emerald-200",
    desc: "Seluruh penawaran terpilih berhasil dikirim ke Mock Sponsor Inbox.",
  },
  FAILED: {
    label: "FAILED",
    className: "bg-rose-100 text-rose-800 border-rose-200",
    desc: "Eksekusi agen berhenti karena kesalahan sistem atau API.",
  },
};

const PROPOSAL_STATUS_STYLE: Record<ProposalStatus, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  DISPATCHED: "bg-sky-100 text-sky-800",
  ACCEPTED: "bg-emerald-100 text-emerald-800",
  DECLINED: "bg-rose-100 text-rose-800",
};

const TOOL_LABELS: Record<string, string> = {
  query_audience_db: "Tool 1 · query_audience_db",
  calculate_sponsorship_tiers: "Tool 2 · calculate_sponsorship_tiers",
  search_brand_directory: "Tool 3 · search_brand_directory",
  generate_activation_bundle: "Tool 4 · generate_activation_bundle",
  compile_proposal_and_mou: "Tool 5 · compile_proposal_and_mou",
  dispatch_sponsorship_offer: "Tool 6 · dispatch_sponsorship_offer",
};

// Dataset pratinjau lokal selaras docs/contracts.md & angka dry-run Modul 01
const PREVIEW_CANDIDATES: MatchedBrandCandidate[] = [
  {
    brand_id: "uuid-brand-3",
    name: "Temu Rasa Kuliner (Sintetis)",
    category: "F&B",
    sub_category: "kuliner_modern",
    distance_km: 1.9,
    budget_range: [8_000_000, 12_500_000],
    fit_score: 86.3,
    fit_breakdown: { demografi: 89, kategori: 90, anggaran: 84, radius: 80 },
    reason: "Menu sharing cocok untuk pengunjung 21-25 thn di sekitar Simpang Lima.",
  },
  {
    brand_id: "uuid-brand-1",
    name: "Kopi Senja Nusantara (Sintetis)",
    category: "F&B",
    sub_category: "kedai_kopi",
    distance_km: 1.4,
    budget_range: [4_000_000, 8_000_000],
    fit_score: 88.5,
    fit_breakdown: { demografi: 92, kategori: 90, anggaran: 85, radius: 82 },
    reason: "Target usia 20-26 tahun sesuai 72% profil audiens festival musik.",
  },
  {
    brand_id: "uuid-brand-2",
    name: "Kopi Rindu Kala (Sintetis)",
    category: "F&B",
    sub_category: "kedai_kopi",
    distance_km: 2.6,
    budget_range: [3_500_000, 6_000_000],
    fit_score: 82.0,
    fit_breakdown: { demografi: 85, kategori: 88, anggaran: 78, radius: 74 },
    reason: "Aktif di acara komunitas kopi & musik indie Semarang.",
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
    reason: "Ditemukan setelah perluasan radius ke 10.000 m; minat streetwear 43,4%.",
  },
  {
    brand_id: "uuid-brand-5",
    name: "KilasPay Dompet Digital (Sintetis)",
    category: "Fintech",
    sub_category: "e_wallet",
    distance_km: 4.1,
    budget_range: [2_000_000, 4_500_000],
    fit_score: 74.8,
    fit_breakdown: { demografi: 78, kategori: 72, anggaran: 82, radius: 66 },
    reason: "Mendukung promo cashback tiket & transaksi QRIS di area booth.",
  },
];

const PREVIEW_CONFLICTS: ConflictGroup[] = [
  {
    sub_category: "kedai_kopi",
    brand_ids: ["uuid-brand-1", "uuid-brand-2"],
    message:
      "Terdeteksi 2 merek kedai kopi yang bersaing; perlu validasi eksklusivitas sebelum pengiriman.",
  },
];

const PREVIEW_BUNDLES: ActivationBundle[] = [
  {
    bundle_id: "uuid-bundle-3",
    brand_id: "uuid-brand-3",
    tier_name: "Title Partner",
    package_price: 10_192_500,
    discount_offer: "Voucher paket berdua Rp25.000 khusus pemegang e-ticket",
    coupon_code: "SPONSY-TEMURASA-25",
    estimated_claims: 180,
    allocated_assets: [
      { asset_code: "BOOTH-MAIN-3X3", qty: 1 },
      { asset_code: "STAGE-BRANDING", qty: 1 },
      { asset_code: "MC-ADLIB", qty: 1 },
      { asset_code: "ETICKET-BANNER", qty: 1 },
    ],
  },
  {
    bundle_id: "uuid-bundle-1",
    brand_id: "uuid-brand-1",
    tier_name: "Activation Partner",
    package_price: 5_300_000,
    discount_offer: "Diskon 20% khusus pemegang e-ticket (min. Rp30.000)",
    coupon_code: "SPONSY-SENJA-20",
    estimated_claims: 100,
    allocated_assets: [
      { asset_code: "BOOTH-A", qty: 1 },
      { asset_code: "ETICKET-BANNER", qty: 1 },
    ],
  },
  {
    bundle_id: "uuid-bundle-2",
    brand_id: "uuid-brand-2",
    tier_name: "Activation Partner",
    package_price: 5_300_000,
    discount_offer: "Beli 1 gratis 1 minuman dingin sebelum pukul 19.00 WIB",
    coupon_code: "SPONSY-RINDU-B1G1",
    estimated_claims: 100,
    allocated_assets: [
      { asset_code: "BOOTH-B", qty: 1 },
      { asset_code: "ETICKET-BANNER", qty: 1 },
    ],
  },
  {
    bundle_id: "uuid-bundle-4",
    brand_id: "uuid-brand-4",
    tier_name: "Community Supporter",
    package_price: 2_425_000,
    discount_offer: "Potongan 15% merchandise kolaborasi festival",
    coupon_code: "SPONSY-SURYA-15",
    estimated_claims: 50,
    allocated_assets: [
      { asset_code: "MC-ADLIB", qty: 1 },
      { asset_code: "ETICKET-BANNER", qty: 1 },
    ],
  },
  {
    bundle_id: "uuid-bundle-5",
    brand_id: "uuid-brand-5",
    tier_name: "Community Supporter",
    package_price: 2_425_000,
    discount_offer: "Cashback 10% pembayaran QRIS di tenant resmi",
    coupon_code: "SPONSY-KILAS-10",
    estimated_claims: 50,
    allocated_assets: [
      { asset_code: "MC-ADLIB", qty: 1 },
      { asset_code: "ETICKET-BANNER", qty: 1 },
    ],
  },
];

const PREVIEW_PROPOSALS: DraftProposal[] = [
  {
    proposal_id: "uuid-prop-3",
    brand_id: "uuid-brand-3",
    proposal_pdf_url: "",
    mou_pdf_url: "",
    status: "DRAFT",
  },
  {
    proposal_id: "uuid-prop-1",
    brand_id: "uuid-brand-1",
    proposal_pdf_url: "",
    mou_pdf_url: "",
    status: "DRAFT",
  },
  {
    proposal_id: "uuid-prop-2",
    brand_id: "uuid-brand-2",
    proposal_pdf_url: "",
    mou_pdf_url: "",
    status: "DRAFT",
  },
  {
    proposal_id: "uuid-prop-4",
    brand_id: "uuid-brand-4",
    proposal_pdf_url: "",
    mou_pdf_url: "",
    status: "DRAFT",
  },
  {
    proposal_id: "uuid-prop-5",
    brand_id: "uuid-brand-5",
    proposal_pdf_url: "",
    mou_pdf_url: "",
    status: "DRAFT",
  },
];

const PREVIEW_LOG_SEQUENCE: AgentLogEntry[] = [
  {
    id: "log-1",
    step_number: 1,
    tool_name: "query_audience_db",
    status: "SUCCESS",
    message:
      "Membaca 1.500 profil anonim. Persona dominan: Mahasiswa Akhir & Pekerja Muda di Semarang (21-25 thn).",
    duration_ms: 180,
    created_at: "2026-12-23T00:10:01Z",
  },
  {
    id: "log-2",
    step_number: 2,
    tool_name: "calculate_sponsorship_tiers",
    status: "SUCCESS",
    message:
      "Valuasi CPM/CPA target Rp25.000.000 → 1 Title Partner, 2 Activation Partner, 2 Community Supporter (total Rp25.642.500).",
    duration_ms: 95,
    created_at: "2026-12-23T00:10:02Z",
  },
  {
    id: "log-3",
    step_number: 3,
    tool_name: "search_brand_directory",
    status: "REPLANNING",
    message:
      "Iterasi awal (radius 5.000 m, min_fit_score 65): potensi anggaran non-konflik baru Rp20.342.500 (< Rp25.000.000). Memicu self-correction loop (replan 1/2).",
    duration_ms: 620,
    created_at: "2026-12-23T00:10:03Z",
  },
  {
    id: "log-4",
    step_number: 4,
    tool_name: "search_brand_directory",
    status: "SUCCESS",
    message:
      "Perluasan radius 10.000 m & min_fit_score 62: 5 merek cocok ditemukan (termasuk Surya Denim Lokal). Terdeteksi 1 konflik eksklusivitas (kedai_kopi).",
    duration_ms: 540,
    created_at: "2026-12-23T00:10:04Z",
  },
  {
    id: "log-5",
    step_number: 5,
    tool_name: "generate_activation_bundle",
    status: "SUCCESS",
    message:
      "Menyusun 5 paket aktivasi lengkap dengan alokasi booth/aset venue serta kode kupon unik.",
    duration_ms: 210,
    created_at: "2026-12-23T00:10:05Z",
  },
  {
    id: "log-6",
    step_number: 6,
    tool_name: "compile_proposal_and_mou",
    status: "WAITING",
    message:
      "5 draf proposal & MoU selesai dibuat (status DRAFT). Agen berhenti di AWAITING_HUMAN_AUTHORIZATION menunggu keputusan panitia.",
    duration_ms: 880,
    created_at: "2026-12-23T00:10:06Z",
  },
];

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

function logBadgeClass(status: string): string {
  const normalized = status.toUpperCase();
  if (normalized === "SUCCESS" || normalized === "COMPLETED") {
    return "bg-emerald-100 text-emerald-800";
  }
  if (normalized === "REPLANNING" || normalized === "WAITING") {
    return "bg-amber-100 text-amber-800";
  }
  if (normalized === "FAILED" || normalized === "ERROR") {
    return "bg-rose-100 text-rose-800";
  }
  return "bg-sky-100 text-sky-800";
}

function logDotClass(status: string): string {
  const normalized = status.toUpperCase();
  if (normalized === "SUCCESS" || normalized === "COMPLETED") {
    return "bg-emerald-500";
  }
  if (normalized === "REPLANNING" || normalized === "WAITING") {
    return "bg-amber-500";
  }
  if (normalized === "FAILED" || normalized === "ERROR") {
    return "bg-rose-500";
  }
  return "bg-sky-500";
}

function normalizeRunResponse(
  raw: Record<string, unknown>,
  fallbackEventId: string,
): AgentRunResponse {
  const runId =
    typeof raw.run_id === "string"
      ? raw.run_id
      : typeof raw.id === "string"
        ? raw.id
        : "";
  const statusValue = (
    typeof raw.status === "string" ? raw.status : "PENDING"
  ) as AgentRunStatus;
  const logsRaw = Array.isArray(raw.agent_logs)
    ? raw.agent_logs
    : Array.isArray(raw.logs)
      ? raw.logs
      : [];

  return {
    run_id: runId,
    event_id: typeof raw.event_id === "string" ? raw.event_id : fallbackEventId,
    status: statusValue,
    replan_count:
      typeof raw.replan_count === "number" ? raw.replan_count : undefined,
    radius_meters:
      typeof raw.radius_meters === "number" ? raw.radius_meters : undefined,
    min_fit_score:
      typeof raw.min_fit_score === "number" ? raw.min_fit_score : undefined,
    agent_logs: logsRaw as AgentLogEntry[],
    candidates: Array.isArray(raw.candidates)
      ? (raw.candidates as MatchedBrandCandidate[])
      : undefined,
    conflict_groups: Array.isArray(raw.conflict_groups)
      ? (raw.conflict_groups as ConflictGroup[])
      : undefined,
    bundles: Array.isArray(raw.bundles)
      ? (raw.bundles as ActivationBundle[])
      : undefined,
    proposals: Array.isArray(raw.proposals)
      ? (raw.proposals as DraftProposal[])
      : undefined,
    dispatched_inbox: Array.isArray(raw.dispatched_inbox)
      ? (raw.dispatched_inbox as DispatchedInboxEntry[])
      : undefined,
    approval_notes:
      typeof raw.approval_notes === "string" ? raw.approval_notes : null,
    error_message:
      typeof raw.error_message === "string" ? raw.error_message : null,
    created_at: typeof raw.created_at === "string" ? raw.created_at : undefined,
    updated_at: typeof raw.updated_at === "string" ? raw.updated_at : undefined,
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
    // Abaikan jika bukan JSON
  }
  return `Permintaan gagal (status ${res.status}).`;
}

export default function AgentTraceGate({
  apiBaseUrl = DEFAULT_API_BASE,
  eventId = null,
  eventTitle = null,
  targetFund = null,
  initialRunId = null,
  initialRunData = null,
  onRunReady,
}: AgentTraceGateProps) {
  const baseUrl = apiBaseUrl.replace(/\/$/, "");
  const previewTimersRef = useRef<number[]>([]);

  const [radiusMeters, setRadiusMeters] = useState("5000");
  const [minFitScore, setMinFitScore] = useState("65");

  const [runData, setRunData] = useState<AgentRunResponse | null>(initialRunData);
  const [isPreview, setIsPreview] = useState(false);

  const [selectedBrandIds, setSelectedBrandIds] = useState<string[]>(() => {
    if (!initialRunData?.candidates) return [];
    return initialRunData.candidates.map((item) => item.brand_id);
  });
  const [approvalNotes, setApprovalNotes] = useState("");

  const [isStarting, setIsStarting] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  function clearPreviewTimers() {
    for (const timerId of previewTimersRef.current) {
      window.clearTimeout(timerId);
    }
    previewTimersRef.current = [];
  }

  useEffect(() => {
    return () => {
      for (const timerId of previewTimersRef.current) {
        window.clearTimeout(timerId);
      }
      previewTimersRef.current = [];
    };
  }, []);

  // Muat run awal jika parent mengirimkan initialRunId
  useEffect(() => {
    if (!initialRunId || initialRunData) return;
    let cancelled = false;

    async function loadInitialRun() {
      try {
        const res = await fetch(
          `${baseUrl}/api/agent/${encodeURIComponent(initialRunId!)}`,
        );
        if (!res.ok) throw new Error(await parseApiError(res));
        const raw = (await res.json()) as Record<string, unknown>;
        const normalized = normalizeRunResponse(raw, eventId ?? "");
        if (!cancelled) {
          setIsPreview(false);
          setRunData(normalized);
          if (normalized.candidates && normalized.candidates.length > 0) {
            setSelectedBrandIds(normalized.candidates.map((c) => c.brand_id));
          }
          onRunReady?.(normalized);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Gagal memuat status run agen.",
          );
        }
      }
    }

    void loadInitialRun();
    return () => {
      cancelled = true;
    };
  }, [baseUrl, eventId, initialRunData, initialRunId, onRunReady]);

  // Polling status run live selama agen masih berjalan
  const activePollRunId =
    !isPreview && runData && ACTIVE_POLL_STATUSES.has(runData.status)
      ? runData.run_id
      : null;

  useEffect(() => {
    if (!activePollRunId) return;
    let cancelled = false;
    let timerId: number | null = null;

    async function poll() {
      try {
        const res = await fetch(
          `${baseUrl}/api/agent/${encodeURIComponent(activePollRunId!)}`,
        );
        if (!res.ok) throw new Error(await parseApiError(res));
        const raw = (await res.json()) as Record<string, unknown>;
        const normalized = normalizeRunResponse(raw, eventId ?? "");
        if (cancelled) return;

        setRunData(normalized);
        onRunReady?.(normalized);

        if (normalized.status === "AWAITING_HUMAN_AUTHORIZATION") {
          setSelectedBrandIds((prev) =>
            prev.length > 0
              ? prev
              : (normalized.candidates ?? []).map((c) => c.brand_id),
          );
        } else if (ACTIVE_POLL_STATUSES.has(normalized.status)) {
          timerId = window.setTimeout(() => {
            void poll();
          }, 2000);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Gagal memperbarui log orkestrasi agen.",
          );
        }
      }
    }

    timerId = window.setTimeout(() => {
      void poll();
    }, 2000);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [activePollRunId, baseUrl, eventId, onRunReady]);

  const bundleByBrand = useMemo(() => {
    const map = new Map<string, ActivationBundle>();
    for (const bundle of runData?.bundles ?? []) {
      map.set(bundle.brand_id, bundle);
    }
    return map;
  }, [runData?.bundles]);

  const proposalByBrand = useMemo(() => {
    const map = new Map<string, DraftProposal>();
    for (const proposal of runData?.proposals ?? []) {
      map.set(proposal.brand_id, proposal);
    }
    return map;
  }, [runData?.proposals]);

  const selectedTotalValue = useMemo(() => {
    return selectedBrandIds.reduce((sum, brandId) => {
      return sum + (bundleByBrand.get(brandId)?.package_price ?? 0);
    }, 0);
  }, [bundleByBrand, selectedBrandIds]);

  const activeConflicts = useMemo(() => {
    const selectedSet = new Set(selectedBrandIds);
    return (runData?.conflict_groups ?? []).filter(
      (group) =>
        group.brand_ids.filter((id) => selectedSet.has(id)).length >= 2,
    );
  }, [runData?.conflict_groups, selectedBrandIds]);

  const effectiveTargetFund = targetFund ?? 25_000_000;
  const selectedCoveragePct =
    effectiveTargetFund > 0
      ? Math.round((selectedTotalValue / effectiveTargetFund) * 1000) / 10
      : 0;

  async function handleStartLiveRun() {
    if (!eventId) {
      setErrorMsg(
        "Simpan misi acara di tab 01 Audiens & Valuasi terlebih dahulu, atau gunakan tombol Jalankan Pratinjau Simulasi.",
      );
      return;
    }

    const parsedRadius = Number(radiusMeters);
    const parsedMinFit = Number(minFitScore);
    if (!Number.isFinite(parsedRadius) || parsedRadius < 500) {
      setErrorMsg("Radius awal minimal 500 meter.");
      return;
    }
    if (!Number.isFinite(parsedMinFit) || parsedMinFit < 0 || parsedMinFit > 100) {
      setErrorMsg("Nilai min_fit_score harus berada di antara 0 dan 100.");
      return;
    }

    clearPreviewTimers();
    setErrorMsg(null);
    setStatusMsg(null);
    setIsStarting(true);

    try {
      const res = await fetch(`${baseUrl}/api/agent/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: eventId,
          radius_meters: Math.round(parsedRadius),
          min_fit_score: Math.round(parsedMinFit),
        }),
      });
      if (!res.ok) throw new Error(await parseApiError(res));

      const raw = (await res.json()) as Record<string, unknown>;
      const normalized = normalizeRunResponse(raw, eventId);
      setIsPreview(false);
      setRunData(normalized);
      setSelectedBrandIds(
        (normalized.candidates ?? []).map((item) => item.brand_id),
      );
      setApprovalNotes("");
      setStatusMsg(`Orkestrasi agen dimulai (run_id: ${normalized.run_id}).`);
      onRunReady?.(normalized);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal menjalankan endpoint /api/agent/run (pastikan backend Modul 03 sudah aktif).",
      );
    } finally {
      setIsStarting(false);
    }
  }

  function handleStartPreviewSimulation() {
    clearPreviewTimers();
    setErrorMsg(null);
    setStatusMsg(
      "Menjalankan simulasi lokal (belum memanggil backend Modul 03). Perhatikan self-correction loop & Checkpoint HITL.",
    );
    setIsPreview(true);
    setApprovalNotes(
      "Prioritaskan Kopi Senja Nusantara untuk eksklusivitas kedai kopi.",
    );
    setSelectedBrandIds(PREVIEW_CANDIDATES.map((c) => c.brand_id));

    setRunData({
      run_id: "demo-run-001",
      event_id: eventId ?? "demo-preview-event",
      status: "RUNNING",
      replan_count: 0,
      radius_meters: Number(radiusMeters) || 5000,
      min_fit_score: Number(minFitScore) || 65,
      agent_logs: [PREVIEW_LOG_SEQUENCE[0]],
    });

    const stepDelays = [550, 1100, 1850, 2500, 3150];
    stepDelays.forEach((delay, index) => {
      const logCount = index + 2;
      const isFinalStep = logCount === PREVIEW_LOG_SEQUENCE.length;
      const isReplanStep = logCount === 3;
      const isAfterReplan = logCount >= 4;

      const timerId = window.setTimeout(() => {
        setRunData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            status: isFinalStep
              ? "AWAITING_HUMAN_AUTHORIZATION"
              : isReplanStep
                ? "REPLANNING"
                : "RUNNING",
            replan_count: isReplanStep || isAfterReplan ? 1 : 0,
            radius_meters: isAfterReplan ? 10_000 : Number(radiusMeters) || 5000,
            min_fit_score: isAfterReplan ? 62 : Number(minFitScore) || 65,
            agent_logs: PREVIEW_LOG_SEQUENCE.slice(0, logCount),
            candidates: isFinalStep ? PREVIEW_CANDIDATES : prev.candidates,
            conflict_groups: isFinalStep
              ? PREVIEW_CONFLICTS
              : prev.conflict_groups,
            bundles: isFinalStep ? PREVIEW_BUNDLES : prev.bundles,
            proposals: isFinalStep ? PREVIEW_PROPOSALS : prev.proposals,
          };
        });
      }, delay);

      previewTimersRef.current.push(timerId);
    });
  }

  function handleResetPreview() {
    clearPreviewTimers();
    setRunData(null);
    setIsPreview(false);
    setSelectedBrandIds([]);
    setApprovalNotes("");
    setErrorMsg(null);
    setStatusMsg(null);
  }

  function toggleBrandSelection(brandId: string) {
    setSelectedBrandIds((prev) =>
      prev.includes(brandId)
        ? prev.filter((id) => id !== brandId)
        : [...prev, brandId],
    );
  }

  async function handleApproveDispatch() {
    if (!runData) return;
    if (selectedBrandIds.length === 0) {
      setErrorMsg("Pilih minimal 1 merek untuk dikirimkan proposal.");
      return;
    }

    setErrorMsg(null);
    setStatusMsg(null);
    setIsApproving(true);

    if (isPreview) {
      setRunData((prev) =>
        prev
          ? {
              ...prev,
              status: "APPROVED_DISPATCHING",
              approval_notes: approvalNotes.trim() || null,
            }
          : prev,
      );

      const timerId = window.setTimeout(() => {
        const approvedSet = new Set(selectedBrandIds);
        const dispatchedEntries: DispatchedInboxEntry[] = (
          runData.proposals ?? []
        )
          .filter((prop) => approvedSet.has(prop.brand_id))
          .map((prop) => {
            const candidate = (runData.candidates ?? []).find(
              (c) => c.brand_id === prop.brand_id,
            );
            return {
              proposal_id: prop.proposal_id,
              brand_name: candidate?.name ?? prop.brand_id,
              status: "DISPATCHED",
            };
          });

        const dispatchLog: AgentLogEntry = {
          id: "log-7-dispatch",
          step_number: 7,
          tool_name: "dispatch_sponsorship_offer",
          status: "SUCCESS",
          message: `Mengirim ${dispatchedEntries.length} penawaran terpilih ke Mock Sponsor Inbox${
            approvalNotes.trim()
              ? ` · Catatan panitia: "${approvalNotes.trim()}"`
              : ""
          }.`,
          duration_ms: 240,
          created_at: new Date().toISOString(),
        };

        setRunData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            status: "COMPLETED",
            agent_logs: [...prev.agent_logs, dispatchLog],
            proposals: (prev.proposals ?? []).map((prop) =>
              approvedSet.has(prop.brand_id)
                ? { ...prop, status: "DISPATCHED" }
                : prop,
            ),
            dispatched_inbox: dispatchedEntries,
          };
        });
        setIsApproving(false);
        setStatusMsg(
          `Simulasi selesai: ${dispatchedEntries.length} proposal berpindah ke status DISPATCHED (siap dicek di Modul 04 Inbox).`,
        );
      }, 750);

      previewTimersRef.current.push(timerId);
      return;
    }

    try {
      const res = await fetch(
        `${baseUrl}/api/agent/${encodeURIComponent(runData.run_id)}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            approved_brand_ids: selectedBrandIds,
            approval_notes: approvalNotes.trim(),
          }),
        },
      );
      if (!res.ok) throw new Error(await parseApiError(res));

      const approveBody = (await res.json()) as Record<string, unknown>;
      const refreshRes = await fetch(
        `${baseUrl}/api/agent/${encodeURIComponent(runData.run_id)}`,
      );
      let nextRun: AgentRunResponse;
      if (refreshRes.ok) {
        const refreshedRaw = (await refreshRes.json()) as Record<string, unknown>;
        nextRun = normalizeRunResponse(refreshedRaw, runData.event_id);
      } else {
        nextRun = {
          ...runData,
          status: "APPROVED_DISPATCHING",
          dispatched_inbox: Array.isArray(approveBody.inbox_entries)
            ? (approveBody.inbox_entries as DispatchedInboxEntry[])
            : runData.dispatched_inbox,
        };
      }

      setRunData(nextRun);
      onRunReady?.(nextRun);
      setStatusMsg(
        `Persetujuan dikirim (${selectedBrandIds.length} merek disetujui). Tool 6 dijalankan.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memanggil endpoint persetujuan /approve.",
      );
    } finally {
      setIsApproving(false);
    }
  }

  const statusMeta = runData ? STATUS_META[runData.status] : null;
  const isAwaitingApproval = runData?.status === "AWAITING_HUMAN_AUTHORIZATION";
  const isCompleted = runData?.status === "COMPLETED";

  return (
    <section className="w-full rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-sm sm:p-6">
      {/* Header Modul */}
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Agen AI &amp; Approval Gate
            </h2>
            {isPreview && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                Mode Pratinjau
              </span>
            )}
            {statusMeta && (
              <span
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${statusMeta.className}`}
              >
                {statusMeta.label}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Pantau orkestrasi Tool 1–5, self-correction loop, dan kunci
            persetujuan manusia sebelum Tool 6 mengirim penawaran.
          </p>
        </div>

        {runData && (
          <button
            type="button"
            onClick={handleResetPreview}
            className="self-start rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:self-center"
          >
            Reset Trace
          </button>
        )}
      </div>

      {/* Notifikasi Error / Status */}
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

      {/* Panel Kontrol Pemicu Agen */}
      <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-5">
            <p className="text-xs font-medium text-slate-500">Acara Aktif</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {eventTitle ?? "Festival Musik Indie Semarang (Pratinjau)"}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
              event_id: {eventId ?? "belum tersimpan di backend"}
              {targetFund ? ` · target ${formatRupiah(targetFund)}` : ""}
            </p>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="agent-radius"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Radius Awal (m)
            </label>
            <input
              id="agent-radius"
              type="number"
              min={500}
              step={500}
              value={radiusMeters}
              onChange={(e) => setRadiusMeters(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="agent-min-fit"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Min Fit Score
            </label>
            <input
              id="agent-min-fit"
              type="number"
              min={0}
              max={100}
              value={minFitScore}
              onChange={(e) => setMinFitScore(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
            />
          </div>

          <div className="flex flex-wrap gap-2 md:col-span-3 md:justify-end">
            <button
              type="button"
              onClick={handleStartPreviewSimulation}
              disabled={isApproving}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
            >
              Simulasi Lokal
            </button>
            <button
              type="button"
              onClick={() => void handleStartLiveRun()}
              disabled={isStarting || !eventId}
              title={
                eventId
                  ? "Panggil POST /api/agent/run"
                  : "Simpan misi acara di tab 01 terlebih dahulu"
              }
              className="rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isStarting ? "Memulai..." : "Jalankan Agen AI"}
            </button>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {!runData && (
        <div className="mt-5 rounded-xl border border-dashed border-slate-300 p-6 text-center">
          <p className="text-sm font-medium text-slate-800">
            Belum ada sesi orkestrasi agen yang dijalankan.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Klik <strong>Simulasi Lokal</strong> untuk mencoba alur Tool 1–5,
            self-correction loop, dan Checkpoint HITL tanpa menunggu backend
            Modul 03.
          </p>
        </div>
      )}

      {/* Tampilan Run Aktif */}
      {runData && (
        <div className="mt-5 space-y-6">
          {/* Strip Meta Run */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Run ID</p>
              <p className="mt-1 truncate font-mono text-xs font-semibold text-slate-900">
                {runData.run_id}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Self-Correction Loop
              </p>
              <p className="mt-1 text-sm font-bold tabular-nums text-slate-900">
                {runData.replan_count ?? 0} / 2 iterasi
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Radius Pencarian Aktif
              </p>
              <p className="mt-1 text-sm font-bold tabular-nums text-slate-900">
                {(runData.radius_meters ?? Number(radiusMeters)).toLocaleString(
                  "id-ID",
                )}{" "}
                m
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Batas Min Fit Score
              </p>
              <p className="mt-1 text-sm font-bold tabular-nums text-slate-900">
                {runData.min_fit_score ?? Number(minFitScore)}
              </p>
            </div>
          </div>

          {statusMeta && (
            <div className="rounded-xl border border-sky-100 bg-sky-50/70 px-4 py-3 text-sm text-slate-800">
              <strong className="font-semibold text-sky-900">Status saat ini:</strong>{" "}
              {statusMeta.desc}
            </div>
          )}

          {/* Timeline Agent Trace Logs */}
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Jejak Eksekusi Agen (agent_logs)
              </h3>
              <span className="text-xs tabular-nums text-slate-500">
                {runData.agent_logs.length} langkah tercatat
              </span>
            </div>

            <ol className="space-y-2.5 border-l-2 border-slate-200 pl-4">
              {runData.agent_logs.map((entry) => (
                <li
                  key={entry.id}
                  className="relative rounded-xl border border-slate-200 bg-white p-3.5"
                >
                  <span
                    aria-hidden="true"
                    className={`absolute -left-[23px] top-4 h-3 w-3 rounded-full ring-4 ring-white ${logDotClass(entry.status)}`}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900">
                        {TOOL_LABELS[entry.tool_name] ?? entry.tool_name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${logBadgeClass(entry.status)}`}
                      >
                        {entry.status}
                      </span>
                    </div>
                    {typeof entry.duration_ms === "number" && (
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {entry.duration_ms} ms
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {entry.message}
                  </p>
                </li>
              ))}
            </ol>
          </div>

          {/* Checkpoint Human-in-the-Loop (Approval Gate) */}
          {(isAwaitingApproval || isCompleted) &&
            runData.candidates &&
            runData.candidates.length > 0 && (
              <div className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/40 p-4 sm:p-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                      Checkpoint Human-in-the-Loop (Wajib)
                    </p>
                    <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                      {isCompleted
                        ? "Keputusan Persetujuan Sudah Dieksekusi"
                        : "Pilih Merek untuk Diotorisasi ke Tool 6"}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">
                      {isCompleted
                        ? "Tool 6 (dispatch_sponsorship_offer) telah dijalankan sesuai pilihan panitia."
                        : "Centang merek yang disetujui, tinjau bentrok eksklusivitas, lalu isi catatan sebelum mengirim penawaran."}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-right">
                    <p className="text-[11px] text-slate-500">
                      Total Nilai Terpilih ({selectedBrandIds.length} merek)
                    </p>
                    <p className="text-base font-bold tabular-nums text-slate-900">
                      {formatRupiah(selectedTotalValue)}
                    </p>
                    <p
                      className={`text-[11px] font-medium tabular-nums ${
                        selectedCoveragePct >= 100
                          ? "text-emerald-700"
                          : "text-amber-700"
                      }`}
                    >
                      {selectedCoveragePct.toLocaleString("id-ID", {
                        maximumFractionDigits: 1,
                      })}
                      % dari target
                    </p>
                  </div>
                </div>

                {/* Peringatan Konflik Eksklusivitas */}
                {activeConflicts.length > 0 && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
                  >
                    <p className="font-semibold">
                      Peringatan Bentrok Eksklusivitas Terdeteksi
                    </p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {activeConflicts.map((group) => (
                        <li key={group.sub_category}>
                          <strong className="font-semibold">
                            {formatSubCategory(group.sub_category)}:
                          </strong>{" "}
                          {group.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Daftar Kandidat & Bundle */}
                <div className="space-y-2.5">
                  {runData.candidates.map((candidate) => {
                    const checked = selectedBrandIds.includes(candidate.brand_id);
                    const bundle = bundleByBrand.get(candidate.brand_id);
                    const proposal = proposalByBrand.get(candidate.brand_id);
                    const isInActiveConflict = activeConflicts.some((g) =>
                      g.brand_ids.includes(candidate.brand_id),
                    );

                    return (
                      <label
                        key={candidate.brand_id}
                        className={`flex cursor-pointer flex-col gap-3 rounded-xl border bg-white p-4 transition sm:flex-row sm:items-start sm:justify-between ${
                          checked
                            ? isInActiveConflict
                              ? "border-rose-300 ring-1 ring-rose-100"
                              : "border-sky-400 ring-1 ring-sky-100"
                            : "border-slate-200 opacity-75"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isCompleted || isApproving}
                            onChange={() =>
                              toggleBrandSelection(candidate.brand_id)
                            }
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 disabled:cursor-not-allowed"
                          />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900">
                                {candidate.name}
                              </span>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                {candidate.category} ·{" "}
                                {formatSubCategory(candidate.sub_category)}
                              </span>
                              <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-sky-800">
                                Fit {candidate.fit_score}
                              </span>
                              {proposal && (
                                <span
                                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${PROPOSAL_STATUS_STYLE[proposal.status]}`}
                                >
                                  {proposal.status}
                                </span>
                              )}
                            </div>

                            <p className="mt-1 text-xs text-slate-600">
                              {candidate.reason}
                            </p>

                            {bundle && (
                              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
                                <span>
                                  Tier:{" "}
                                  <strong className="text-slate-800">
                                    {bundle.tier_name}
                                  </strong>
                                </span>
                                <span>
                                  Kupon:{" "}
                                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                                    {bundle.coupon_code}
                                  </code>
                                </span>
                                <span>
                                  Aset:{" "}
                                  {bundle.allocated_assets
                                    .map((a) => `${a.asset_code} x${a.qty}`)
                                    .join(", ")}
                                </span>
                              </div>
                            )}

                            {proposal && (
                              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                                {proposal.proposal_pdf_url ? (
                                  <a
                                    href={proposal.proposal_pdf_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="font-medium text-sky-700 underline underline-offset-2"
                                  >
                                    PDF Proposal
                                  </a>
                                ) : (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-500">
                                    PDF Proposal (simulasi)
                                  </span>
                                )}
                                {proposal.mou_pdf_url ? (
                                  <a
                                    href={proposal.mou_pdf_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="font-medium text-sky-700 underline underline-offset-2"
                                  >
                                    PDF MoU
                                  </a>
                                ) : (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-500">
                                    PDF MoU (simulasi)
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 pl-7 text-left sm:pl-0 sm:text-right">
                          <p className="text-sm font-bold tabular-nums text-slate-900">
                            {bundle
                              ? formatRupiah(bundle.package_price)
                              : `${formatRupiah(candidate.budget_range[0])} – ${formatRupiah(candidate.budget_range[1])}`}
                          </p>
                          <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                            Jarak {candidate.distance_km.toLocaleString("id-ID")}{" "}
                            km
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {/* Catatan Persetujuan & Tombol Eksekusi Tool 6 */}
                {!isCompleted && (
                  <div className="space-y-3 border-t border-amber-200 pt-4">
                    <div>
                      <label
                        htmlFor="approval-notes"
                        className="mb-1 block text-xs font-medium text-slate-700"
                      >
                        Catatan Otorisasi Panitia (approval_notes)
                      </label>
                      <textarea
                        id="approval-notes"
                        rows={2}
                        value={approvalNotes}
                        onChange={(e) => setApprovalNotes(e.target.value)}
                        placeholder="Contoh: Prioritaskan Kopi Senja untuk eksklusivitas kedai kopi."
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-slate-600">
                        Mengklik tombol ini akan memanggil{" "}
                        <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] text-slate-800">
                          POST /api/agent/{runData.run_id}/approve
                        </code>
                        {isPreview ? " (mode simulasi lokal)." : "."}
                      </p>

                      <button
                        type="button"
                        disabled={isApproving || selectedBrandIds.length === 0}
                        onClick={() => void handleApproveDispatch()}
                        className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isApproving
                          ? "Mengirim Penawaran..."
                          : `Setujui & Kirim ${selectedBrandIds.length} Penawaran`}
                      </button>
                    </div>
                  </div>
                )}

                {/* Ringkasan Dispatched setelah COMPLETED */}
                {isCompleted &&
                  runData.dispatched_inbox &&
                  runData.dispatched_inbox.length > 0 && (
                    <div className="rounded-xl border border-emerald-200 bg-white p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                        Hasil Tool 6 · Masuk ke Mock Sponsor Inbox
                      </p>
                      <ul className="mt-2 space-y-1.5 text-xs">
                        {runData.dispatched_inbox.map((item) => (
                          <li
                            key={item.proposal_id}
                            className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 last:border-0 last:pb-0"
                          >
                            <span className="font-medium text-slate-800">
                              {item.brand_name}
                            </span>
                            <span className="rounded-full bg-sky-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-800">
                              {item.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>
            )}
        </div>
      )}
    </section>
  );
}