"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Inbox,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Tag,
  TrendingUp,
  X,
} from "lucide-react";
import { jsPDF } from "jspdf";
import type { HitlCandidate } from "@/components/AgentTraceGate";

export type ProposalStatus = "draft" | "sent" | "negotiation" | "deal";

export interface InboxMessage {
  id: string;
  sender: "panitia" | "brand";
  authorLabel: string;
  timestamp: string;
  body: string;
}

export interface ProposalThread {
  id: string;
  brandCode: string;
  brandName: string;
  category: string;
  subCategory: string;
  matchedTier: string;
  fitScore: number;
  dealValue: number;
  sandboxEmail: string;
  status: ProposalStatus;
  includeCoupon: boolean;
  includeExclusivity: boolean;
  subject: string;
  body: string;
  messages: InboxMessage[];
}

export interface HydratedProposalSnapshot {
  proposalId: string;
  brandCode: string;
  status: ProposalStatus;
  subject?: string | null;
  body?: string | null;
  messages: InboxMessage[];
}

export interface ProposalInboxProps {
  apiBaseUrl?: string;
  runId?: string | null;
  eventName?: string | null;
  eventCity?: string | null;
  targetFund?: number | null;
  approvedCandidates?: HitlCandidate[] | null;
  includeCoupon?: boolean;
  includeExclusivity?: boolean;
  initialHydratedProposals?: HydratedProposalSnapshot[] | null;
  onPreviewChange?: (active: boolean) => void;
}

type StatusFilter = "ALL" | ProposalStatus;

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;

const DEFAULT_API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

// Sesuaikan path ini dengan Swagger UI (http://localhost:8000/docs) bila berbeda
const PROPOSAL_API_PATHS = {
  send: "/api/proposals/send",
};

const DEFAULT_FALLBACK_CANDIDATES: HitlCandidate[] = [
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
    has_conflict: true,
    conflict_sub_category: "kedai_kopi",
    recommended: true,
    sandbox_email: "brand+kopisenja@sponsy.sandbox",
  },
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
    has_conflict: false,
    conflict_sub_category: null,
    recommended: true,
    sandbox_email: "partnership+temurasa@sponsy.sandbox",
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
    has_conflict: false,
    conflict_sub_category: null,
    recommended: true,
    sandbox_email: "marketing+kilaspay@sponsy.sandbox",
  },
];

function escapeHtml(text: string): string {
  const amp = String.fromCharCode(38);
  return text
    .replaceAll("&", amp + "amp;")
    .replaceAll("<", amp + "lt;")
    .replaceAll(">", amp + "gt;")
    .replaceAll('"', amp + "quot;")
    .replaceAll("'", amp + "#39;");
}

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

function sanitizeFileSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildProposalBody(
  brand: HitlCandidate,
  eventName: string,
  eventCity: string,
  dealValue: number,
  includeCoupon: boolean,
  includeExclusivity: boolean,
): string {
  const lines = [
    `Halo Tim Partnership ${brand.name},`,
    "",
    `Kami dari panitia ${eventName} di ${eventCity} ingin mengundang ${brand.name} bergabung sebagai ${brand.matched_tier}. Berdasarkan pemetaan audiens anonim (1.500 responden), kecocokan brand Anda mencapai Fit Score ${formatScore(brand.fit_score)}/100 (dominan usia 21–25 thn, 55%, daya beli menengah 58%).`,
    "",
    `Ringkasan Penawaran:`,
    `- Tier Paket: ${brand.matched_tier}`,
    `- Estimasi Investasi: ${formatRupiah(dealValue)}`,
    `- Jarak Lokasi: ${String(brand.distance_km).replace(".", ",")} km dari pusat venue`,
  ];

  if (includeExclusivity && brand.matched_tier === "Title Partner") {
    lines.push(
      `- Proteksi Eksklusivitas: Aktif (pengali 1.25x, tanpa kompetitor langsung di sub-kategori ${brand.sub_category})`,
    );
  }

  if (includeCoupon) {
    lines.push(
      `- Kode Aktivasi & Tracking CPA: Termasuk kode kupon unik ${brand.brand_code}-SMG untuk pelacakan konversi (benchmark CPA Rp11.000)`,
    );
  }

  lines.push(
    "",
    `Apakah kami bisa menjadwalkan sesi singkat 15 menit minggu ini untuk memaparkan rincian benefit dan deck lengkapnya?`,
    "",
    `Salam hangat,`,
    `Tim Sponsorship ${eventName}`,
    `[Dikirim via Sponsy Sandbox — alamat uji: ${brand.sandbox_email}]`,
  );

  return lines.join("\n");
}

function buildThreadsFromCandidates(
  candidates: HitlCandidate[],
  eventName: string,
  eventCity: string,
  includeCoupon: boolean,
  includeExclusivity: boolean,
): ProposalThread[] {
  return candidates.map((brand) => {
    const dealValue =
      includeExclusivity && brand.matched_tier === "Title Partner"
        ? Math.round(brand.base_deal * 1.25)
        : brand.base_deal;

    return {
      id: `prop-${brand.id}`,
      brandCode: brand.brand_code,
      brandName: brand.name,
      category: brand.category,
      subCategory: brand.sub_category,
      matchedTier: brand.matched_tier,
      fitScore: brand.fit_score,
      dealValue,
      sandboxEmail: brand.sandbox_email,
      status: "draft",
      includeCoupon,
      includeExclusivity:
        includeExclusivity && brand.matched_tier === "Title Partner",
      subject: `Undangan ${brand.matched_tier}: ${brand.name} × ${eventName}`,
      body: buildProposalBody(
        brand,
        eventName,
        eventCity,
        dealValue,
        includeCoupon,
        includeExclusivity,
      ),
      messages: [],
    };
  });
}

