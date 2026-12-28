"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Database,
  FileText,
  History,
  MapPinOff,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
} from "lucide-react";
import {
  AgentCommandBar,
  type ParsedSponsorsAttachment,
  type PreviousSponsorItem,
} from "./AgentCommandBar";
import { SponsorPreviewModal } from "./SponsorPreviewModal";

export type AgentNodeStatus =
  | "idle"
  | "running"
  | "done"
  | "replan"
  | "waiting_hitl"
  | "approved"
  | "rejected";

export interface AgentPipelineNode {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  durationLabel: string;
  status: AgentNodeStatus;
}

export interface AgentTraceEntry {
  id: string;
  nodeCode: string;
  timestamp: string;
  level: "info" | "warn" | "success" | "gate";
  title: string;
  detail: string;
}

export interface HitlCandidate {
  id: string;
  brand_code: string;
  name: string;
  category: string;
  sub_category: string;
  fit_score: number;
  distance_km: number | null;
  budget_min: number;
  budget_max: number;
  matched_tier: "Title Partner" | "Activation Partner" | "Community Supporter";
  base_deal: number;
  has_conflict: boolean;
  conflict_sub_category: string | null;
  recommended: boolean;
  sandbox_email: string;
  awareness_value?: number;
  conversion_value?: number;
  asset_value?: number;
  is_previous_sponsor?: boolean;
  has_location?: boolean;
  historical_tier?: string | null;
  historical_amount?: number | null;
}

export interface ApprovedShortlistPayload {
  runId: string;
  includeCoupon: boolean;
  includeExclusivity: boolean;
  resolvedConflictWinnerId: string | null;
  resolvedConflictWinners?: Record<string, string>;
  approvedCandidates: HitlCandidate[];
  approvedAt: string;
}

export interface AgentTraceGateProps {
  apiBaseUrl?: string;
  eventId?: string | null;
  runId?: string | null;
  eventName?: string | null;
  eventCity?: string | null;
  targetFund?: number | null;
  initialRunData?: LiveAgentRunResponse | null;
  onRunCreated?: (runId: string) => void;
  onApproved?: (payload: ApprovedShortlistPayload) => void;
  onNextStep?: () => void;
  onPreviewChange?: (active: boolean) => void;
}

interface LiveRunMeta {
  replanCount: number;
  initialRadiusKm: number;
  finalRadiusKm: number;
  totalCandidates: number;
  avgCpa: number | null;
  exclMult: number;
}

interface LiveAgentLog {
  id?: string;
  step_order?: number;
  phase?: string;
  tool_name?: string | null;
  status?: string;
  message?: string;
  metadata_json?: Record<string, unknown>;
  created_at?: string;
}

interface LiveAgentBundle {
  id?: string;
  brand_id: string;
  brand_name?: string;
  brand_code?: string;
  tier_name: string;
  package_price: number;
  is_exclusive?: boolean;
  include_coupon?: boolean;
  has_conflict?: boolean;
  fit_score?: number;
  is_previous_sponsor?: boolean;
  has_location?: boolean;
}

interface ConflictGroupView {
  subCategory: string;
  candidates: HitlCandidate[];
  recommendedId: string | null;
}

export interface LiveAgentRunResponse {
  run_id?: string;
  status?: string;
  previous_run_id?: string;
  revision_note?: string;
  applied_revision?: {
    parse_source?: string;
    preferred_categories?: string[];
    only_preferred_categories?: boolean;
    min_budget_max?: number | null;
    max_budget_max?: number | null;
    excluded_brands?: string[];
    excluded_categories?: string[];
    previous_sponsors_count?: number;
    initial_radius_meters?: number;
    strict_category?: boolean;
    include_coupon_default?: boolean;
    is_exclusive?: boolean;
    max_bundles?: number;
  };
  run?: {
    id?: string;
    status?: string;
    replan_count?: number;
    search_radius_meters?: number;
    is_exclusive?: boolean;
    include_coupon_default?: boolean;
    include_coupon?: boolean;
    approved_brand_ids?: string[] | null;
    resolved_conflict_winner_id?: string | null;
    resolved_conflict_winners?: Record<string, string> | null;
    approved_at?: string | null;
    updated_at?: string | null;
    audience_summary?: { total_attendees?: number };
    valuation_result?: {
      applied_pricing?: {
        exclusivity_multiplier?: number;
        avg_cpa?: number;
      };
      tiers?: Array<{
        tier_name?: string;
        awareness_value?: number;
        conversion_value?: number;
        asset_value?: number;
      }>;
    };
    candidate_brands?: Array<{
      id: string;
      brand_code?: string;
      name?: string;
      category?: string;
      sub_category?: string;
      fit_score?: number;
      distance_km?: number | null;
      budget_min?: number;
      budget_max?: number;
      has_conflict?: boolean;
      conflict_sub_category?: string | null;
      sandbox_email?: string;
      is_previous_sponsor?: boolean;
      has_location?: boolean;
      historical_tier?: string | null;
      historical_amount?: number | null;
    }>;
    conflict_groups?: Array<{
      sub_category?: string;
      category?: string;
      brand_ids?: string[];
      recommended_brand_id?: string;
      reason?: string;
    }>;
  };
  logs?: LiveAgentLog[];
  bundles?: LiveAgentBundle[];
}

const DEFAULT_API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

const AGENT_API_PATHS = {
  run: "/api/agent/run",
  parseSponsors: "/api/agent/parse-sponsors",
  sponsorTemplate: "/api/agent/sponsor-template",
  approve: (runId: string) => `/api/agent/${encodeURIComponent(runId)}/approve`,
  revise: (runId: string) => `/api/agent/${encodeURIComponent(runId)}/revise`,
};

const DEMO_META: LiveRunMeta = {
  replanCount: 1,
  initialRadiusKm: 5,
  finalRadiusKm: 10,
  totalCandidates: 6,
  avgCpa: 11_000,
  exclMult: 1.25,
};

const DEMO_CANDIDATES: HitlCandidate[] = [
  {
    id: "uuid-brand-3",
    brand_code: "BRD-003",
    name: "Temu Rasa Kuliner",
    category: "F&B",
    sub_category: "kuliner_modern",
    fit_score: 86.3,
    distance_km: 1.9,
    budget_min: 8_000_000,
    budget_max: 12_500_000,
    matched_tier: "Title Partner",
    base_deal: 10_192_500,
    awareness_value: 2_362_500,
    conversion_value: 1_980_000,
    asset_value: 5_850_000,
    has_conflict: false,
    conflict_sub_category: null,
    recommended: true,
    sandbox_email: "partnership+temurasa@sponsy.sandbox",
  },
  {
    id: "uuid-brand-1",
    brand_code: "BRD-001",
    name: "Kopi Senja Nusantara",
    category: "F&B",
    sub_category: "kedai_kopi",
    fit_score: 88.5,
    distance_km: 1.4,
    budget_min: 4_000_000,
    budget_max: 8_000_000,
    matched_tier: "Activation Partner",
    base_deal: 5_250_000,
    awareness_value: 1_050_000,
    conversion_value: 1_050_000,
    asset_value: 3_150_000,
    has_conflict: true,
    conflict_sub_category: "kedai_kopi",
    recommended: true,
    sandbox_email: "brand+kopisenja@sponsy.sandbox",
  },
  {
    id: "uuid-brand-2",
    brand_code: "BRD-002",
    name: "Kopi Rindu Kala",
    category: "F&B",
    sub_category: "kedai_kopi",
    fit_score: 82.0,
    distance_km: 2.6,
    budget_min: 3_500_000,
    budget_max: 6_000_000,
    matched_tier: "Activation Partner",
    base_deal: 4_500_000,
    awareness_value: 950_000,
    conversion_value: 900_000,
    asset_value: 2_650_000,
    has_conflict: true,
    conflict_sub_category: "kedai_kopi",
    recommended: false,
    sandbox_email: "collab+kopirindu@sponsy.sandbox",
  },
  {
    id: "uuid-brand-6",
    brand_code: "BRD-006",
    name: "GlowNara Skincare",
    category: "Skincare",
    sub_category: "skincare_lokal",
    fit_score: 70.8,
    distance_km: 3.2,
    budget_min: 3_000_000,
    budget_max: 6_000_000,
    matched_tier: "Activation Partner",
    base_deal: 4_800_000,
    awareness_value: 1_000_000,
    conversion_value: 1_000_000,
    asset_value: 2_800_000,
    has_conflict: false,
    conflict_sub_category: null,
    recommended: true,
    sandbox_email: "brand+glownara@sponsy.sandbox",
  },
  {
    id: "uuid-brand-4",
    brand_code: "BRD-004",
    name: "Surya Denim Lokal",
    category: "Fesyen",
    sub_category: "streetwear_lokal",
    fit_score: 68.6,
    distance_km: 5.7,
    budget_min: 2_000_000,
    budget_max: 4_000_000,
    matched_tier: "Community Supporter",
    base_deal: 2_700_000,
    awareness_value: 600_000,
    conversion_value: 600_000,
    asset_value: 1_500_000,
    has_conflict: false,
    conflict_sub_category: null,
    recommended: true,
    sandbox_email: "promo+suryadenim@sponsy.sandbox",
  },
  {
    id: "uuid-brand-5",
    brand_code: "BRD-005",
    name: "KilasPay Dompet Digital",
    category: "Fintech",
    sub_category: "dompet_digital",
    fit_score: 65.4,
    distance_km: 4.1,
    budget_min: 2_000_000,
    budget_max: 4_500_000,
    matched_tier: "Community Supporter",
    base_deal: 2_700_000,
    awareness_value: 600_000,
    conversion_value: 600_000,
    asset_value: 1_500_000,
    has_conflict: false,
    conflict_sub_category: null,
    recommended: true,
    sandbox_email: "marketing+kilaspay@sponsy.sandbox",
  },
];

const INITIAL_DEMO_NODES: AgentPipelineNode[] = [
  {
    id: "node-1",
    code: "01",
    title: "Ingest & Valuasi",
    subtitle: "1.500 profil anonim · CPM/CPA",
    durationLabel: "0,4 dtk",
    status: "done",
  },
  {
    id: "node-2",
    code: "02",
    title: "Matching Merek",
    subtitle: "Radius awal 5 km · bobot 30/20/20/15/15",
    durationLabel: "1,1 dtk",
    status: "done",
  },
  {
    id: "node-3",
    code: "03",
    title: "Self-Correction",
    subtitle: "Replan 1x: 5 km → 10 km",
    durationLabel: "0,9 dtk",
    status: "replan",
  },
  {
    id: "node-4",
    code: "04",
    title: "Cek Eksklusivitas",
    subtitle: "1 bentrok sub-kategori kedai_kopi",
    durationLabel: "0,3 dtk",
    status: "done",
  },
  {
    id: "node-5",
    code: "05",
    title: "Draft Proposal",
    subtitle: "Pitch personal · siap kupon CPA",
    durationLabel: "1,6 dtk",
    status: "done",
  },
  {
    id: "node-6",
    code: "06",
    title: "HITL Gate",
    subtitle: "Menunggu keputusan panitia",
    durationLabel: "Tertahan",
    status: "waiting_hitl",
  },
];