function getStatusMeta(status: ProposalStatus): {
  label: string;
  className: string;
  pdfClass: string;
} {
  if (status === "deal") {
    return {
      label: "Deal",
      className: "bg-[#C3F55B] text-[#090A0F]",
      pdfClass: "status-deal",
    };
  }
  if (status === "negotiation") {
    return {
      label: "Negosiasi",
      className: "bg-[#FBBF24]/15 text-[#FBBF24] ring-1 ring-[#FBBF24]/40",
      pdfClass: "status-nego",
    };
  }
  if (status === "sent") {
    return {
      label: "Terkirim",
      className: "bg-[#2563EB]/20 text-[#93C5FD] ring-1 ring-[#3B82F6]/40",
      pdfClass: "status-sent",
    };
  }
  return {
    label: "Draft",
    className: "bg-[#1E2230] text-[#CBD5E1]",
    pdfClass: "status-draft",
  };
}

function formatProposalBodyHtml(body: string): string {
  const lines = body.replaceAll("\r\n", "\n").split("\n");
  const htmlParts: string[] = [];
  let listItems: string[] = [];
  let paraLines: string[] = [];

  function flushList() {
    if (listItems.length > 0) {
      htmlParts.push(`<ul class="offer-list">${listItems.join("")}</ul>`);
      listItems = [];
    }
  }

  function flushPara() {
    if (paraLines.length > 0) {
      htmlParts.push(`<p class="body-p">${paraLines.join("<br />")}</p>`);
      paraLines = [];
    }
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      flushPara();
      continue;
    }

    if (trimmed.startsWith("- ") || trimmed.startsWith("• ")) {
      flushPara();
      const itemText = trimmed.slice(2).trim();
      const colonIdx = itemText.indexOf(": ");
      if (colonIdx > 0 && colonIdx <= 36) {
        const key = escapeHtml(itemText.slice(0, colonIdx + 1));
        const val = escapeHtml(itemText.slice(colonIdx + 2));
        listItems.push(
          `<li><span class="bullet-dot"></span><span><strong>${key}</strong> ${val}</span></li>`,
        );
      } else {
        listItems.push(
          `<li><span class="bullet-dot"></span><span>${escapeHtml(itemText)}</span></li>`,
        );
      }
      continue;
    }

    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      flushList();
      flushPara();
      htmlParts.push(`<div class="sandbox-note">${escapeHtml(trimmed)}</div>`);
      continue;
    }

    if (trimmed.endsWith(":") && trimmed.length <= 42) {
      flushList();
      flushPara();
      htmlParts.push(`<div class="mini-label">${escapeHtml(trimmed)}</div>`);
      continue;
    }

    flushList();
    paraLines.push(escapeHtml(trimmed));
  }

  flushList();
  flushPara();
  return htmlParts.join("\n");
}