const INITIAL_DEMO_TRACE: AgentTraceEntry[] = [
  {
    id: "tr-1",
    nodeCode: "01",
    timestamp: "22:14:02",
    level: "info",
    title: "Dataset audiens terverifikasi anonim",
    detail:
      "1.500 baris dibaca tanpa PII/gender. Dominan usia 21–25 thn (55%), minat musik_indie (88,7%) & kopi (61,9%).",
  },
  {
    id: "tr-2",
    nodeCode: "02",
    timestamp: "22:14:03",
    level: "info",
    title: "Pencarian tahap 1 pada radius 5 km",
    detail:
      "Ditemukan 5 kandidat di sekitar Kawasan Simpang Lima Semarang; slot Community Supporter belum punya buffer pilihan.",
  },
  {
    id: "tr-3",
    nodeCode: "03",
    timestamp: "22:14:04",
    level: "warn",
    title: "Self-Correction aktif (replan_count = 1)",
    detail:
      "Agen memperluas radius otomatis dari 5 km ke 10 km → menambah Surya Denim Lokal (5,7 km, Fit 68,6) sebagai opsi aman.",
  },
  {
    id: "tr-4",
    nodeCode: "04",
    timestamp: "22:14:05",
    level: "warn",
    title: "Konflik eksklusivitas terdeteksi",
    detail:
      "BRD-001 (Kopi Senja Nusantara) dan BRD-002 (Kopi Rindu Kala) sama-sama di sub_category 'kedai_kopi'. Eskalasi ke HITL Gate.",
  },
  {
    id: "tr-5",
    nodeCode: "05",
    timestamp: "22:14:06",
    level: "success",
    title: "Template outreach personal siap",
    detail:
      "6 draft pitch sandbox berhasil disusun dengan opsi kode aktivasi (include_coupon) & proteksi eksklusivitas 1.25x.",
  },
  {
    id: "tr-6",
    nodeCode: "06",
    timestamp: "22:14:07",
    level: "gate",
    title: "Eksekusi ditahan di HITL Gate",
    detail:
      "Pengiriman proposal dikunci sampai panitia memilih pemenang bentrok kedai_kopi dan menekan tombol persetujuan.",
  },
];

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatScore(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}