function buildPrintableProposalHtml(
  thread: ProposalThread,
  eventName: string,
  eventCity: string,
  isSandbox: boolean,
): string {
  const generatedDate = new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  const paragraphs = thread.body
    .replaceAll("\r\n", "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  const bodyHtml = paragraphs
    .map((block) => {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      const isList = lines.every((l) => l.startsWith("- ") || l.startsWith("• "));
      if (isList) {
        const items = lines
          .map((l) => `<li>${escapeHtml(l.replace(/^[-•]\s*/, ""))}</li>`)
          .join("");
        return `<ul class="doc-list">${items}</ul>`;
      }
      return `<p class="doc-p">${lines.map(escapeHtml).join("<br />")}</p>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <title>Proposal-${escapeHtml(thread.brandCode)}-${escapeHtml(thread.brandName)}</title>
    <style>
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        width: ${A4_WIDTH_PX}px;
        min-height: ${A4_HEIGHT_PX}px;
        background: #ffffff;
        color: #111827;
        font-family: "Georgia", "Times New Roman", serif;
      }
      .page {
        width: ${A4_WIDTH_PX}px;
        min-height: ${A4_HEIGHT_PX}px;
        padding: 64px 72px;
        background: #ffffff;
      }
      .kop {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        padding-bottom: 14px;
        border-bottom: 1.5px solid #111827;
        margin-bottom: 28px;
      }
      .kop-title {
        font-family: "Arial", "Helvetica Neue", sans-serif;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: #111827;
      }
      .kop-sub {
        font-size: 11px;
        color: #4b5563;
        margin-top: 3px;
      }
      .kop-meta {
        text-align: right;
        font-size: 11px;
        color: #374151;
        line-height: 1.5;
      }
      .meta-table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 24px;
        font-size: 12px;
      }
      .meta-table td {
        padding: 4px 0;
        vertical-align: top;
      }
      .meta-label {
        width: 135px;
        color: #4b5563;
      }
      .meta-val {
        color: #111827;
        font-weight: 600;
      }
      .subject {
        font-size: 14px;
        font-weight: 700;
        margin: 0 0 18px;
        color: #111827;
      }
      .doc-p {
        margin: 0 0 13px;
        font-size: 12.5px;
        line-height: 1.7;
        color: #1f2937;
        text-align: justify;
      }
      .doc-list {
        margin: 0 0 15px;
        padding-left: 22px;
        font-size: 12px;
        line-height: 1.65;
        color: #1f2937;
      }
      .doc-list li {
        margin-bottom: 4px;
      }
      .summary-table {
        width: 100%;
        border-collapse: collapse;
        margin: 18px 0 24px;
        font-size: 11.5px;
      }
      .summary-table th,
      .summary-table td {
        border: 1px solid #d1d5db;
        padding: 8px 10px;
        text-align: left;
      }
      .summary-table th {
        background: #f9fafb;
        font-family: "Arial", sans-serif;
        font-size: 10.5px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #374151;
      }
      .sign {
        margin-top: 32px;
        font-size: 12px;
        line-height: 1.6;
        color: #1f2937;
      }
      .sign-line {
        margin-top: 48px;
        width: 210px;
        border-top: 1px solid #374151;
        padding-top: 4px;
        font-size: 11px;
        color: #4b5563;
      }
      .note {
        margin-top: 24px;
        font-size: 10.5px;
        color: #6b7280;
        font-style: italic;
      }
    </style>
  </head>
  <body>
    <div class="page">
      <div class="kop">
        <div>
          <div class="kop-title">Proposal Sponsorship</div>
          <div class="kop-sub">${escapeHtml(eventName)} — ${escapeHtml(eventCity)}</div>
        </div>
        <div class="kop-meta">
          <div>No. Ref: ${escapeHtml(thread.brandCode)}</div>
          <div>${escapeHtml(generatedDate)}</div>
        </div>
      </div>

      <table class="meta-table">
        <tr>
          <td class="meta-label">Kepada Yth.</td>
          <td class="meta-val">${escapeHtml(thread.brandName)} (${escapeHtml(thread.brandCode)})</td>
        </tr>
        <tr>
          <td class="meta-label">Alamat Email</td>
          <td class="meta-val">${escapeHtml(thread.sandboxEmail)}</td>
        </tr>
        <tr>
          <td class="meta-label">Kategori / Tier</td>
          <td class="meta-val">${escapeHtml(thread.category)} — ${escapeHtml(thread.matchedTier)}</td>
        </tr>
      </table>

      <div class="subject">Perihal: ${escapeHtml(thread.subject)}</div>

      ${bodyHtml}

      <table class="summary-table">
        <thead>
          <tr>
            <th>Paket / Tier</th>
            <th>Fit Score</th>
            <th>Sub-Kategori</th>
            <th>Estimasi Nilai</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${escapeHtml(thread.matchedTier)}</td>
            <td>${escapeHtml(formatScore(thread.fitScore))} / 100</td>
            <td>${escapeHtml(thread.subCategory)}</td>
            <td>${escapeHtml(formatRupiah(thread.dealValue))}</td>
          </tr>
        </tbody>
      </table>

      <div class="sign">
        <div>Hormat kami,</div>
        <div><strong>Panitia Sponsorship ${escapeHtml(eventName)}</strong></div>
        <div class="sign-line">Perwakilan Penyelenggara</div>
      </div>

      ${
        isSandbox
          ? `<div class="note">Catatan: Dokumen draf ini disiapkan melalui Sponsy Sandbox dengan data audiens anonim (tanpa PII & gender).</div>`
          : ""
      }
    </div>
  </body>
</html>`;
}

function PdfPreviewCanvas({
  html,
  title,
  iframeRef,
}: {
  html: string;
  title: string;
  iframeRef: RefObject<HTMLIFrameElement | null>;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.58);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver(() => {
      const availW = Math.max(240, el.clientWidth - 40);
      const availH = Math.max(300, el.clientHeight - 40);
      const next = Math.min(availW / A4_WIDTH_PX, availH / A4_HEIGHT_PX, 0.92);
      setScale(Math.max(0.32, Math.round(next * 1000) / 1000));
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scaledW = Math.round(A4_WIDTH_PX * scale);
  const scaledH = Math.round(A4_HEIGHT_PX * scale);

  return (
    <div
      ref={containerRef}
      className="flex min-h-[360px] flex-1 items-center justify-center overflow-auto rounded-xl border border-[#1E2230] bg-[#07080C] p-4"
    >
      <div
        className="relative shrink-0 overflow-hidden rounded-lg border border-[#272D40] shadow-[0_24px_70px_-20px_rgba(0,0,0,0.9)]"
        style={{ width: scaledW, height: scaledH }}
      >
        <iframe
          ref={iframeRef}
          title={title}
          srcDoc={html}
          className="block border-0 bg-white"
          style={{
            width: A4_WIDTH_PX,
            height: A4_HEIGHT_PX,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        />
      </div>
    </div>
  );
}

export default function ProposalInbox({
  apiBaseUrl = DEFAULT_API_BASE,
  runId = null,
  eventName = null,
  eventCity = null,
  targetFund = null,
  approvedCandidates = null,
  includeCoupon = true,
  includeExclusivity = false,
  initialHydratedProposals = null,
  onPreviewChange,
}: ProposalInboxProps) {
  const baseUrl = apiBaseUrl.replace(/\/$/, "");
  const effectiveEventName = eventName ?? "Festival Musik Indie Semarang";
  const effectiveEventCity = eventCity ?? "Semarang";
  const effectiveTargetFund = targetFund ?? 25_000_000;

  const initialSource = useMemo(() => {
    if (!approvedCandidates || approvedCandidates.length === 0) {
      return [];
    }

    const baseThreads = buildThreadsFromCandidates(
      approvedCandidates,
      effectiveEventName,
      effectiveEventCity,
      includeCoupon,
      includeExclusivity,
    );

    if (!initialHydratedProposals || initialHydratedProposals.length === 0) {
      return baseThreads;
    }

    const hydratedByBrand = new Map(
      initialHydratedProposals.map((item) => [
        item.brandCode.trim().toUpperCase(),
        item,
      ]),
    );

    return baseThreads.map((thread) => {
      const saved = hydratedByBrand.get(thread.brandCode.trim().toUpperCase());
      if (!saved) return thread;
      return {
        ...thread,
        status: saved.status,
        subject: saved.subject?.trim() ? saved.subject : thread.subject,
        body: saved.body?.trim() ? saved.body : thread.body,
        messages: saved.messages,
      };
    });
  }, [
    approvedCandidates,
    effectiveEventCity,
    effectiveEventName,
    includeCoupon,
    includeExclusivity,
    initialHydratedProposals,
  ]);

  const [threads, setThreads] = useState<ProposalThread[]>(initialSource);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialSource[0]?.id ?? null,
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [isPreview, setIsPreview] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(() => {
    if (initialHydratedProposals && initialHydratedProposals.length > 0) {
      return `Memuat ${initialHydratedProposals.length} proposal & status inbox tersimpan dari Supabase.`;
    }
    return null;
  });

  // State Modal Preview PDF (Tema Formal saja + direct download .pdf)
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!isPdfModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isGeneratingPdf) {
        setIsPdfModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isGeneratingPdf, isPdfModalOpen]);

  const handleOpenPreview = useCallback(() => {
    const sourceCandidates =
      approvedCandidates && approvedCandidates.length > 0
        ? approvedCandidates
        : DEFAULT_FALLBACK_CANDIDATES;
    const generated = buildThreadsFromCandidates(
      sourceCandidates,
      effectiveEventName,
      effectiveEventCity,
      includeCoupon,
      includeExclusivity,
    );
    setErrorMsg(null);
    setIsPreview(true);
    setThreads(generated);
    setSelectedId(generated[0]?.id ?? null);
    setStatusFilter("ALL");
    setStatusMsg(
      `Memuat ${generated.length} draft proposal siap kirim ke alamat *.sponsy.sandbox (tidak mengirim email eksternal asli).`,
    );
    onPreviewChange?.(true);
  }, [
    approvedCandidates,
    effectiveEventCity,
    effectiveEventName,
    includeCoupon,
    includeExclusivity,
    onPreviewChange,
  ]);

  const filteredThreads = useMemo(() => {
    if (statusFilter === "ALL") return threads;
    return threads.filter((t) => t.status === statusFilter);
  }, [statusFilter, threads]);

  const activeThread = useMemo(
    () =>
      threads.find((t) => t.id === selectedId) ?? filteredThreads[0] ?? null,
    [filteredThreads, selectedId, threads],
  );

  const isSandboxRun = isPreview || !runId || runId.startsWith("demo-");

  const pdfHtml = useMemo(() => {
    if (!isPdfModalOpen || !activeThread) return "";
    return buildPrintableProposalHtml(
      activeThread,
      effectiveEventName,
      effectiveEventCity,
      isSandboxRun,
    );
  }, [
    activeThread,
    effectiveEventCity,
    effectiveEventName,
    isPdfModalOpen,
    isSandboxRun,
  ]);

  const metrics = useMemo(() => {
    const draftCount = threads.filter((t) => t.status === "draft").length;
    const sentCount = threads.filter((t) => t.status === "sent").length;
    const negoCount = threads.filter((t) => t.status === "negotiation").length;
    const dealCount = threads.filter((t) => t.status === "deal").length;
    const totalPipeline = threads.reduce((sum, t) => sum + t.dealValue, 0);
    const dealValueSum = threads
      .filter((t) => t.status === "deal")
      .reduce((sum, t) => sum + t.dealValue, 0);
    const coveragePct =
      effectiveTargetFund > 0
        ? Math.round((totalPipeline / effectiveTargetFund) * 1000) / 10
        : 0;
    return {
      draftCount,
      sentCount,
      negoCount,
      dealCount,
      totalPipeline,
      dealValueSum,
      coveragePct,
    };
  }, [effectiveTargetFund, threads]);

  function handleUpdateActive(field: "subject" | "body", value: string) {
    if (!activeThread) return;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id ? { ...t, [field]: value } : t,
      ),
    );
  }

  async function handleCopyDraft() {
    if (!activeThread) return;
    const text = `To: ${activeThread.sandboxEmail}\nSubject: ${activeThread.subject}\n\n${activeThread.body}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(activeThread.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setErrorMsg(
        "Browser menolak akses clipboard. Pilih teks lalu salin manual (Ctrl + C).",
      );
    }
  }

  function handleOpenPdfModal() {
    if (!activeThread) return;
    setErrorMsg(null);
    setIsPdfModalOpen(true);
  }

  function handleDirectDownloadPdf() {
    if (!activeThread) return;

    setErrorMsg(null);
    setIsGeneratingPdf(true);

    try {
      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
        compress: true,
      });

      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const marginX = 22;
      const maxW = pageW - marginX * 2;
      let y = 24;

      const generatedDate = new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date());

      const ensureSpace = (needed: number) => {
        if (y + needed > pageH - 22) {
          pdf.addPage();
          y = 24;
        }
      };

      // Kop surat polos
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(12);
      pdf.setTextColor(17, 24, 39);
      pdf.text("PROPOSAL SPONSORSHIP", marginX, y);

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9.5);
      pdf.setTextColor(75, 85, 99);
      pdf.text(`No. Ref: ${activeThread.brandCode}`, pageW - marginX, y, {
        align: "right",
      });

      y += 5;
      pdf.text(`${effectiveEventName} — ${effectiveEventCity}`, marginX, y);
      pdf.text(generatedDate, pageW - marginX, y, { align: "right" });

      y += 3.5;
      pdf.setDrawColor(17, 24, 39);
      pdf.setLineWidth(0.4);
      pdf.line(marginX, y, pageW - marginX, y);

      // Metadata penerima
      y += 9;
      pdf.setFontSize(10);
      const metaRows: [string, string][] = [
        ["Kepada Yth.", `${activeThread.brandName} (${activeThread.brandCode})`],
        ["Alamat Email", activeThread.sandboxEmail],
        ["Kategori / Tier", `${activeThread.category} — ${activeThread.matchedTier}`],
      ];
      for (const [label, val] of metaRows) {
        pdf.setTextColor(75, 85, 99);
        pdf.text(label, marginX, y);
        pdf.setTextColor(17, 24, 39);
        pdf.text(val, marginX + 36, y, { maxWidth: maxW - 36 });
        y += 5.5;
      }

      // Perihal
      y += 4;
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(11);
      const subjectLines = pdf.splitTextToSize(
        `Perihal: ${activeThread.subject}`,
        maxW,
      );
      pdf.text(subjectLines, marginX, y);
      y += subjectLines.length * 5.5 + 4;

      // Isi surat polos
      pdf.setFont("times", "roman");
      pdf.setFontSize(10.8);
      pdf.setTextColor(31, 41, 55);

      const blocks = activeThread.body
        .replaceAll("\r\n", "\n")
        .split(/\n{2,}/)
        .map((b) => b.trim())
        .filter(Boolean);

      for (const block of blocks) {
        const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
        const isList = lines.every((l) => l.startsWith("- ") || l.startsWith("• "));

        if (isList) {
          for (const line of lines) {
            const clean = line.replace(/^[-•]\s*/, "");
            const wrapped = pdf.splitTextToSize(clean, maxW - 7);
            ensureSpace(wrapped.length * 5.2 + 2);
            pdf.text("•", marginX + 2, y);
            pdf.text(wrapped, marginX + 7, y);
            y += wrapped.length * 5.2 + 1.8;
          }
          y += 2.5;
        } else {
          const text = lines.join(" ");
          const wrapped = pdf.splitTextToSize(text, maxW);
          ensureSpace(wrapped.length * 5.4 + 4);
          pdf.text(wrapped, marginX, y);
          y += wrapped.length * 5.4 + 3.5;
        }
      }

      // Tabel ringkas 1 baris
      ensureSpace(24);
      y += 2;
      const cols = [
        { label: "Paket / Tier", w: maxW * 0.32, val: activeThread.matchedTier },
        { label: "Fit Score", w: maxW * 0.18, val: `${formatScore(activeThread.fitScore)} / 100` },
        { label: "Sub-Kategori", w: maxW * 0.24, val: activeThread.subCategory },
        { label: "Estimasi Nilai", w: maxW * 0.26, val: formatRupiah(activeThread.dealValue) },
      ];
      let cx = marginX;
      pdf.setDrawColor(209, 213, 219);
      pdf.setLineWidth(0.25);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.5);
      pdf.setTextColor(55, 65, 81);
      for (const col of cols) {
        pdf.rect(cx, y, col.w, 7);
        pdf.text(col.label, cx + 2.5, y + 4.6);
        cx += col.w;
      }
      y += 7;
      cx = marginX;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);
      pdf.setTextColor(17, 24, 39);
      for (const col of cols) {
        pdf.rect(cx, y, col.w, 8);
        pdf.text(col.val, cx + 2.5, y + 5.2, { maxWidth: col.w - 5 });
        cx += col.w;
      }

      // Tanda tangan
      ensureSpace(34);
      y += 18;
      pdf.setFont("times", "roman");
      pdf.setFontSize(10.5);
      pdf.text("Hormat kami,", marginX, y);
      y += 5;
      pdf.setFont("times", "bold");
      pdf.text(`Panitia Sponsorship ${effectiveEventName}`, marginX, y);
      y += 18;
      pdf.setDrawColor(75, 85, 99);
      pdf.line(marginX, y, marginX + 58, y);
      y += 4.5;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8.5);
      pdf.setTextColor(107, 114, 128);
      pdf.text("Perwakilan Penyelenggara", marginX, y);

      if (isSandboxRun) {
        ensureSpace(14);
        y += 10;
        pdf.setFont("times", "italic");
        pdf.setFontSize(8.5);
        pdf.text(
          "Catatan: Dokumen draf ini disiapkan melalui Sponsy Sandbox dengan data audiens anonim (tanpa PII & gender).",
          marginX,
          y,
          { maxWidth: maxW },
        );
      }

      const fileName = `proposal-${activeThread.brandCode.toLowerCase()}-${sanitizeFileSlug(activeThread.brandName)}.pdf`;
      pdf.save(fileName);
      setStatusMsg(`File "${fileName}" berhasil diunduh.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Gagal membuat PDF: ${err.message}`
          : "Gagal membuat file PDF. Coba gunakan tombol Unduh .md sebagai cadangan.",
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  }

  function handleDownloadDraft() {
    if (!activeThread) return;
    const content = [
      `# ${activeThread.subject}`,
      "",
      `- **Brand:** ${activeThread.brandName} (${activeThread.brandCode})`,
      `- **Tier:** ${activeThread.matchedTier}`,
      `- **Nilai Penawaran:** ${formatRupiah(activeThread.dealValue)}`,
      `- **Fit Score:** ${formatScore(activeThread.fitScore)}/100`,
      `- **Sandbox Email:** ${activeThread.sandboxEmail}`,
      `- **Kode Aktivasi (include_coupon):** ${activeThread.includeCoupon ? "Aktif" : "Tidak"}`,
      "",
      "---",
      "",
      activeThread.body,
    ].join("\n");

    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `proposal-${activeThread.brandCode.toLowerCase()}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleSendSandbox() {
    if (!activeThread) return;
    setErrorMsg(null);
    const nowTime = new Date().toLocaleTimeString("id-ID", {
      hour12: false,
    });

    if (!isPreview && runId && !runId.startsWith("demo-")) {
      setIsSending(true);
      try {
        const res = await fetch(`${baseUrl}${PROPOSAL_API_PATHS.send}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            run_id: runId,
            brand_code: activeThread.brandCode,
            to_email: activeThread.sandboxEmail,
            subject: activeThread.subject,
            body: activeThread.body,
            include_coupon: activeThread.includeCoupon,
          }),
        });
        if (!res.ok) {
          throw new Error(
            `Pengiriman backend gagal (status ${res.status}) di ${PROPOSAL_API_PATHS.send}.`,
          );
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Gagal mengirim lewat API. Gunakan Pratinjau Demo untuk simulasi sandbox lokal.",
        );
        setIsSending(false);
        return;
      } finally {
        setIsSending(false);
      }
    }

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? {
              ...t,
              status: "sent",
              messages: [
                ...t.messages,
                {
                  id: `msg-out-${Date.now()}`,
                  sender: "panitia",
                  authorLabel: `Panitia → ${t.sandboxEmail}`,
                  timestamp: nowTime,
                  body: t.body,
                },
              ],
            }
          : t,
      ),
    );
    setStatusMsg(
      `Draft ${activeThread.brandName} berhasil dikirim ke inbox sandbox (${activeThread.sandboxEmail}).`,
    );
  }

  function handleSimulateReply(kind: "deck" | "nego" | "deal") {
    if (!activeThread) return;
    const nowTime = new Date().toLocaleTimeString("id-ID", {
      hour12: false,
    });

    let nextStatus: ProposalStatus = "negotiation";
    let replyText = "";
    let nextDeal = activeThread.dealValue;

    if (kind === "deck") {
      nextStatus = "negotiation";
      replyText = `Terima kasih atas tawarannya. Profil audiens ${effectiveEventCity} sangat sesuai dengan target kami. Boleh kirimkan deck PDF rincian penempatan booth?`;
    } else if (kind === "nego") {
      nextStatus = "negotiation";
      nextDeal = Math.round((activeThread.dealValue * 0.9) / 10_000) * 10_000;
      replyText = `Kami tertarik bergabung sebagai ${activeThread.matchedTier}, namun apakah plafon bisa disesuaikan di kisaran ${formatRupiah(nextDeal)} dengan tetap mempertahankan kupon aktivasi?`;
    } else {
      nextStatus = "deal";
      replyText = `Sepakat! Tim kami menyetujui paket ${activeThread.matchedTier} senilai ${formatRupiah(activeThread.dealValue)}. Mohon teruskan invoice & dokumen PKS untuk ditandatangani.`;
    }

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? {
              ...t,
              status: nextStatus,
              dealValue: nextDeal,
              messages: [
                ...t.messages,
                {
                  id: `msg-in-${Date.now()}`,
                  sender: "brand",
                  authorLabel: `${t.brandName} (Simulasi Sandbox)`,
                  timestamp: nowTime,
                  body: replyText,
                },
              ],
            }
          : t,
      ),
    );
    setStatusMsg(
      `Balasan simulasi dari ${activeThread.brandName} masuk (${kind === "deal" ? "Deal tercapai!" : "Status Negosiasi"}).`,
    );
  }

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
          <span className="rounded-full bg-[#C3F55B]/20 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#C3F55B]">
            Sandbox Mode
          </span>
        </div>
      )}

      {/* Top 4-Column Bento KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">
              Draft Siap Kirim
            </span>
            <FileText className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight tabular-nums text-[#F8FAFC] 2xl:text-3xl">
            {threads.length > 0 ? metrics.draftCount : "-"}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            {threads.length > 0
              ? `Dari total ${threads.length} brand terverifikasi`
              : "Tersinkron dari HITL Gate"}
          </p>
        </div>

        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">
              Terkirim (Sandbox)
            </span>
            <Mail className="h-4 w-4 text-[#60A5FA]" aria-hidden="true" />
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight tabular-nums text-[#F8FAFC] 2xl:text-3xl">
            {threads.length > 0
              ? metrics.sentCount + metrics.negoCount + metrics.dealCount
              : "-"}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            {threads.length > 0
              ? `${metrics.negoCount} dalam diskusi/negosiasi`
              : "Alamat *.sponsy.sandbox"}
          </p>
        </div>

        <div className="sponsy-card-cobalt @container flex min-w-0 flex-col justify-between rounded-2xl p-4 @3xs:p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0 text-xs font-medium leading-snug text-[#CBD5E1]">
              Total Nilai Pipeline
            </span>
            {threads.length > 0 && (
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#C3F55B] px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#090A0F] @3xs:px-2.5 @3xs:text-[11px]">
                {String(metrics.coveragePct).replace(".", ",")}% target
              </span>
            )}
          </div>
          <p className="mt-3 whitespace-nowrap text-xl font-bold leading-tight tracking-tight tabular-nums text-[#F8FAFC] xl:text-2xl 2xl:text-[28px]">
            {threads.length > 0 ? formatRupiah(metrics.totalPipeline) : "-"}
          </p>
          <p className="mt-2 text-[11px] text-[#93C5FD]">
            {threads.length > 0
              ? `Deal terkunci: ${formatRupiah(metrics.dealValueSum)}`
              : "Akumulasi penawaran aktif"}
          </p>
        </div>

        <div className="sponsy-card flex flex-col justify-between rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94A3B8]">
              Deal Tercapai
            </span>
            <TrendingUp className="h-4 w-4 text-[#C3F55B]" aria-hidden="true" />
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight tabular-nums text-[#C3F55B] 2xl:text-3xl">
            {threads.length > 0 ? metrics.dealCount : "-"}
          </p>
          <p className="mt-2 text-[11px] text-[#94A3B8]">
            Konfirmasi final dari brand
          </p>
        </div>
      </div>

      {/* Empty State */}
      {threads.length === 0 && (
        <div className="sponsy-card flex flex-col items-center justify-center rounded-2xl border-dashed border-[#272D40] px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2563EB]/15 text-[#60A5FA] ring-1 ring-[#3B82F6]/30">
            <Inbox className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[#F8FAFC]">
            Kotak Proposal & Sandbox Inbox Siap Dibuka
          </h2>
          <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-[#94A3B8]">
            Selesaikan persetujuan di Tab{" "}
            <span className="font-mono text-[#60A5FA]">02/ Agen AI</span> untuk
            membawa shortlist pilihanmu ke sini, atau klik{" "}
            <strong className="text-[#F8FAFC]">
              Pratinjau Demo Proposal & Inbox
            </strong>{" "}
            untuk mencoba edit pitch, pratinjau{" "}
            <code className="font-mono">PDF / .md</code>, dan simulasi balasan
            brand.
          </p>
          <button
            type="button"
            onClick={handleOpenPreview}
            className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#C3F55B] px-5 py-2.5 text-xs font-semibold text-[#090A0F] transition hover:bg-[#D4F982]"
          >
            <span>Pratinjau Demo Proposal & Inbox</span>
            <ArrowUpRight className="h-4 w-4" strokeWidth={2.25} />
          </button>
        </div>
      )}

      {/* Main Content */}
      {threads.length > 0 && (
        <>
          {/* Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "ALL", label: `Semua (${threads.length})` },
                  { id: "draft", label: `Draft (${metrics.draftCount})` },
                  { id: "sent", label: `Terkirim (${metrics.sentCount})` },
                  {
                    id: "negotiation",
                    label: `Negosiasi (${metrics.negoCount})`,
                  },
                  { id: "deal", label: `Deal (${metrics.dealCount})` },
                ] as { id: StatusFilter; label: string }[]
              ).map((pill) => {
                const active = statusFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(pill.id)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "border-[#C3F55B] bg-[#C3F55B] font-bold text-[#090A0F]"
                        : "border-[#1E2230] bg-[#101218] text-[#CBD5E1] hover:border-[#334155]"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleOpenPreview}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#272D40] bg-[#151822] px-3 py-1.5 text-[11px] font-medium text-[#CBD5E1] transition hover:border-[#3B82F6] hover:text-[#F8FAFC]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Muat Ulang Draft</span>
            </button>
          </div>

          {/* 2-Column Workspace */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* LEFT — 04A Daftar Thread Proposal */}
            <div className="sponsy-card flex flex-col gap-3 rounded-2xl p-4 sm:p-5 lg:col-span-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#1E2230] pb-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <span className="font-mono text-xs font-bold text-[#3B82F6]">
                    04A
                  </span>
                  <span>Daftar Brand & Outbox</span>
                </h2>
                <span className="font-mono text-[11px] text-[#94A3B8]">
                  {filteredThreads.length}/{threads.length}
                </span>
              </div>

              <div className="flex max-h-[540px] flex-col gap-2 overflow-y-auto pr-1">
                {filteredThreads.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#94A3B8]">
                    Tidak ada proposal pada status ini.
                  </p>
                ) : (
                  filteredThreads.map((item) => {
                    const isSelected = activeThread?.id === item.id;
                    const meta = getStatusMeta(item.status);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className={`flex w-full flex-col items-start rounded-xl border p-3.5 text-left transition ${
                          isSelected
                            ? "border-[#3B82F6]/75 bg-[#151A28]"
                            : "border-[#1E2230] bg-[#0B0D13] hover:border-[#2E3548]"
                        }`}
                      >
                        <div className="flex w-full items-start justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-[#F8FAFC]">
                            {item.brandName}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="mt-1 text-[10px] text-[#94A3B8]">
                          {item.matchedTier} · Fit {formatScore(item.fitScore)}
                        </p>
                        <div className="mt-2 flex w-full items-center justify-between gap-2 border-t border-[#1E2230]/70 pt-2">
                          <span className="font-mono text-[11px] font-semibold tabular-nums text-[#E2E8F0]">
                            {formatRupiah(item.dealValue)}
                          </span>
                          {item.includeCoupon && (
                            <span className="inline-flex items-center gap-1 rounded bg-[#C3F55B]/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#C3F55B]">
                              <Tag className="h-2.5 w-2.5" />
                              Kupon
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* RIGHT — 04B Editor Proposal & Sandbox Inbox Thread */}
            <div className="sponsy-card flex flex-col gap-4 rounded-2xl p-4 sm:p-5 lg:col-span-8">
              {!activeThread ? (
                <div className="flex h-full min-h-[300px] items-center justify-center text-xs text-[#94A3B8]">
                  Pilih salah satu brand di panel 04A untuk membuka editor
                  proposal.
                </div>
              ) : (
                <>
                  {/* Header Brand */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1E2230] pb-3.5">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#3B82F6]">
                          04B
                        </span>
                        <h2 className="text-sm font-semibold text-[#F8FAFC]">
                          {activeThread.brandName}
                        </h2>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${getStatusMeta(activeThread.status).className}`}
                        >
                          {getStatusMeta(activeThread.status).label}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-[#94A3B8]">
                        To: {activeThread.sandboxEmail} ·{" "}
                        {activeThread.matchedTier} ·{" "}
                        <span className="text-[#C3F55B]">
                          {formatRupiah(activeThread.dealValue)}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyDraft()}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#272D40] bg-[#151822] px-3 py-1.5 text-[11px] font-medium text-[#CBD5E1] transition hover:border-[#475569] hover:text-[#F8FAFC]"
                      >
                        {copiedId === activeThread.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#C3F55B]" />
                            <span className="text-[#C3F55B]">Tersalin!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Salin</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadDraft}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#272D40] bg-[#151822] px-3 py-1.5 text-[11px] font-medium text-[#CBD5E1] transition hover:border-[#475569] hover:text-[#F8FAFC]"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>.md</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleOpenPdfModal}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#3B82F6]/50 bg-[#2563EB]/15 px-3.5 py-1.5 text-[11px] font-semibold text-[#93C5FD] transition hover:border-[#60A5FA] hover:bg-[#2563EB]/25 hover:text-[#F8FAFC]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Preview PDF</span>
                      </button>
                    </div>
                  </div>

                  {/* Editor Subject & Body */}
                  <div className="flex flex-col gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                        Subjek Email
                      </label>
                      <input
                        type="text"
                        value={activeThread.subject}
                        onChange={(e) =>
                          handleUpdateActive("subject", e.target.value)
                        }
                        className="w-full rounded-xl border border-[#1E2230] bg-[#0B0D13] px-3.5 py-2 text-xs font-medium text-[#F8FAFC] outline-none transition focus:border-[#3B82F6]"
                      />
                    </div>

                    <div>
                      <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-[#94A3B8]">
                        <span>Isi Proposal (Dapat Diedit Sebelum Kirim)</span>
                        {activeThread.includeCoupon && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#C3F55B]">
                            <Tag className="h-3 w-3" />
                            include_coupon aktif
                          </span>
                        )}
                      </label>
                      <textarea
                        rows={8}
                        value={activeThread.body}
                        onChange={(e) =>
                          handleUpdateActive("body", e.target.value)
                        }
                        className="w-full resize-y rounded-xl border border-[#1E2230] bg-[#0B0D13] px-3.5 py-2.5 text-xs leading-relaxed text-[#E2E8F0] outline-none transition focus:border-[#3B82F6]"
                      />
                    </div>
                  </div>

                  {/* Send Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1E2230] bg-[#0B0D13] px-3.5 py-2.5">
                    <span className="text-[11px] text-[#94A3B8]">
                      Pengiriman diarahkan ke{" "}
                      <code className="font-mono text-[#60A5FA]">
                        *.sponsy.sandbox
                      </code>{" "}
                      (aman untuk demo).
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSendSandbox()}
                      disabled={isSending}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#C3F55B] px-4 py-2 text-xs font-semibold text-[#090A0F] transition hover:bg-[#D4F982] disabled:opacity-50"
                    >
                      {isSending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isSending
                          ? "Mengirim..."
                          : activeThread.status === "draft"
                            ? "Kirim ke Sandbox"
                            : "Kirim Follow-up"}
                      </span>
                    </button>
                  </div>

                  {/* Thread Percakapan & Simulator Balasan */}
                  <div className="flex flex-col gap-2.5 border-t border-[#1E2230] pt-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#CBD5E1]">
                        <MessageSquare className="h-3.5 w-3.5 text-[#60A5FA]" />
                        <span>
                          Riwayat Thread ({activeThread.messages.length})
                        </span>
                      </h3>

                      {activeThread.status !== "draft" && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] text-[#64748B]">
                            Simulasi balasan:
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSimulateReply("deck")}
                            className="rounded-full border border-[#272D40] bg-[#151822] px-2.5 py-1 text-[10px] font-medium text-[#93C5FD] hover:border-[#3B82F6]"
                          >
                            Minta Deck
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSimulateReply("nego")}
                            className="rounded-full border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-2.5 py-1 text-[10px] font-medium text-[#FBBF24] hover:bg-[#FBBF24]/20"
                          >
                            Nego -10%
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSimulateReply("deal")}
                            className="rounded-full border border-[#C3F55B]/45 bg-[#C3F55B]/15 px-2.5 py-1 text-[10px] font-bold text-[#C3F55B] hover:bg-[#C3F55B]/25"
                          >
                            Sepakat / Deal!
                          </button>
                        </div>
                      )}
                    </div>

                    {activeThread.messages.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-[#1E2230] px-4 py-5 text-center text-[11px] text-[#64748B]">
                        Belum ada pesan terkirim. Klik{" "}
                        <strong className="text-[#CBD5E1]">
                          Kirim ke Sandbox
                        </strong>{" "}
                        di atas untuk membuka thread dan mencoba simulasi
                        balasan brand.
                      </p>
                    ) : (
                      <div className="flex max-h-[210px] flex-col gap-2 overflow-y-auto pr-1">
                        {activeThread.messages.map((msg) => (
                          <div
                            key={msg.id}
                            className={`rounded-xl border p-3 text-xs ${
                              msg.sender === "brand"
                                ? "border-[#C3F55B]/35 bg-[#C3F55B]/[0.06]"
                                : "border-[#272D40] bg-[#131620]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[10px]">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  msg.sender === "brand"
                                    ? "text-[#C3F55B]"
                                    : "text-[#93C5FD]"
                                }`}
                              >
                                {msg.sender === "brand" && (
                                  <CheckCircle2 className="h-3 w-3" />
                                )}
                                {msg.authorLabel}
                              </span>
                              <span className="font-mono tabular-nums text-[#64748B]">
                                {msg.timestamp}
                              </span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-[11px] leading-relaxed text-[#E2E8F0]">
                              {msg.body}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* Custom In-App PDF Preview Modal */}
      {isPdfModalOpen && activeThread && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sponsy-pdf-modal-title"
          onClick={() => {
            if (!isGeneratingPdf) setIsPdfModalOpen(false);
          }}
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-[#040508]/80 p-3 backdrop-blur-md sm:p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#272D40] bg-[#0B0D13] shadow-[0_32px_100px_-20px_rgba(0,0,0,0.95)]"
          >
            {/* Modal Top Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[#1E2230] bg-[#101218] px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2563EB]/20 text-[#60A5FA] ring-1 ring-[#3B82F6]/35">
                  <FileText className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h3
                    id="sponsy-pdf-modal-title"
                    className="truncate text-sm font-bold text-[#F8FAFC]"
                  >
                    Pratinjau Dokumen PDF · {activeThread.brandName}
                  </h3>
                  <p className="truncate font-mono text-[10px] text-[#94A3B8]">
                    Proposal-{activeThread.brandCode} · A4 (210 × 297 mm) ·
                    Formal
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isGeneratingPdf}
                onClick={() => setIsPdfModalOpen(false)}
                aria-label="Tutup pratinjau PDF"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#272D40] bg-[#151822] text-[#94A3B8] transition hover:border-[#475569] hover:text-[#F8FAFC] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body: Preview A4 Formal + Sidebar Kontrol */}
            <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 lg:flex-row">
              <PdfPreviewCanvas
                html={pdfHtml}
                title={`Pratinjau PDF ${activeThread.brandName}`}
                iframeRef={previewIframeRef}
              />

              <aside className="flex w-full shrink-0 flex-col justify-between gap-4 rounded-xl border border-[#1E2230] bg-[#101218] p-4 lg:w-72">
                <div className="flex flex-col gap-4">
                  {/* Ringkasan Proposal */}
                  <div className="space-y-2.5 rounded-xl border border-[#1E2230] bg-[#0B0D13] p-3.5 text-xs">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#60A5FA]">
                      Ringkasan Ekspor
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#94A3B8]">Status</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${getStatusMeta(activeThread.status).className}`}
                      >
                        {getStatusMeta(activeThread.status).label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#94A3B8]">Nilai Deal</span>
                      <span className="font-mono font-bold tabular-nums text-[#C3F55B]">
                        {formatRupiah(activeThread.dealValue)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#94A3B8]">Fit Score</span>
                      <span className="font-mono tabular-nums text-[#F8FAFC]">
                        {formatScore(activeThread.fitScore)} / 100
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#94A3B8]">Tier</span>
                      <span className="text-right font-medium text-[#E2E8F0]">
                        {activeThread.matchedTier}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#94A3B8]">Format</span>
                      <span className="font-mono text-[#CBD5E1]">
                        A4 · Formal
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tombol Aksi */}
                <div className="flex flex-col gap-2 border-t border-[#1E2230] pt-3.5">
                  <button
                    type="button"
                    disabled={isGeneratingPdf}
                    onClick={() => void handleDirectDownloadPdf()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#C3F55B] px-4 py-2.5 text-xs font-semibold text-[#090A0F] transition hover:bg-[#D4F982] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isGeneratingPdf ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Menyiapkan PDF...</span>
                      </>
                    ) : (
                      <>
                        <Download className="h-4 w-4" />
                        <span>Simpan PDF</span>
                      </>
                    )}
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadDraft}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#272D40] bg-[#151822] px-3 py-2 text-[11px] font-medium text-[#CBD5E1] transition hover:border-[#475569] hover:text-[#F8FAFC]"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Unduh .md</span>
                    </button>
                    <button
                      type="button"
                      disabled={isGeneratingPdf}
                      onClick={() => setIsPdfModalOpen(false)}
                      className="inline-flex items-center justify-center rounded-full border border-[#272D40] bg-transparent px-3 py-2 text-[11px] font-medium text-[#94A3B8] transition hover:border-[#475569] hover:text-[#F8FAFC] disabled:opacity-50"
                    >
                      Tutup
                    </button>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}