function formatSubCategory(raw: string): string {
  return raw
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getConflictGroupKey(candidate: HitlCandidate): string {
  return (
    candidate.conflict_sub_category ||
    candidate.sub_category ||
    "kompetitor"
  )
    .trim()
    .toLowerCase();
}

function buildConflictGroups(candidates: HitlCandidate[]): ConflictGroupView[] {
  const grouped = new Map<string, HitlCandidate[]>();
  for (const candidate of candidates) {
    if (!candidate.has_conflict) continue;
    const key = getConflictGroupKey(candidate);
    const existing = grouped.get(key) ?? [];
    existing.push(candidate);
    grouped.set(key, existing);
  }

  const groups: ConflictGroupView[] = [];
  for (const [subCategory, items] of grouped.entries()) {
    if (items.length <= 1) continue;
    const sorted = [...items].sort((a, b) => b.fit_score - a.fit_score);
    const recommended =
      sorted.find((item) => item.recommended) ?? sorted[0] ?? null;
    groups.push({
      subCategory,
      candidates: sorted,
      recommendedId: recommended?.id ?? null,
    });
  }
  return groups;
}

function getNodeIcon(code: string, status: AgentNodeStatus) {
  if (code === "01") return Database;
  if (code === "02") return Compass;
  if (code === "03") return RefreshCw;
  if (code === "04") return AlertTriangle;
  if (code === "05") return FileText;
  return status === "approved" ? ShieldCheck : ShieldAlert;
}

function getNodeStyles(status: AgentNodeStatus): {
  card: string;
  badge: string;
  badgeText: string;
  dot: string;
} {
  if (status === "approved") {
    return {
      card: "border-[#C3F55B]/70 bg-[#C3F55B]/[0.08] shadow-[0_0_24px_-12px_rgba(195,245,91,0.75)]",
      badge: "bg-[#C3F55B] text-[#090A0F]",
      badgeText: "Disetujui",
      dot: "bg-[#C3F55B]",
    };
  }
  if (status === "waiting_hitl") {
    return {
      card: "border-[#FBBF24]/70 bg-[#FBBF24]/[0.07] shadow-[0_0_24px_-12px_rgba(251,191,36,0.65)]",
      badge: "bg-[#FBBF24]/20 text-[#FBBF24] ring-1 ring-[#FBBF24]/45",
      badgeText: "Menunggu HITL",
      dot: "bg-[#FBBF24] animate-pulse",
    };
  }
  if (status === "replan") {
    return {
      card: "border-[#FBBF24]/45 bg-[#14151E]",
      badge: "bg-[#FBBF24]/15 text-[#FBBF24] ring-1 ring-[#FBBF24]/35",
      badgeText: "Replan",
      dot: "bg-[#FBBF24]",
    };
  }
  if (status === "running") {
    return {
      card: "border-[#3B82F6] bg-[#2563EB]/15 shadow-[0_0_22px_-10px_rgba(59,130,246,0.85)]",
      badge: "bg-[#2563EB] text-white",
      badgeText: "Berjalan",
      dot: "bg-[#60A5FA] animate-ping",
    };
  }
  if (status === "rejected") {
    return {
      card: "border-[#FB7185]/60 bg-[#FB7185]/[0.08]",
      badge: "bg-[#FB7185]/20 text-[#FDA4AF] ring-1 ring-[#FB7185]/40",
      badgeText: "Direvisi",
      dot: "bg-[#FB7185]",
    };
  }
  if (status === "done") {
    return {
      card: "border-[#272D40] bg-[#101218]",
      badge: "bg-[#C3F55B]/15 text-[#C3F55B] ring-1 ring-[#C3F55B]/30",
      badgeText: "Selesai",
      dot: "bg-[#C3F55B]",
    };
  }
  return {
    card: "border-[#1E2230] bg-[#0B0D13]",
    badge: "bg-[#1E2230] text-[#94A3B8]",
    badgeText: "Siaga",
    dot: "bg-[#475569]",
  };
}

function getTraceLevelBadge(level: AgentTraceEntry["level"]): string {
  if (level === "success") {
    return "bg-[#C3F55B]/15 text-[#C3F55B] ring-1 ring-[#C3F55B]/30";
  }
  if (level === "warn") {
    return "bg-[#FBBF24]/15 text-[#FBBF24] ring-1 ring-[#FBBF24]/35";
  }
  if (level === "gate") {
    return "bg-[#FB7185]/15 text-[#FDA4AF] ring-1 ring-[#FB7185]/35";
  }
  return "bg-[#2563EB]/15 text-[#93C5FD] ring-1 ring-[#3B82F6]/30";
}

function getDealForCandidate(
  candidate: HitlCandidate,
  includeCoupon: boolean,
  includeExclusivity: boolean,
  exclMult = 1.25,
): number {
  const hasBreakdown =
    candidate.awareness_value !== undefined &&
    candidate.asset_value !== undefined &&
    candidate.conversion_value !== undefined;

  const baseSum = hasBreakdown
    ? (candidate.awareness_value ?? 0) +
      (candidate.asset_value ?? 0) +
      (includeCoupon ? (candidate.conversion_value ?? 0) : 0)
    : candidate.base_deal;

  return includeExclusivity ? Math.round(baseSum * exclMult) : baseSum;
}

function mapLivePhaseToNodeCode(log: LiveAgentLog): string {
  const phase = (log.phase || "").toUpperCase();
  const tool = log.tool_name || "";
  if (phase === "REPLAN") return "03";
  if (phase === "HUMAN_GATE" || phase === "DISPATCH" || phase === "DONE") {
    return "06";
  }
  if (tool === "query_audience_db" || tool === "calculate_sponsorship_tiers") {
    return "01";
  }
  if (tool === "search_brand_directory") return "02";
  if (
    tool === "generate_activation_bundle" ||
    tool === "compile_proposal_and_mou"
  ) {
    return "05";
  }
  return "01";
}

function mapLiveResponseToGateState(data: LiveAgentRunResponse): {
  nodes: AgentPipelineNode[];
  trace: AgentTraceEntry[];
  candidates: HitlCandidate[];
  meta: LiveRunMeta;
  runStatus: string;
} {
  const run = data.run || {};
  const replanCount = run.replan_count ?? 0;
  const finalRadiusMeters = run.search_radius_meters ?? 5000;
  const radiusKm = Math.round((finalRadiusMeters / 1000) * 10) / 10;
  const attendees = run.audience_summary?.total_attendees ?? 0;
  const conflictGroups = run.conflict_groups ?? [];
  const rawBundles = data.bundles ?? [];
  const exclMult =
    run.valuation_result?.applied_pricing?.exclusivity_multiplier ?? 1.25;
  const avgCpa = run.valuation_result?.applied_pricing?.avg_cpa ?? null;

  const searchLogs = (data.logs ?? []).filter(
    (log) =>
      log.tool_name === "search_brand_directory" &&
      typeof log.metadata_json?.radius_meters === "number",
  );
  const firstRadiusMeters =
    (searchLogs[0]?.metadata_json?.radius_meters as number | undefined) ??
    (replanCount === 0 ? finalRadiusMeters : 5000);
  const initialRadiusKm = Math.round((firstRadiusMeters / 1000) * 10) / 10;

  const tierMap = new Map(
    (run.valuation_result?.tiers ?? []).map((t) => [t.tier_name, t]),
  );
  const recommendedIds = new Set(
    conflictGroups
      .map((g) => g.recommended_brand_id)
      .filter(Boolean) as string[],
  );
  const candidateMap = new Map(
    (run.candidate_brands ?? []).map((c) => [c.id, c]),
  );

  const candidates: HitlCandidate[] = rawBundles.map((b) => {
    const c = candidateMap.get(b.brand_id);
    const hasConflict = Boolean(c?.has_conflict ?? b.has_conflict);
    const matchedTier = tierMap.get(b.tier_name);
    const breakdownSum =
      (matchedTier?.awareness_value ?? 0) +
      (matchedTier?.asset_value ?? 0) +
      (matchedTier?.conversion_value ?? 0);
    const baseDeal =
      breakdownSum > 0
        ? breakdownSum
        : b.is_exclusive
          ? Math.round(b.package_price / exclMult)
          : b.package_price;

    return {
      id: b.brand_id,
      brand_code: c?.brand_code || b.brand_code || "BRD",
      name: c?.name || b.brand_name || b.brand_id,
      category: c?.category || "-",
      sub_category: c?.sub_category || "-",
      fit_score: c?.fit_score ?? b.fit_score ?? 0,
      distance_km: c?.distance_km ?? null,
      budget_min: c?.budget_min ?? 0,
      budget_max: c?.budget_max ?? 0,
      matched_tier: (b.tier_name ||
        "Community Supporter") as HitlCandidate["matched_tier"],
      base_deal: baseDeal,
      awareness_value: matchedTier?.awareness_value,
      conversion_value: matchedTier?.conversion_value,
      asset_value: matchedTier?.asset_value,
      has_conflict: hasConflict,
      conflict_sub_category:
        c?.conflict_sub_category ??
        (hasConflict ? c?.sub_category ?? null : null),
      recommended: hasConflict ? recommendedIds.has(b.brand_id) : true,
      sandbox_email: c?.sandbox_email || "sponsor@example.invalid",
      is_previous_sponsor: Boolean(
        c?.is_previous_sponsor ?? b.is_previous_sponsor,
      ),
      has_location:
        typeof c?.has_location === "boolean"
          ? c.has_location
          : typeof b.has_location === "boolean"
            ? b.has_location
            : c?.distance_km !== null && c?.distance_km !== undefined,
      historical_tier: c?.historical_tier ?? null,
      historical_amount: c?.historical_amount ?? null,
    };
  });

  const trace: AgentTraceEntry[] = (data.logs ?? []).map((log, idx) => {
    const phase = (log.phase || "INFO").toUpperCase();
    const st = (log.status || "INFO").toUpperCase();
    let level: AgentTraceEntry["level"] = "info";
    if (phase === "HUMAN_GATE") level = "gate";
    else if (st === "SUCCESS") level = "success";
    else if (st === "WARNING" || st === "ERROR" || phase === "REPLAN") {
      level = "warn";
    }

    const ts = log.created_at
      ? new Date(log.created_at).toLocaleTimeString("id-ID", { hour12: false })
      : new Date().toLocaleTimeString("id-ID", { hour12: false });

    return {
      id: log.id || `live-tr-${idx + 1}`,
      nodeCode: mapLivePhaseToNodeCode(log),
      timestamp: ts,
      level,
      title: log.tool_name ? `${phase} · ${log.tool_name}` : phase,
      detail: log.message || "",
    };
  });

  const runStatus = (run.status || data.status || "").toUpperCase();
  const isApprovedStatus =
    runStatus === "COMPLETED" || runStatus === "APPROVED_DISPATCHING";
  const isRunningStatus =
    runStatus === "RUNNING" || runStatus === "REPLANNING";
  const nodes: AgentPipelineNode[] = [
    {
      id: "node-1",
      code: "01",
      title: "Ingest & Valuasi",
      subtitle: `${attendees} profil audiens · CPM/CPA`,
      durationLabel: "Selesai",
      status: "done",
    },
    {
      id: "node-2",
      code: "02",
      title: "Matching Merek",
      subtitle: `Radius akhir ${radiusKm} km · ${run.candidate_brands?.length ?? 0} kandidat`,
      durationLabel: "Selesai",
      status: "done",
    },
    {
      id: "node-3",
      code: "03",
      title: "Self-Correction",
      subtitle:
        replanCount > 0 ? `Replan ${replanCount}x` : "Tidak perlu replan",
      durationLabel: `${replanCount}x`,
      status: replanCount > 0 ? "replan" : "done",
    },
    {
      id: "node-4",
      code: "04",
      title: "Cek Eksklusivitas",
      subtitle: `${conflictGroups.length} grup konflik sub-kategori`,
      durationLabel: "Selesai",
      status: "done",
    },
    {
      id: "node-5",
      code: "05",
      title: "Draft Paket & ROI",
      subtitle: `${rawBundles.length} bundle tersimpan`,
      durationLabel: "Selesai",
      status: "done",
    },
    {
      id: "node-6",
      code: "06",
      title: "HITL Gate",
      subtitle: isApprovedStatus
        ? "Disetujui panitia"
        : runStatus === "FAILED"
          ? "Gagal"
          : isRunningStatus
            ? "Sedang berjalan..."
            : "Menunggu keputusan panitia",
      durationLabel: isApprovedStatus
        ? "Selesai"
        : isRunningStatus
          ? "Aktif"
          : "Tertahan",
      status: isApprovedStatus
        ? "approved"
        : runStatus === "FAILED"
          ? "rejected"
          : isRunningStatus
            ? "running"
            : "waiting_hitl",
    },
  ];

  const meta: LiveRunMeta = {
    replanCount,
    initialRadiusKm,
    finalRadiusKm: radiusKm,
    totalCandidates: run.candidate_brands?.length ?? rawBundles.length,
    avgCpa,
    exclMult,
  };

  return { nodes, trace, candidates, meta, runStatus };
}

function resolveCouponFlag(data: LiveAgentRunResponse): boolean {
  if (typeof data.run?.include_coupon === "boolean") {
    return data.run.include_coupon;
  }
  if (typeof data.run?.include_coupon_default === "boolean") {
    return data.run.include_coupon_default;
  }
  const bundleFlag = data.bundles?.find(
    (b) => typeof b.include_coupon === "boolean",
  )?.include_coupon;
  return typeof bundleFlag === "boolean" ? bundleFlag : true;
}

export function resolveExclusivityFlag(data: LiveAgentRunResponse): boolean {
  if (typeof data.run?.is_exclusive === "boolean") {
    return data.run.is_exclusive;
  }
  return Boolean(data.bundles?.some((b) => b.is_exclusive === true));
}

function resolveApprovedWinners(
  data: LiveAgentRunResponse,
  candidates: HitlCandidate[],
): Record<string, string> {
  const groups = buildConflictGroups(candidates);
  const winners: Record<string, string> = {};

  const backendMap = data.run?.resolved_conflict_winners;
  if (backendMap && typeof backendMap === "object") {
    for (const g of groups) {
      const picked = backendMap[g.subCategory];
      if (picked && g.candidates.some((c) => c.id === picked)) {
        winners[g.subCategory] = picked;
      }
    }
  }

  const approvedSet = new Set(data.run?.approved_brand_ids ?? []);
  if (approvedSet.size > 0) {
    for (const g of groups) {
      if (winners[g.subCategory]) continue;
      const matched = g.candidates.find((c) => approvedSet.has(c.id));
      if (matched) {
        winners[g.subCategory] = matched.id;
      }
    }
  }

  const singleWinnerId = data.run?.resolved_conflict_winner_id;
  if (singleWinnerId) {
    for (const g of groups) {
      if (winners[g.subCategory]) continue;
      if (g.candidates.some((c) => c.id === singleWinnerId)) {
        winners[g.subCategory] = singleWinnerId;
      }
    }
  }

  return winners;
}

export function buildApprovedPayloadFromAgentRun(
  data: LiveAgentRunResponse,
): ApprovedShortlistPayload | null {
  const mapped = mapLiveResponseToGateState(data);
  if (
    mapped.runStatus !== "APPROVED_DISPATCHING" &&
    mapped.runStatus !== "COMPLETED"
  ) {
    return null;
  }

  const resolvedRunId = data.run_id ?? data.run?.id;
  if (!resolvedRunId) return null;

  const approvedIds = new Set(data.run?.approved_brand_ids ?? []);
  const winners = resolveApprovedWinners(data, mapped.candidates);
  const winnerId =
    data.run?.resolved_conflict_winner_id ??
    Object.values(winners)[0] ??
    null;

  let approvedCandidates: HitlCandidate[];
  if (approvedIds.size > 0) {
    approvedCandidates = mapped.candidates
      .filter((c) => approvedIds.has(c.id))
      .sort((a, b) => b.fit_score - a.fit_score);
  } else {
    const groups = buildConflictGroups(mapped.candidates);
    const conflictMemberIds = new Set(
      groups.flatMap((g) => g.candidates.map((c) => c.id)),
    );
    const base = mapped.candidates.filter((c) => !conflictMemberIds.has(c.id));
    for (const g of groups) {
      const pickedId = winners[g.subCategory] ?? g.recommendedId;
      const picked = g.candidates.find((c) => c.id === pickedId);
      if (picked) base.push(picked);
    }
    approvedCandidates = base.sort((a, b) => b.fit_score - a.fit_score);
  }

  const rawTs = data.run?.approved_at ?? data.run?.updated_at;
  const approvedAt = rawTs
    ? new Date(rawTs).toLocaleTimeString("id-ID", { hour12: false })
    : resolvedRunId;

  return {
    runId: resolvedRunId,
    includeCoupon: resolveCouponFlag(data),
    includeExclusivity: resolveExclusivityFlag(data),
    resolvedConflictWinnerId: winnerId,
    resolvedConflictWinners: winners,
    approvedCandidates,
    approvedAt,
  };
}

async function readApiErrorDetail(
  res: Response,
  fallbackMessage: string,
): Promise<string> {
  const errBody = await res.json().catch(() => null);
  if (errBody && typeof errBody.detail === "string") {
    return errBody.detail;
  }
  if (errBody?.detail) {
    return JSON.stringify(errBody.detail);
  }
  return fallbackMessage;
}

function formatRevisionSummary(
  applied?: LiveAgentRunResponse["applied_revision"],
): string {
  if (!applied) return "Parameter revisi diterapkan";
  const parts: string[] = [];
  if (applied.preferred_categories?.length) {
    parts.push(
      `${applied.only_preferred_categories ? "fokus" : "prioritas"} ${applied.preferred_categories.join(", ")}`,
    );
  }
  if (applied.min_budget_max) {
    parts.push(`budget >= ${formatRupiah(applied.min_budget_max)}`);
  }
  if (applied.max_budget_max) {
    parts.push(`budget <= ${formatRupiah(applied.max_budget_max)}`);
  }
  if (applied.excluded_brands?.length) {
    parts.push(`kecuali ${applied.excluded_brands.join(", ")}`);
  }
  if (applied.excluded_categories?.length) {
    parts.push(`tanpa kategori ${applied.excluded_categories.join(", ")}`);
  }
  if (
    typeof applied.previous_sponsors_count === "number" &&
    applied.previous_sponsors_count > 0
  ) {
    parts.push(`${applied.previous_sponsors_count} sponsor lama`);
  }
  if (applied.initial_radius_meters) {
    parts.push(
      `radius ${Math.round((applied.initial_radius_meters / 1000) * 10) / 10} km`,
    );
  }
  if (typeof applied.include_coupon_default === "boolean") {
    parts.push(`kupon ${applied.include_coupon_default ? "AKTIF" : "NONAKTIF"}`);
  }
  if (typeof applied.is_exclusive === "boolean") {
    parts.push(`eksklusif ${applied.is_exclusive ? "AKTIF" : "NONAKTIF"}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "Agen dijalankan ulang";
}

function applyDemoRevision(
  note: string,
  currentCoupon: boolean,
  currentExclusive: boolean,
  currentMeta: LiveRunMeta,
): {
  nextCandidates: HitlCandidate[];
  nextCoupon: boolean;
  nextExclusive: boolean;
  nextMeta: LiveRunMeta;
  summary: string;
} {
  const lower = note.toLowerCase();
  let working = [...DEMO_CANDIDATES];
  let nextCoupon = currentCoupon;
  let nextExclusive = currentExclusive;
  let nextRadius = currentMeta.finalRadiusKm;
  const changes: string[] = [];

  if (
    /\b(tanpa|matikan|hapus|non[- ]?aktif)\s+(?:kode\s+)?(kupon|voucher|diskon)\b/.test(
      lower,
    )
  ) {
    nextCoupon = false;
    changes.push("kupon NONAKTIF");
  } else if (
    /\b(pakai|sertakan|aktif(?:kan)?|dengan)\s+(?:kode\s+)?(kupon|voucher)\b/.test(
      lower,
    )
  ) {
    nextCoupon = true;
    changes.push("kupon AKTIF");
  }

  if (/\b(tanpa|non[- ]?|matikan|hapus)\s*eksklusif\b/.test(lower)) {
    nextExclusive = false;
    changes.push("eksklusif NONAKTIF");
  } else if (/\b(eksklusif|1[.,]25x)\b/.test(lower)) {
    nextExclusive = true;
    changes.push("eksklusif AKTIF");
  }

  const budgetMatch = lower.match(
    /(?:>=|>|di\s*atas|minimal|min\.?)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(jt|juta|rb|ribu)?\b/,
  );
  if (budgetMatch) {
    const num = Number(budgetMatch[1].replace(",", "."));
    const mult =
      budgetMatch[2]?.startsWith("jt") || budgetMatch[2]?.startsWith("juta")
        ? 1_000_000
        : budgetMatch[2]?.startsWith("rb") || budgetMatch[2]?.startsWith("ribu")
          ? 1_000
          : 1;
    const minVal = Math.round(num * mult);
    const filtered = working.filter((c) => c.budget_max >= minVal);
    if (filtered.length > 0) {
      working = filtered;
      changes.push(`budget >= ${formatRupiah(minVal)}`);
    }
  }

  const radMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*km\b/);
  if (radMatch) {
    nextRadius = Math.max(
      1,
      Math.min(50, Number(radMatch[1].replace(",", "."))),
    );
    changes.push(`radius ${nextRadius} km`);
  }

  const excluded = working.filter((c) =>
    new RegExp(
      `(jangan|hapus|buang|kecuali)\\s+${c.name.split(" ")[0].toLowerCase()}`,
    ).test(lower),
  );
  if (excluded.length > 0 && excluded.length < working.length) {
    const exclIds = new Set(excluded.map((e) => e.id));
    working = working.filter((c) => !exclIds.has(c.id));
    changes.push(`kecuali ${excluded.map((e) => e.name).join(", ")}`);
  }

  const nextMeta: LiveRunMeta = {
    ...currentMeta,
    replanCount: currentMeta.replanCount + 1,
    finalRadiusKm: nextRadius,
    totalCandidates: working.length,
  };

  return {
    nextCandidates: working,
    nextCoupon,
    nextExclusive,
    nextMeta,
    summary:
      changes.length > 0 ? changes.join(" · ") : "simulasi dijalankan ulang",
  };
}

export default function AgentTraceGate({
  apiBaseUrl = DEFAULT_API_BASE,
  eventId = null,
  runId = null,
  eventName = null,
  eventCity = null,
  targetFund = null,
  initialRunData = null,
  onRunCreated,
  onApproved,
  onNextStep,
  onPreviewChange,
}: AgentTraceGateProps) {
  const baseUrl = apiBaseUrl.replace(/\/$/, "");
  const replayTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const initialHydrated = useMemo(
    () => (initialRunData ? mapLiveResponseToGateState(initialRunData) : null),
    [initialRunData],
  );
  const initialApprovedIds = useMemo(
    () => new Set(initialRunData?.run?.approved_brand_ids ?? []),
    [initialRunData],
  );

  const [isLoaded, setIsLoaded] = useState(() => Boolean(initialHydrated));
  const [isPreview, setIsPreview] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(
    () => initialRunData?.run_id ?? initialRunData?.run?.id ?? runId,
  );
  const [hydratedRunStatus, setHydratedRunStatus] = useState<string | null>(
    () => (initialHydrated ? initialHydrated.runStatus || null : null),
  );
  const [gateStatus, setGateStatus] = useState<
    "idle" | "waiting_hitl" | "approved" | "rejected"
  >(() => {
    if (!initialHydrated) return "idle";
    if (
      initialHydrated.runStatus === "COMPLETED" ||
      initialHydrated.runStatus === "APPROVED_DISPATCHING"
    ) {
      return "approved";
    }
    if (initialHydrated.runStatus === "FAILED") return "rejected";
    return "waiting_hitl";
  });
  const [isReplaying, setIsReplaying] = useState(false);
  const [isCallingApi, setIsCallingApi] = useState(false);

  const [nodes, setNodes] = useState<AgentPipelineNode[]>(
    () => initialHydrated?.nodes ?? INITIAL_DEMO_NODES,
  );
  const [trace, setTrace] = useState<AgentTraceEntry[]>(
    () => initialHydrated?.trace ?? INITIAL_DEMO_TRACE,
  );
  const [candidates, setCandidates] = useState<HitlCandidate[]>(
    () => initialHydrated?.candidates ?? [],
  );
  const [liveMeta, setLiveMeta] = useState<LiveRunMeta>(
    () => initialHydrated?.meta ?? DEMO_META,
  );

  // Parameter HITL Gate — 1 pemenang per grup sub_category
  const [selectedConflictWinners, setSelectedConflictWinners] = useState<
    Record<string, string>
  >(() =>
    initialRunData && initialHydrated
      ? resolveApprovedWinners(initialRunData, initialHydrated.candidates)
      : {},
  );
  const [includeCoupon, setIncludeCoupon] = useState(() =>
    initialRunData ? resolveCouponFlag(initialRunData) : true,
  );
  const [includeExclusivity, setIncludeExclusivity] = useState(() =>
    initialRunData ? resolveExclusivityFlag(initialRunData) : false,
  );

  // State Command Bar & Import Excel Sponsor Tahun Lalu
  const [attachment, setAttachment] = useState<ParsedSponsorsAttachment | null>(
    null,
  );
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [isParsingFile, setIsParsingFile] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(() => {
    if (!initialRunData || !initialHydrated) return null;
    const rid =
      initialRunData.run_id ?? initialRunData.run?.id ?? runId ?? "-";
    const st = initialHydrated.runStatus || "UNKNOWN";
    if (st === "COMPLETED" || st === "APPROVED_DISPATCHING") {
      return `Riwayat run ${rid} dimuat (status: ${st} — tampilan read-only).`;
    }
    if (st === "AWAITING_HUMAN_AUTHORIZATION") {
      return `Riwayat run ${rid} dimuat — masih menunggu keputusan HITL Gate.`;
    }
    return `Riwayat run ${rid} dimuat (status: ${st}).`;
  });

  const isApprovedLocked = !isPreview && gateStatus === "approved";
  const isApproveBlockedByStatus =
    !isPreview &&
    hydratedRunStatus !== null &&
    hydratedRunStatus !== "AWAITING_HUMAN_AUTHORIZATION";

  useEffect(() => {
    return () => {
      if (replayTimerRef.current) {
        clearInterval(replayTimerRef.current);
      }
    };
  }, []);

  const stopReplayTimer = useCallback(() => {
    if (replayTimerRef.current) {
      clearInterval(replayTimerRef.current);
      replayTimerRef.current = null;
    }
    setIsReplaying(false);
  }, []);

  const startDemoReplay = useCallback(
    (finalGateStatus: "waiting_hitl" | "approved" = "waiting_hitl") => {
      stopReplayTimer();
      setIsReplaying(true);

      let currentStep = 0;
      setNodes(
        INITIAL_DEMO_NODES.map((n, idx) => ({
          ...n,
          status: idx === 0 ? "running" : "idle",
        })),
      );
      setTrace([]);

      replayTimerRef.current = setInterval(() => {
        currentStep += 1;
        setTrace(INITIAL_DEMO_TRACE.slice(0, currentStep));
        setNodes(
          INITIAL_DEMO_NODES.map((n, idx) => {
            if (idx < currentStep - 1) {
              return { ...n, status: idx === 2 ? "replan" : "done" };
            }
            if (idx === currentStep - 1) {
              if (currentStep === INITIAL_DEMO_NODES.length) {
                return { ...n, status: finalGateStatus };
              }
              return { ...n, status: "running" };
            }
            return { ...n, status: "idle" };
          }),
        );

        if (currentStep >= INITIAL_DEMO_NODES.length) {
          stopReplayTimer();
        }
      }, 480);
    },
    [stopReplayTimer],
  );

  const handleOpenPreview = useCallback(() => {
    stopReplayTimer();
    setErrorMsg(null);
    setStatusMsg(
      "Simulasi orkestrasi 6-node aktif — pilih pemenang konflik kedai_kopi di panel HITL Gate untuk membuka kunci pengiriman.",
    );
    setIsPreview(true);
    onPreviewChange?.(true);
    setIsLoaded(true);
    setActiveRunId("demo-run-001");
    setHydratedRunStatus(null);
    setGateStatus("waiting_hitl");
    setLiveMeta(DEMO_META);
    setCandidates(DEMO_CANDIDATES);
    setSelectedConflictWinners({});
    setIncludeCoupon(true);
    setIncludeExclusivity(false);
    startDemoReplay("waiting_hitl");
  }, [onPreviewChange, startDemoReplay, stopReplayTimer]);

  const handleSelectExcel = useCallback(
    async (file: File) => {
      setErrorMsg(null);
      setIsParsingFile(true);
      try {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch(`${baseUrl}${AGENT_API_PATHS.parseSponsors}`, {
          method: "POST",
          body: formData,
        });
        if (!res.ok) {
          const detail = await readApiErrorDetail(
            res,
            `Gagal membaca file Excel/CSV (status ${res.status}).`,
          );
          throw new Error(detail);
        }
        const parsed = (await res.json()) as ParsedSponsorsAttachment;
        setAttachment(parsed);
        setPreviewModalOpen(true);
        setStatusMsg(
          `File ${parsed.file_name} terbaca (${parsed.valid_count} sponsor valid). Periksa checklist di preview lalu tekan ↑ untuk menjalankan.`,
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Gagal memproses file Excel/CSV.",
        );
      } finally {
        setIsParsingFile(false);
      }
    },
    [baseUrl],
  );

  const handleDownloadTemplate = useCallback(async () => {
    setErrorMsg(null);
    try {
      const res = await fetch(`${baseUrl}${AGENT_API_PATHS.sponsorTemplate}`);
      if (!res.ok) {
        const detail = await readApiErrorDetail(
          res,
          `Gagal mengunduh template Excel (status ${res.status}).`,
        );
        throw new Error(detail);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "template_sponsor_lama_sponsy.xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengunduh template Excel.",
      );
    }
  }, [baseUrl]);

  const handleToggleSponsorRow = useCallback((index: number) => {
    setAttachment((prev) => {
      if (!prev) return prev;
      const sponsors = prev.sponsors.map((row, idx) =>
        idx === index ? { ...row, selected: !row.selected } : row,
      );
      return { ...prev, sponsors };
    });
  }, []);

  const handleToggleAllSponsors = useCallback((checked: boolean) => {
    setAttachment((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        sponsors: prev.sponsors.map((row) => ({ ...row, selected: checked })),
      };
    });
  }, []);

  async function handleRunLiveAgent(options?: {
    promptNote?: string;
    previousSponsors?: PreviousSponsorItem[];
  }) {
    if (!eventId) {
      setErrorMsg(
        "Belum ada event_id aktif dari Modul 01. Simpan acara di Tab 01 terlebih dahulu, atau klik Pratinjau Demo Agen.",
      );
      return;
    }

    const promptNote = options?.promptNote?.trim() || "";
    const previousSponsors = options?.previousSponsors ?? [];

    stopReplayTimer();
    setErrorMsg(null);
    setStatusMsg(null);
    setIsCallingApi(true);

    try {
      const res = await fetch(`${baseUrl}${AGENT_API_PATHS.run}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: eventId,
          include_coupon_default: includeCoupon,
          is_exclusive: includeExclusivity,
          background: false,
          ...(promptNote ? { prompt_note: promptNote } : {}),
          ...(previousSponsors.length > 0
            ? { previous_sponsors: previousSponsors }
            : {}),
        }),
      });
      if (!res.ok) {
        const detail = await readApiErrorDetail(
          res,
          `Backend mengembalikan status ${res.status} pada ${AGENT_API_PATHS.run}. Pastikan backend berjalan & path sesuai docs/contracts.md.`,
        );
        throw new Error(detail);
      }

      const data = (await res.json()) as LiveAgentRunResponse;
      const mapped = mapLiveResponseToGateState(data);
      const resolvedRunId = data.run_id ?? data.run?.id ?? runId ?? "live-run";

      setIsPreview(false);
      onPreviewChange?.(false);
      setIsLoaded(true);
      setActiveRunId(resolvedRunId);
      if (resolvedRunId !== "live-run") {
        onRunCreated?.(resolvedRunId);
      }
      setSelectedConflictWinners(
        mapped.runStatus === "COMPLETED" ||
          mapped.runStatus === "APPROVED_DISPATCHING"
          ? resolveApprovedWinners(data, mapped.candidates)
          : {},
      );
      setHydratedRunStatus(mapped.runStatus || null);
      setGateStatus(
        mapped.runStatus === "COMPLETED" ||
          mapped.runStatus === "APPROVED_DISPATCHING"
          ? "approved"
          : mapped.runStatus === "FAILED"
            ? "rejected"
            : "waiting_hitl",
      );
      setLiveMeta(mapped.meta);
      setCandidates(mapped.candidates);
      setNodes(mapped.nodes);
      setTrace(mapped.trace);
      if (previousSponsors.length > 0) {
        setAttachment(null);
        setPreviewModalOpen(false);
      }
      setStatusMsg(
        `Run live ${resolvedRunId} selesai di HITL Gate (${mapped.candidates.length} paket dari Supabase).`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memicu eksekusi agen live. Gunakan Pratinjau Demo untuk simulasi UI.",
      );
    } finally {
      setIsCallingApi(false);
    }
  }

  const conflictGroups = useMemo(
    () => buildConflictGroups(candidates),
    [candidates],
  );
  const conflictMemberIds = useMemo(
    () =>
      new Set(conflictGroups.flatMap((g) => g.candidates.map((c) => c.id))),
    [conflictGroups],
  );
  const autoIncludedCandidates = useMemo(
    () => candidates.filter((c) => !conflictMemberIds.has(c.id)),
    [candidates, conflictMemberIds],
  );

  const unresolvedConflictGroups = useMemo(
    () =>
      conflictGroups.filter((g) => {
        const picked = selectedConflictWinners[g.subCategory];
        return !picked || !g.candidates.some((c) => c.id === picked);
      }),
    [conflictGroups, selectedConflictWinners],
  );

  const resolvedConflictCount =
    conflictGroups.length - unresolvedConflictGroups.length;
  const hasConflictToResolve = conflictGroups.length > 0;
  const isConflictResolved = unresolvedConflictGroups.length === 0;

  const tentativeConflictIds = useMemo(() => {
    const ids = new Set<string>();
    for (const g of conflictGroups) {
      const picked = selectedConflictWinners[g.subCategory];
      const validPick = picked && g.candidates.some((c) => c.id === picked);
      if (!validPick) {
        const fallbackId = g.recommendedId ?? g.candidates[0]?.id;
        if (fallbackId) ids.add(fallbackId);
      }
    }
    return ids;
  }, [conflictGroups, selectedConflictWinners]);

  const approvedShortlist = useMemo(() => {
    if (
      isApprovedLocked &&
      initialApprovedIds.size > 0 &&
      activeRunId === (initialRunData?.run_id ?? initialRunData?.run?.id)
    ) {
      const exactApproved = candidates.filter((c) =>
        initialApprovedIds.has(c.id),
      );
      if (exactApproved.length > 0) {
        return exactApproved.sort((a, b) => b.fit_score - a.fit_score);
      }
    }

    const base = [...autoIncludedCandidates];
    for (const g of conflictGroups) {
      const pickedId = selectedConflictWinners[g.subCategory];
      const chosen =
        g.candidates.find((c) => c.id === pickedId) ??
        g.candidates.find((c) => c.id === g.recommendedId) ??
        g.candidates[0];
      if (chosen) base.push(chosen);
    }
    return base.sort((a, b) => b.fit_score - a.fit_score);
  }, [
    activeRunId,
    autoIncludedCandidates,
    candidates,
    conflictGroups,
    initialApprovedIds,
    initialRunData,
    isApprovedLocked,
    selectedConflictWinners,
  ]);

  const effectiveTargetFund = targetFund ?? 25_000_000;
  const projectedTotal = useMemo(
    () =>
      approvedShortlist.reduce(
        (sum, c) =>
          sum +
          getDealForCandidate(
            c,
            includeCoupon,
            includeExclusivity,
            liveMeta.exclMult,
          ),
        0,
      ),
    [approvedShortlist, includeCoupon, includeExclusivity, liveMeta.exclMult],
  );
  const projectedPct =
    effectiveTargetFund > 0
      ? Math.round((projectedTotal / effectiveTargetFund) * 1000) / 10
      : 0;

  function handleSelectAllRecommended() {
    if (isApprovedLocked) return;
    const next: Record<string, string> = {};
    for (const g of conflictGroups) {
      const recId = g.recommendedId ?? g.candidates[0]?.id;
      if (recId) next[g.subCategory] = recId;
    }
    setSelectedConflictWinners(next);
    setErrorMsg(null);
    if (gateStatus === "approved") {
      setGateStatus("waiting_hitl");
    }
  }

  async function handleApproveGate() {
    if (isApprovedLocked) return;

    if (!isConflictResolved) {
      const missingList = unresolvedConflictGroups
        .map((g) => g.subCategory)
        .join(", ");
      setErrorMsg(
        `Pilih 1 kandidat pemenang untuk setiap grup konflik (${missingList}) sebelum menyetujui shortlist.`,
      );
      return;
    }

    const resolvedWinners: Record<string, string> = {};
    for (const g of conflictGroups) {
      const pickedId = selectedConflictWinners[g.subCategory];
      if (pickedId && g.candidates.some((c) => c.id === pickedId)) {
        resolvedWinners[g.subCategory] = pickedId;
      }
    }
    const primaryWinnerId = Object.values(resolvedWinners)[0] ?? null;

    setErrorMsg(null);
    const nowTime = new Date().toLocaleTimeString("id-ID", {
      hour12: false,
    });

    if (!isPreview && activeRunId && !activeRunId.startsWith("demo-")) {
      setIsCallingApi(true);
      try {
        const res = await fetch(
          `${baseUrl}${AGENT_API_PATHS.approve(activeRunId)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              approved_brand_ids: approvedShortlist.map((c) => c.id),
              resolved_conflict_winner_id: primaryWinnerId,
              resolved_conflict_winners: resolvedWinners,
              include_coupon: includeCoupon,
              include_exclusivity: includeExclusivity,
            }),
          },
        );
        if (!res.ok) {
          const detail = await readApiErrorDetail(
            res,
            `Approval gagal (status ${res.status}) di ${AGENT_API_PATHS.approve(activeRunId)}.`,
          );
          throw new Error(detail);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Gagal mengirim keputusan approval ke backend.",
        );
        return;
      } finally {
        setIsCallingApi(false);
      }
    }

    const winnerSummary = conflictGroups
      .map((g) => {
        const picked = g.candidates.find(
          (c) => c.id === resolvedWinners[g.subCategory],
        );
        return picked ? `${g.subCategory}: ${picked.name}` : null;
      })
      .filter(Boolean)
      .join("; ");

    setGateStatus("approved");
    if (!isPreview) setHydratedRunStatus("APPROVED_DISPATCHING");
    setNodes((prev) =>
      prev.map((n) =>
        n.code === "06"
          ? {
              ...n,
              subtitle: `Disetujui panitia · ${approvedShortlist.length} merek final`,
              durationLabel: nowTime,
              status: "approved",
            }
          : n,
      ),
    );
    setTrace((prev) => [
      ...prev,
      {
        id: `tr-approve-${Date.now()}`,
        nodeCode: "06",
        timestamp: nowTime,
        level: "success",
        title: "HITL Gate disetujui panitia",
        detail: `${approvedShortlist.length} merek dikunci${
          winnerSummary ? ` (pemenang ${winnerSummary})` : ""
        }. Opsi include_coupon: ${
          includeCoupon ? "AKTIF" : "NONAKTIF"
        }, eksklusivitas ${liveMeta.exclMult}x: ${
          includeExclusivity ? "AKTIF" : "NONAKTIF"
        }.`,
      },
    ]);
    setStatusMsg(
      `Shortlist ${approvedShortlist.length} merek disetujui! Lanjutkan ke Tab 03/ Merek & Lokasi untuk meninjau rekomendasi & peta, lalu ke Tab 04/ Proposal & Inbox untuk mengirim pitch sandbox.`,
    );

    onApproved?.({
      runId: activeRunId ?? "demo-run-001",
      includeCoupon,
      includeExclusivity,
      resolvedConflictWinnerId: primaryWinnerId,
      resolvedConflictWinners: resolvedWinners,
      approvedCandidates: approvedShortlist,
      approvedAt: nowTime,
    });
  }

  async function handleRequestRevision(
    noteText: string,
    selectedSponsors: PreviousSponsorItem[] = [],
  ) {
    if (isApprovedLocked || isCallingApi) return;

    const trimmed = noteText.trim();
    if (trimmed.length < 3 && selectedSponsors.length === 0) {
      setErrorMsg(
        "Isi instruksi revisi minimal 3 karakter atau lampirkan minimal 1 sponsor dari Excel.",
      );
      return;
    }

    setErrorMsg(null);
    const nowTime = new Date().toLocaleTimeString("id-ID", { hour12: false });

    // MODE LIVE: jalankan ulang agen di backend & Supabase
    if (!isPreview && activeRunId && !activeRunId.startsWith("demo-")) {
      stopReplayTimer();
      setIsCallingApi(true);
      setStatusMsg(null);
      setNodes((prev) =>
        prev.map((n) =>
          n.code === "06"
            ? {
                ...n,
                subtitle: "Menjalankan ulang agen...",
                durationLabel: "Revisi",
                status: "running",
              }
            : n,
        ),
      );

      try {
        const res = await fetch(
          `${baseUrl}${AGENT_API_PATHS.revise(activeRunId)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              revision_note: trimmed,
              previous_sponsors: selectedSponsors,
              include_coupon_default: includeCoupon,
              is_exclusive: includeExclusivity,
              use_gemini: true,
              background: false,
            }),
          },
        );
        if (!res.ok) {
          const detail = await readApiErrorDetail(
            res,
            `Revisi gagal (status ${res.status}) di ${AGENT_API_PATHS.revise(activeRunId)}.`,
          );
          throw new Error(detail);
        }

        const data = (await res.json()) as LiveAgentRunResponse;
        const mapped = mapLiveResponseToGateState(data);
        const resolvedRunId = data.run_id ?? data.run?.id ?? activeRunId;

        setActiveRunId(resolvedRunId);
        onRunCreated?.(resolvedRunId);
        setSelectedConflictWinners(
          mapped.runStatus === "COMPLETED" ||
            mapped.runStatus === "APPROVED_DISPATCHING"
            ? resolveApprovedWinners(data, mapped.candidates)
            : {},
        );
        setLiveMeta(mapped.meta);
        setCandidates(mapped.candidates);
        setNodes(mapped.nodes);
        setTrace(mapped.trace);
        setHydratedRunStatus(mapped.runStatus || null);
        setGateStatus(
          mapped.runStatus === "COMPLETED" ||
            mapped.runStatus === "APPROVED_DISPATCHING"
            ? "approved"
            : mapped.runStatus === "FAILED"
              ? "rejected"
              : "waiting_hitl",
        );

        if (
          typeof data.applied_revision?.include_coupon_default === "boolean"
        ) {
          setIncludeCoupon(data.applied_revision.include_coupon_default);
        }
        if (typeof data.applied_revision?.is_exclusive === "boolean") {
          setIncludeExclusivity(data.applied_revision.is_exclusive);
        }

        if (selectedSponsors.length > 0) {
          setAttachment(null);
          setPreviewModalOpen(false);
        }
        setStatusMsg(
          `Revisi selesai dijalankan (run baru: ${resolvedRunId}) — ${formatRevisionSummary(data.applied_revision)}.`,
        );
      } catch (err) {
        setGateStatus("rejected");
        setNodes((prev) =>
          prev.map((n) =>
            n.code === "06"
              ? {
                  ...n,
                  subtitle: "Revisi gagal dikirim",
                  durationLabel: nowTime,
                  status: "rejected",
                }
              : n,
          ),
        );
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Gagal menjalankan ulang agen untuk revisi.",
        );
      } finally {
        setIsCallingApi(false);
      }
      return;
    }

    // MODE PRATINJAU (DEMO): perbarui shortlist demo secara lokal
    const demoNote =
      trimmed || `Tambah ${selectedSponsors.length} sponsor tahun sebelumnya`;
    const demoRev = applyDemoRevision(
      demoNote,
      includeCoupon,
      includeExclusivity,
      liveMeta,
    );
    const nextCandidates = [...demoRev.nextCandidates];
    const summaryParts = [demoRev.summary];

    if (selectedSponsors.length > 0) {
      for (const s of selectedSponsors) {
        const existingIdx = nextCandidates.findIndex(
          (c) => c.name.trim().toLowerCase() === s.name.trim().toLowerCase(),
        );
        if (existingIdx >= 0) {
          nextCandidates[existingIdx] = {
            ...nextCandidates[existingIdx],
            is_previous_sponsor: true,
            historical_tier:
              s.historical_tier ?? nextCandidates[existingIdx].historical_tier,
            historical_amount:
              s.historical_amount ??
              nextCandidates[existingIdx].historical_amount,
          };
        } else {
          const estDeal =
            s.historical_amount && s.historical_amount > 0
              ? s.historical_amount
              : 4_000_000;
          nextCandidates.unshift({
            id: `demo-prev-${s.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}-${nextCandidates.length}`,
            brand_code: `PREV-${nextCandidates.length + 1}`,
            name: s.name,
            category: s.category || "F&B",
            sub_category: "sponsor_lama",
            fit_score: 90.0,
            distance_km: s.address_hint ? 2.4 : null,
            budget_min: Math.round(estDeal * 0.8),
            budget_max: Math.round(estDeal * 1.25),
            matched_tier: "Activation Partner",
            base_deal: estDeal,
            has_conflict: false,
            conflict_sub_category: null,
            recommended: true,
            sandbox_email: s.email_pic || "prev@sponsy.sandbox",
            is_previous_sponsor: true,
            has_location: Boolean(s.address_hint),
            historical_tier: s.historical_tier,
            historical_amount: s.historical_amount,
          });
        }
      }
      summaryParts.push(`${selectedSponsors.length} sponsor tahun lalu`);
      setAttachment(null);
      setPreviewModalOpen(false);
    }

    const nextMeta: LiveRunMeta = {
      ...demoRev.nextMeta,
      totalCandidates: nextCandidates.length,
    };
    const nextGroups = buildConflictGroups(nextCandidates);
    const combinedSummary = summaryParts.join(" · ");

    setCandidates(nextCandidates);
    setIncludeCoupon(demoRev.nextCoupon);
    setIncludeExclusivity(demoRev.nextExclusive);
    setLiveMeta(nextMeta);
    setSelectedConflictWinners((prev) => {
      const next: Record<string, string> = {};
      for (const g of nextGroups) {
        const picked = prev[g.subCategory];
        if (picked && g.candidates.some((c) => c.id === picked)) {
          next[g.subCategory] = picked;
        }
      }
      return next;
    });
    setGateStatus("waiting_hitl");
    setNodes((prev) =>
      prev.map((n) => {
        if (n.code === "03") {
          return {
            ...n,
            subtitle: `Replan ${nextMeta.replanCount}x (revisi panitia)`,
            durationLabel: `${nextMeta.replanCount}x`,
            status: "replan",
          };
        }
        if (n.code === "06") {
          return {
            ...n,
            subtitle: "Revisi selesai · menunggu persetujuan",
            durationLabel: "Tertahan",
            status: "waiting_hitl",
          };
        }
        return n;
      }),
    );
    setTrace((prev) => [
      ...prev,
      {
        id: `tr-rev-${Date.now()}`,
        nodeCode: "03",
        timestamp: nowTime,
        level: "warn",
        title: "Simulasi revisi dijalankan ulang (Mode Pratinjau)",
        detail: `Catatan: "${demoNote}" → ${combinedSummary}.`,
      },
      {
        id: `tr-rev-gate-${Date.now() + 1}`,
        nodeCode: "06",
        timestamp: nowTime,
        level: "gate",
        title: "Kembali ke HITL Gate",
        detail: `${nextCandidates.length} kandidat tersisa setelah revisi. Silakan tinjau & setujui.`,
      },
    ]);
    setStatusMsg(
      `Simulasi revisi diterapkan (${combinedSummary}). Untuk eksekusi agen asli ke backend & Supabase, simpan acara di Tab 01/ lalu jalankan Live.`,
    );
  }

  function handleCommandSubmit(text: string) {
    const selectedSponsors = attachment
      ? attachment.sponsors.filter((s) => s.selected)
      : [];

    if (
      !isPreview &&
      (hydratedRunStatus === "RUNNING" || hydratedRunStatus === "REPLANNING")
    ) {
      setErrorMsg("Agen masih berjalan — tunggu sampai selesai di HITL Gate.");
      return;
    }

    // Belum ada run ATAU run sebelumnya sudah terkunci/disetujui -> buat run baru
    if (!isLoaded || !activeRunId || isApprovedLocked) {
      void handleRunLiveAgent({
        promptNote: text,
        previousSponsors: selectedSponsors,
      });
      return;
    }

    void handleRequestRevision(text, selectedSponsors);
  }

  const displayEventName = eventName ?? "Festival Musik Indie Semarang";
  const displayCity = eventCity ?? "Semarang";

  return (
    <section className="flex flex-col gap-4 pb-8">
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
              Status Pipeline Agen
            </span>
            <Bot className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-[28px]">
            {!isLoaded
              ? "Siaga"
              : gateStatus === "approved"
                ? "Disetujui"
                : gateStatus === "rejected"
                  ? "Perlu Revisi"
                  : isReplaying
                    ? "Berjalan..."
                    : "HITL Gate"}
          </p>
          <p className="mt-2 font-mono text-[11px] text-[#94A3B8]">
            {activeRunId ? `run_id: ${activeRunId}` : "Belum ada eksekusi aktif"}
          </p>
        </div>

        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">
              Self-Correction Loop
            </span>
            <RefreshCw
              className={`h-4 w-4 text-[#FBBF24] ${isReplaying ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums text-[#F8FAFC] sm:text-[34px]">
            {isLoaded ? `${liveMeta.replanCount}x` : "—"}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            {!isLoaded ? (
              "Otomatis jika kandidat < ambang"
            ) : liveMeta.replanCount > 0 ? (
              <>
                Perluasan otomatis{" "}
                <span className="font-mono text-[#FBBF24]">
                  {liveMeta.initialRadiusKm} km → {liveMeta.finalRadiusKm} km
                </span>
              </>
            ) : (
              <>
                Stabil pada radius{" "}
                <span className="font-mono text-[#C3F55B]">
                  {liveMeta.finalRadiusKm} km
                </span>
              </>
            )}
          </p>
        </div>

        <div className="sponsy-card-cobalt @container flex min-w-0 flex-col justify-between rounded-2xl p-4 @3xs:p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0 text-xs font-medium leading-snug text-[#CBD5E1]">
              Proyeksi Shortlist Final
            </span>
            {isLoaded && (
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#C3F55B] px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#090A0F] @3xs:px-2.5 @3xs:text-[11px]">
                {String(projectedPct).replace(".", ",")}% target
              </span>
            )}
          </div>
          <p className="mt-3 whitespace-nowrap text-[22px] font-bold leading-tight tracking-tight tabular-nums text-[#F8FAFC] @3xs:text-[26px] @xs:text-[30px]">
            {isLoaded ? formatRupiah(projectedTotal) : "—"}
          </p>
          <p className="mt-2 text-[11px] text-[#CBD5E1]">
            {isLoaded
              ? `${approvedShortlist.length} slot bebas bentrok · ${includeCoupon ? "kupon aktif" : "tanpa kupon"}`
              : "Menunggu konfirmasi shortlist"}
          </p>
        </div>

        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">
              Keputusan HITL Gate
            </span>
            {isLoaded && isConflictResolved ? (
              <ShieldCheck
                className="h-4 w-4 text-[#C3F55B]"
                aria-hidden="true"
              />
            ) : (
              <ShieldAlert
                className="h-4 w-4 text-[#FB7185]"
                aria-hidden="true"
              />
            )}
          </div>
          <p
            className={`mt-3 text-2xl font-bold tracking-tight sm:text-[28px] ${
              !isLoaded
                ? "text-[#F8FAFC]"
                : isConflictResolved
                  ? "text-[#C3F55B]"
                  : "text-[#FBBF24]"
            }`}
          >
            {!isLoaded
              ? "—"
              : gateStatus === "approved"
                ? "Terkunci"
                : isConflictResolved
                  ? "Siap Kunci"
                  : `${unresolvedConflictGroups.length} Konflik`}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            {!isLoaded
              ? "Resolusi bentrok sebelum kirim"
              : !hasConflictToResolve
                ? "Tidak ada konflik eksklusivitas"
                : isConflictResolved
                  ? `${conflictGroups.length} grup konflik sudah ditentukan`
                  : `${resolvedConflictCount}/${conflictGroups.length} grup dipilih (${unresolvedConflictGroups
                      .map((g) => g.subCategory)
                      .slice(0, 2)
                      .join(", ")}${unresolvedConflictGroups.length > 2 ? ", ..." : ""})`}
          </p>
        </div>
      </div>

      {/* Empty State */}
      {!isLoaded && (
        <div className="sponsy-card flex flex-col items-center justify-center rounded-2xl border-dashed border-[#272D40] px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2563EB]/15 text-[#60A5FA] ring-1 ring-[#3B82F6]/30">
            <Bot className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[#F8FAFC]">
            Orkestrasi 6-Node & Gerbang Approval Siap Dijalankan
          </h2>
          <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-[#94A3B8]">
            Klik <strong className="text-[#F8FAFC]">Pratinjau Demo Agen</strong>{" "}
            untuk melihat animasi trace 6 node,{" "}
            <span className="font-mono text-[#FBBF24]">
              self-correction loop 5 km → 10 km
            </span>
            , pengaturan{" "}
            <span className="font-mono text-[#C3F55B]">include_coupon</span>,
            dan simulasi{" "}
            <span className="font-mono text-[#FDA4AF]">HITL Gate</span> untuk{" "}
            {displayEventName} ({displayCity}).
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={handleOpenPreview}
              className="sponsy-glow-btn inline-flex items-center gap-1.5 rounded-full bg-[#C3F55B] px-5 py-2.5 text-xs font-bold text-[#090A0F] transition hover:bg-[#D4F982]"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Pratinjau Demo Agen</span>
              <ArrowUpRight className="h-4 w-4" strokeWidth={2.25} />
            </button>
            <button
              type="button"
              onClick={() => void handleRunLiveAgent()}
              disabled={isCallingApi}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#272D40] bg-[#151822] px-4 py-2.5 text-xs font-semibold text-[#E2E8F0] transition hover:border-[#475569] hover:bg-[#1E2230] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isCallingApi ? "animate-spin" : ""}`}
              />
              <span>Jalankan Live API</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {isLoaded && (
        <>
          {/* 02A — Diagram 6-Node + Self-Correction Loop */}
          <div className="sponsy-card @container rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <span className="font-mono text-xs font-bold text-[#3B82F6]">
                    02A
                  </span>
                  <span>Alur Orkestrasi 6-Node & HITL Gate</span>
                </h2>
                <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                  Agen berhenti otomatis di Node{" "}
                  <span className="font-mono text-[#FBBF24]">06</span> sampai
                  panitia menyetujui resolusi konflik dan opsi paket.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isPreview && (
                  <button
                    type="button"
                    onClick={() =>
                      startDemoReplay(
                        gateStatus === "approved" ? "approved" : "waiting_hitl",
                      )
                    }
                    disabled={isReplaying}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#272D40] bg-[#151822] px-3 py-1.5 text-[11px] font-medium text-[#CBD5E1] transition hover:border-[#3B82F6] hover:text-[#F8FAFC] disabled:opacity-50"
                  >
                    <RotateCcw
                      className={`h-3.5 w-3.5 ${isReplaying ? "animate-spin" : ""}`}
                    />
                    <span>Putar Ulang Trace</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleRunLiveAgent()}
                  disabled={isCallingApi}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#272D40] bg-[#151822] px-3 py-1.5 text-[11px] font-medium text-[#CBD5E1] transition hover:border-[#475569] hover:text-[#F8FAFC] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isCallingApi ? "animate-spin" : ""}`}
                  />
                  <span>Live</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 @4xl:gap-2.5">
              {nodes.map((node, index) => {
                const Icon = getNodeIcon(node.code, node.status);
                const styles = getNodeStyles(node.status);
                const isLast = index === nodes.length - 1;

                return (
                  <div
                    key={node.id}
                    className="relative flex min-w-0 items-stretch"
                  >
                    <div
                      className={`flex w-full min-w-0 flex-col justify-between rounded-xl border p-2.5 transition @4xl:p-3.5 ${styles.card}`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-1 @4xl:gap-2">
                          <span className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap font-mono text-[9px] font-bold text-[#94A3B8] @4xl:gap-1.5 @4xl:text-[10px]">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${styles.dot}`}
                            />
                            NODE {node.code}
                          </span>
                          <Icon
                            className={`h-3 w-3 shrink-0 @4xl:h-3.5 @4xl:w-3.5 ${
                              node.status === "waiting_hitl" ||
                              node.status === "replan"
                                ? "text-[#FBBF24]"
                                : node.status === "approved" ||
                                    node.status === "done"
                                  ? "text-[#C3F55B]"
                                  : node.status === "rejected"
                                    ? "text-[#FB7185]"
                                    : "text-[#60A5FA]"
                            }`}
                          />
                        </div>
                        <h3 className="mt-2 text-[11px] font-semibold leading-tight text-[#F8FAFC] @4xl:mt-2.5 @4xl:text-xs">
                          {node.title}
                        </h3>
                        <p className="mt-1 text-[9.5px] leading-snug text-[#94A3B8] @4xl:text-[10px] @4xl:leading-relaxed">
                          {node.subtitle}
                        </p>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 border-t border-[#1E2230]/80 pt-2 @4xl:mt-3 @4xl:gap-2">
                        <span
                          className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-[8.5px] font-bold @4xl:px-2 @4xl:text-[9px] ${styles.badge}`}
                        >
                          {styles.badgeText}
                        </span>
                        <span className="whitespace-nowrap font-mono text-[9px] tabular-nums text-[#64748B] @4xl:text-[10px]">
                          {node.durationLabel}
                        </span>
                      </div>
                    </div>

                    {!isLast && (
                      <ArrowRight
                        className="pointer-events-none absolute -right-2.5 top-1/2 z-10 hidden h-3 w-3 -translate-y-1/2 text-[#334155] lg:block @4xl:-right-3 @4xl:h-3.5 @4xl:w-3.5"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Self-Correction Loop Indicator Strip */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#FBBF24]/45 bg-[#FBBF24]/[0.05] px-3.5 py-2.5 text-[11px]">
              <div className="flex items-center gap-2 text-[#FDE68A]">
                <RefreshCw className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
                <span>
                  <strong className="font-semibold text-[#FBBF24]">
                    Self-Correction Loop (03 → 02):
                  </strong>{" "}
                  {isPreview ? (
                    <>
                      Radius awal <span className="font-mono">5 km</span>{" "}
                      menghasilkan 5 kandidat tanpa buffer — agen otomatis
                      memperluas pencarian ke{" "}
                      <span className="font-mono">10 km</span> dan menemukan{" "}
                      <strong className="text-[#F8FAFC]">
                        Surya Denim Lokal
                      </strong>{" "}
                      (5,7 km).
                    </>
                  ) : liveMeta.replanCount > 0 ? (
                    <>
                      Agen memperluas radius pencarian dari{" "}
                      <span className="font-mono">
                        {liveMeta.initialRadiusKm} km
                      </span>{" "}
                      ke{" "}
                      <span className="font-mono">
                        {liveMeta.finalRadiusKm} km
                      </span>{" "}
                      dan menemukan{" "}
                      <strong className="text-[#F8FAFC]">
                        {liveMeta.totalCandidates} kandidat
                      </strong>
                      .
                    </>
                  ) : (
                    <>
                      Kandidat pada radius awal{" "}
                      <span className="font-mono">
                        {liveMeta.finalRadiusKm} km
                      </span>{" "}
                      sudah mencukupi ({liveMeta.totalCandidates} kandidat)
                      tanpa perlu replan.
                    </>
                  )}
                </span>
              </div>
              <span className="rounded-full bg-[#FBBF24]/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#FBBF24]">
                replan_count: {liveMeta.replanCount} / max 2
              </span>
            </div>
          </div>

          {/* Bottom 2-Column Workspace: 02B Trace Log + 02C HITL Gate Controls */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* LEFT — 02B Jejak Eksekusi Agen */}
            <div className="sponsy-card flex flex-col gap-3 rounded-2xl p-4 sm:p-5 lg:col-span-5">
              <div className="flex items-center justify-between gap-2 border-b border-[#1E2230] pb-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <span className="font-mono text-xs font-bold text-[#3B82F6]">
                    02B
                  </span>
                  <span>Trace Eksekusi Agen</span>
                </h2>
                <span className="font-mono text-[11px] text-[#94A3B8]">
                  {trace.length} entri log
                </span>
              </div>

              <div className="flex max-h-[430px] flex-col gap-2.5 overflow-y-auto pr-1">
                {trace.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#94A3B8]">
                    Menjalankan simulasi langkah awal...
                  </p>
                ) : (
                  trace.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#1E2230] bg-[#0B0D13] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${getTraceLevelBadge(item.level)}`}
                        >
                          NODE {item.nodeCode}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums text-[#64748B]">
                          <Clock className="h-3 w-3" />
                          {item.timestamp}
                        </span>
                      </div>
                      <h3 className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                        {item.level === "success" && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#C3F55B]" />
                        )}
                        {item.level === "warn" && (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
                        )}
                        {item.level === "gate" && (
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#FB7185]" />
                        )}
                        <span>{item.title}</span>
                      </h3>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#94A3B8]">
                        {item.detail}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* RIGHT — 02C Panel Keputusan HITL Gate */}
            <div className="sponsy-card flex flex-col gap-4 rounded-2xl p-4 sm:p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2230] pb-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <span className="font-mono text-xs font-bold text-[#3B82F6]">
                    02C
                  </span>
                  <span>Keputusan HITL Gate & Opsi Paket</span>
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                    gateStatus === "approved"
                      ? "bg-[#C3F55B] text-[#090A0F]"
                      : "bg-[#FBBF24]/15 text-[#FBBF24] ring-1 ring-[#FBBF24]/40"
                  }`}
                >
                  {gateStatus === "approved"
                    ? "TERKUNCI & DISETUJUI"
                    : "MENUNGGU KEPUTUSAN"}
                </span>
              </div>

              {/* 1. Resolusi Konflik Eksklusivitas — dipisah per grup sub_category */}
              {hasConflictToResolve && (
                <div className="flex flex-col gap-3">
                  {conflictGroups.length > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FB7185]/30 bg-[#FB7185]/[0.05] px-3.5 py-2 text-[11px]">
                      <span className="font-medium text-[#FFE4E6]">
                        Ditemukan{" "}
                        <strong className="font-mono text-[#FDA4AF]">
                          {conflictGroups.length} grup bentrok
                        </strong>{" "}
                        — pilih 1 pemenang di masing-masing sub-kategori (
                        <span className="font-mono text-[#C3F55B]">
                          {resolvedConflictCount}/{conflictGroups.length}
                        </span>{" "}
                        selesai).
                      </span>
                      {!isApprovedLocked && !isConflictResolved && (
                        <button
                          type="button"
                          onClick={handleSelectAllRecommended}
                          className="rounded-full border border-[#C3F55B]/45 bg-[#C3F55B]/10 px-2.5 py-1 text-[10px] font-semibold text-[#C3F55B] transition hover:bg-[#C3F55B]/20"
                        >
                          Pilih Semua Rekomendasi
                        </button>
                      )}
                    </div>
                  )}

                  {conflictGroups.map((group, groupIdx) => {
                    const selectedId =
                      selectedConflictWinners[group.subCategory] ?? null;
                    const groupResolved =
                      selectedId !== null &&
                      group.candidates.some((c) => c.id === selectedId);

                    return (
                      <div
                        key={group.subCategory}
                        className={`rounded-xl border p-3.5 transition ${
                          groupResolved
                            ? "border-[#C3F55B]/40 bg-[#C3F55B]/[0.04]"
                            : "border-[#FB7185]/45 bg-[#FB7185]/[0.06]"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex items-start gap-2 text-xs text-[#FFE4E6]">
                            <AlertTriangle
                              className={`mt-0.5 h-4 w-4 shrink-0 ${
                                groupResolved
                                  ? "text-[#C3F55B]"
                                  : "text-[#FB7185]"
                              }`}
                            />
                            <div>
                              <p
                                className={`font-semibold ${
                                  groupResolved
                                    ? "text-[#E5FBB3]"
                                    : "text-[#FDA4AF]"
                                }`}
                              >
                                {conflictGroups.length > 1
                                  ? `Grup ${groupIdx + 1}/${conflictGroups.length} · `
                                  : ""}
                                Wajib Pilih 1 Pemenang — Sub-Kategori{" "}
                                <code className="rounded bg-[#FB7185]/15 px-1.5 py-0.5 font-mono text-[11px] text-[#FDA4AF]">
                                  {group.subCategory}
                                </code>
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#FECDD3]/90">
                                {group.candidates.length} merek saling bersaing.
                                Hanya satu merek pada sub-kategori ini yang
                                diteruskan ke Tab 04/ Proposal & Inbox.
                              </p>
                            </div>
                          </div>

                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              groupResolved
                                ? "bg-[#C3F55B]/20 text-[#C3F55B] ring-1 ring-[#C3F55B]/40"
                                : "bg-[#FB7185]/20 text-[#FDA4AF] ring-1 ring-[#FB7185]/40"
                            }`}
                          >
                            {groupResolved ? "Terpilih" : "Perlu Dipilih"}
                          </span>
                        </div>

                        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {group.candidates.map((brand) => {
                            const chosen = selectedId === brand.id;
                            const noLocation =
                              brand.distance_km === null ||
                              brand.has_location === false;
                            return (
                              <button
                                key={brand.id}
                                type="button"
                                disabled={isApprovedLocked}
                                onClick={() => {
                                  setSelectedConflictWinners((prev) => ({
                                    ...prev,
                                    [group.subCategory]: brand.id,
                                  }));
                                  setErrorMsg(null);
                                  if (gateStatus === "approved") {
                                    setGateStatus("waiting_hitl");
                                  }
                                }}
                                className={`flex flex-col items-start rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-75 ${
                                  chosen
                                    ? "border-[#C3F55B] bg-[#C3F55B]/[0.09] shadow-[0_0_20px_-12px_rgba(195,245,91,0.8)]"
                                    : "border-[#272D40] bg-[#0B0D13] hover:border-[#FB7185]/60"
                                }`}
                              >
                                <div className="flex w-full items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[#F8FAFC]">
                                    {brand.name}
                                  </span>
                                  <span
                                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                      chosen
                                        ? "border-[#C3F55B] bg-[#C3F55B] text-[#090A0F]"
                                        : "border-[#334155] text-transparent"
                                    }`}
                                  >
                                    <Check
                                      className="h-3 w-3"
                                      strokeWidth={3}
                                    />
                                  </span>
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px] text-[#94A3B8]">
                                  <span className="font-bold text-[#C3F55B]">
                                    Fit {formatScore(brand.fit_score)}
                                  </span>
                                  <span>·</span>
                                  <span>
                                    {formatRupiah(
                                      getDealForCandidate(
                                        brand,
                                        includeCoupon,
                                        includeExclusivity,
                                        liveMeta.exclMult,
                                      ),
                                    )}
                                  </span>
                                  {brand.recommended && (
                                    <span className="rounded bg-[#2563EB]/20 px-1.5 py-0.5 text-[9px] font-semibold text-[#93C5FD]">
                                      Rekomendasi
                                    </span>
                                  )}
                                  {brand.is_previous_sponsor && (
                                    <span className="inline-flex items-center gap-1 rounded bg-[#FBBF24]/20 px-1.5 py-0.5 text-[9px] font-semibold text-[#FDE68A]">
                                      <History className="h-2.5 w-2.5" />
                                      Sponsor Tahun Lalu
                                    </span>
                                  )}
                                  {noLocation && (
                                    <span className="inline-flex items-center gap-1 rounded bg-[#1E2230] px-1.5 py-0.5 text-[9px] text-[#94A3B8]">
                                      <MapPinOff className="h-2.5 w-2.5" />
                                      Tanpa pin peta
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 2. Toggles: include_coupon & eksklusivitas */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label
                  className={`flex items-start justify-between gap-3 rounded-xl border border-[#1E2230] bg-[#0B0D13] p-3.5 transition ${
                    isApprovedLocked
                      ? "cursor-not-allowed opacity-75"
                      : "cursor-pointer hover:border-[#3B82F6]/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                      <Tag className="h-3.5 w-3.5 text-[#C3F55B]" />
                      <span>Sertakan Kode Kupon</span>
                    </div>
                    <p className="mt-1 text-[10px] leading-relaxed text-[#94A3B8]">
                      Aktifkan{" "}
                      <code className="font-mono text-[#CBD5E1]">
                        include_coupon
                      </code>{" "}
                      untuk kode aktivasi & tracking konversi CPA
                      {liveMeta.avgCpa
                        ? ` (${formatRupiah(liveMeta.avgCpa)})`
                        : ""}
                      . Jika dimatikan, komponen konversi dinolkan (fokus ROI
                      eksposur).
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={isApprovedLocked}
                    checked={includeCoupon}
                    onChange={(e) => {
                      setIncludeCoupon(e.target.checked);
                      if (gateStatus === "approved") {
                        setGateStatus("waiting_hitl");
                      }
                    }}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#C3F55B] disabled:cursor-not-allowed"
                  />
                </label>

                <label
                  className={`flex items-start justify-between gap-3 rounded-xl border border-[#1E2230] bg-[#0B0D13] p-3.5 transition ${
                    isApprovedLocked
                      ? "cursor-not-allowed opacity-75"
                      : "cursor-pointer hover:border-[#3B82F6]/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#60A5FA]" />
                      <span>Eksklusif Kategori {liveMeta.exclMult}x</span>
                    </div>
                    <p className="mt-1 text-[10px] leading-relaxed text-[#94A3B8]">
                      Kalikan nilai semua paket terpilih dengan{" "}
                      <span className="font-mono text-[#C3F55B]">
                        {liveMeta.exclMult}x
                      </span>{" "}
                      untuk proteksi eksklusivitas sub-kategori.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={isApprovedLocked}
                    checked={includeExclusivity}
                    onChange={(e) => {
                      setIncludeExclusivity(e.target.checked);
                      if (gateStatus === "approved") {
                        setGateStatus("waiting_hitl");
                      }
                    }}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#C3F55B] disabled:cursor-not-allowed"
                  />
                </label>
              </div>

              {/* 3. Ringkasan Shortlist yang Akan Masuk Proposal */}
              <div className="rounded-xl border border-[#1E2230] bg-[#0B0D13] p-3.5">
                <div className="flex items-center justify-between gap-2 pb-2">
                  <span className="text-[11px] font-semibold text-[#CBD5E1]">
                    Shortlist Siap Diajukan ({approvedShortlist.length} Merek)
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#C3F55B]">
                    {formatRupiah(projectedTotal)}
                  </span>
                </div>
                <div className="divide-y divide-[#1E2230]/70">
                  {approvedShortlist.length === 0 ? (
                    <p className="py-4 text-center text-[11px] text-[#94A3B8]">
                      Belum ada kandidat di shortlist.
                    </p>
                  ) : (
                    approvedShortlist.map((brand) => {
                      const isTentativeConflict =
                        !isApprovedLocked && tentativeConflictIds.has(brand.id);
                      const isSingletonConflict =
                        brand.has_conflict && !conflictMemberIds.has(brand.id);
                      const noLocation =
                        brand.distance_km === null ||
                        brand.has_location === false;
                      return (
                        <div
                          key={brand.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-[#F8FAFC]">
                              {brand.name}
                            </span>
                            <span className="ml-2 text-[10px] text-[#94A3B8]">
                              {brand.matched_tier} ·{" "}
                              {formatSubCategory(brand.sub_category)}
                            </span>
                            {brand.is_previous_sponsor && (
                              <span className="ml-2 inline-flex items-center gap-1 rounded bg-[#FBBF24]/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#FDE68A]">
                                <History className="h-2.5 w-2.5" />
                                Sponsor Tahun Lalu
                              </span>
                            )}
                            {noLocation && (
                              <span className="ml-2 inline-flex items-center gap-1 rounded bg-[#1E2230] px-1.5 py-0.5 font-mono text-[9px] text-[#94A3B8]">
                                <MapPinOff className="h-2.5 w-2.5" />
                                Tanpa lokasi peta
                              </span>
                            )}
                            {isSingletonConflict && (
                              <span className="ml-2 rounded bg-[#FB7185]/10 px-1.5 py-0.5 font-mono text-[9px] text-[#FDA4AF]">
                                Pesaing di luar shortlist
                              </span>
                            )}
                            {isTentativeConflict && (
                              <span className="ml-2 rounded bg-[#FBBF24]/15 px-1.5 py-0.5 font-mono text-[9px] text-[#FBBF24]">
                                belum dipilih
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] font-semibold tabular-nums text-[#E2E8F0]">
                            {formatRupiah(
                              getDealForCandidate(
                                brand,
                                includeCoupon,
                                includeExclusivity,
                                liveMeta.exclMult,
                              ),
                            )}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#1E2230] pt-3">
                <p className="text-[11px] text-[#64748B]">
                  {isApprovedLocked
                    ? "Run ini terkunci. Ketik di command bar bawah untuk membuat run baru."
                    : "Gunakan command bar di bawah untuk revisi atau import Excel sponsor lama."}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {gateStatus !== "approved" ? (
                    <button
                      type="button"
                      onClick={() => void handleApproveGate()}
                      disabled={
                        !isConflictResolved ||
                        isCallingApi ||
                        isApproveBlockedByStatus
                      }
                      className="sponsy-glow-btn inline-flex items-center gap-1.5 rounded-full bg-[#C3F55B] px-5 py-2 text-xs font-bold text-[#090A0F] transition hover:bg-[#D4F982] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>Setujui & Kunci Shortlist</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onNextStep}
                      className="sponsy-glow-btn inline-flex items-center gap-1.5 rounded-full bg-[#C3F55B] px-5 py-2 text-xs font-bold text-[#090A0F] transition hover:bg-[#D4F982]"
                    >
                      <span>Lanjut ke 03/ Merek & Lokasi</span>
                      <ArrowUpRight className="h-4 w-4" strokeWidth={2.5} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Command Bar & Modal Preview Excel */}
      <AgentCommandBar
        hasRun={isLoaded && Boolean(activeRunId) && !isApprovedLocked}
        isSubmitting={isCallingApi || isReplaying}
        isParsingFile={isParsingFile}
        attachment={attachment}
        onSelectExcel={(file) => void handleSelectExcel(file)}
        onClearAttachment={() => setAttachment(null)}
        onOpenPreview={() => setPreviewModalOpen(true)}
        onDownloadTemplate={() => void handleDownloadTemplate()}
        onSubmit={handleCommandSubmit}
      />

      <SponsorPreviewModal
        open={previewModalOpen}
        attachment={attachment}
        onClose={() => setPreviewModalOpen(false)}
        onToggleRow={handleToggleSponsorRow}
        onToggleAll={handleToggleAllSponsors}
      />
    </section>
  );
}