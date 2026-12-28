"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Loader2,
  PanelLeftOpen,
  Plus,
  X,
} from "lucide-react";
import AudienceCard, {
  type AudienceSummaryResponse,
} from "@/components/AudienceCard";
import BrandCompare, {
  type BrandMatchResponse,
} from "@/components/BrandCompare";
import AgentTraceGate, {
  buildApprovedPayloadFromAgentRun,
  resolveExclusivityFlag,
  type ApprovedShortlistPayload,
  type LiveAgentRunResponse,
} from "@/components/AgentTraceGate";
import ProposalInbox, {
  type HydratedProposalSnapshot,
  type InboxMessage,
  type ProposalStatus,
} from "@/components/ProposalInbox";
import EventHistorySidebar from "@/components/EventHistorySidebar";
import {
  loadEventHistory,
  mapBackendRunStatusToHistoryStatus,
  removeEventHistory,
  upsertEventHistory,
  type EventHistoryItem,
  type WorkspaceStepId,
} from "@/lib/eventHistory";

interface WorkspaceStep {
  id: WorkspaceStepId;
  code: string;
  label: string;
}

const WORKSPACE_STEPS: readonly WorkspaceStep[] = [
  { id: "audiens", code: "01/", label: "Audiens & Valuasi" },
  { id: "agen", code: "02/", label: "Agen AI & Approval" },
  { id: "merek", code: "03/", label: "Merek & Lokasi" },
  { id: "dokumen", code: "04/", label: "Proposal & Inbox" },
];

const DEMO_EVENT_TITLE = "Festival Musik Indie Semarang";
const DEMO_EVENT_TARGET_FUND = 25_000_000;
const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");
const ICON_LOGO_SRC = "logosponsy1_nobg.png";

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatClock(raw: unknown): string {
  if (typeof raw !== "string" || !raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleTimeString("id-ID", { hour12: false });
}

function extractRows(
  payload: unknown,
  candidateKeys: string[],
): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object",
    );
  }
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    for (const key of candidateKeys) {
      const value = obj[key];
      if (Array.isArray(value)) {
        return value.filter(
          (item): item is Record<string, unknown> =>
            Boolean(item) && typeof item === "object",
        );
      }
    }
  }
  return [];
}

function mapRawStatusToProposalStatus(raw: string): ProposalStatus {
  const s = raw.toUpperCase();
  if (s === "ACCEPTED" || s === "DEAL") return "deal";
  if (s === "REPLIED" || s === "NEGOTIATION" || s === "NEGOTIATING") {
    return "negotiation";
  }
  if (
    s === "SENT" ||
    s === "READ" ||
    s === "DELIVERED" ||
    s === "REJECTED"
  ) {
    return "sent";
  }
  return "draft";
}

function maxProposalStatus(
  a: ProposalStatus,
  b: ProposalStatus,
): ProposalStatus {
  const rank: Record<ProposalStatus, number> = {
    draft: 0,
    sent: 1,
    negotiation: 2,
    deal: 3,
  };
  return rank[b] > rank[a] ? b : a;
}

function buildHydratedProposals(
  proposalsPayload: unknown,
  inboxPayload: unknown,
): HydratedProposalSnapshot[] {
  const proposalRows = extractRows(proposalsPayload, [
    "proposals",
    "items",
    "data",
    "results",
  ]);
  if (proposalRows.length === 0) return [];

  const inboxRows = extractRows(inboxPayload, [
    "inbox",
    "messages",
    "items",
    "data",
    "results",
  ]);

  const inboxByProposalId = new Map<string, Record<string, unknown>[]>();
  for (const row of inboxRows) {
    const pid = String(row.proposal_id ?? row.proposalId ?? "").trim();
    if (!pid) continue;
    const list = inboxByProposalId.get(pid) ?? [];
    list.push(row);
    inboxByProposalId.set(pid, list);
  }

  return proposalRows
    .map((p): HydratedProposalSnapshot | null => {
      const proposalId = String(p.id ?? p.proposal_id ?? "").trim();
      const brandCode = String(p.brand_code ?? p.brandCode ?? "").trim();
      if (!brandCode) return null;

      const rawPropStatus = String(
        p.status ?? p.delivery_status ?? "SENT",
      ).toUpperCase();
      let status = mapRawStatusToProposalStatus(rawPropStatus);
      const subject =
        typeof p.subject === "string"
          ? p.subject
          : typeof p.email_subject === "string"
            ? p.email_subject
            : null;
      const body =
        typeof p.body === "string"
          ? p.body
          : typeof p.body_text === "string"
            ? p.body_text
            : typeof p.pitch_body === "string"
              ? p.pitch_body
              : null;
      const toEmail =
        typeof p.to_email === "string"
          ? p.to_email
          : typeof p.recipient_email === "string"
            ? p.recipient_email
            : "sandbox";

      const matchedInbox = proposalId
        ? (inboxByProposalId.get(proposalId) ?? []).slice().sort((a, b) => {
            const ta = new Date(
              String(a.created_at ?? a.sent_at ?? a.replied_at ?? 0),
            ).getTime();
            const tb = new Date(
              String(b.created_at ?? b.sent_at ?? b.replied_at ?? 0),
            ).getTime();
            return ta - tb;
          })
        : [];

      const messages: InboxMessage[] = [];
      let latestInboxStatus = "";

      for (let i = 0; i < matchedInbox.length; i += 1) {
        const msg = matchedInbox[i];
        const msgStatus = String(
          msg.status ?? msg.reply_status ?? "",
        ).toUpperCase();
        if (msgStatus) {
          latestInboxStatus = msgStatus;
          status = maxProposalStatus(
            status,
            mapRawStatusToProposalStatus(msgStatus),
          );
        }

        const direction = String(msg.direction ?? msg.sender ?? "").toLowerCase();
        const outboundBody =
          typeof msg.body === "string"
            ? msg.body
            : typeof msg.message === "string"
              ? msg.message
              : typeof msg.content === "string"
                ? msg.content
                : null;
        const replyBody =
          typeof msg.reply_body === "string"
            ? msg.reply_body
            : typeof msg.reply_text === "string"
              ? msg.reply_text
              : typeof msg.reply_message === "string"
                ? msg.reply_message
                : typeof msg.response_body === "string"
                  ? msg.response_body
                  : null;

        if (direction === "inbound" || direction === "brand") {
          const text = replyBody ?? outboundBody;
          if (text) {
            messages.push({
              id: String(msg.id ?? `in-${proposalId}-${i}`),
              sender: "brand",
              authorLabel: `${brandCode}${msgStatus ? ` (${msgStatus})` : ""}`,
              timestamp: formatClock(
                msg.replied_at ?? msg.created_at ?? msg.timestamp,
              ),
              body: text,
            });
          }
          continue;
        }

        if (outboundBody && messages.every((m) => m.sender !== "panitia")) {
          const statusSuffix =
            msgStatus && msgStatus !== "SENT" ? ` · ${msgStatus}` : "";
          messages.push({
            id: String(msg.id ?? `out-${proposalId}-${i}`),
            sender: "panitia",
            authorLabel: `Panitia → ${String(msg.to_email ?? toEmail)}${statusSuffix}`,
            timestamp: formatClock(msg.sent_at ?? msg.created_at ?? p.created_at),
            body: outboundBody,
          });
        }

        if (replyBody) {
          messages.push({
            id: `reply-${String(msg.id ?? `${proposalId}-${i}`)}`,
            sender: "brand",
            authorLabel: `${brandCode}${msgStatus ? ` (${msgStatus})` : " (Balasan Sandbox)"}`,
            timestamp: formatClock(
              msg.replied_at ?? msg.updated_at ?? msg.created_at,
            ),
            body: replyBody,
          });
        }
      }

      if (messages.length === 0 && body && status !== "draft") {
        const suffix = latestInboxStatus ? ` · ${latestInboxStatus}` : "";
        messages.push({
          id: `out-prop-${proposalId || brandCode}`,
          sender: "panitia",
          authorLabel: `Panitia → ${toEmail}${suffix}`,
          timestamp: formatClock(p.sent_at ?? p.created_at),
          body,
        });
      }

      return {
        proposalId,
        brandCode,
        status,
        subject,
        body,
        messages,
      };
    })
    .filter((item): item is HydratedProposalSnapshot => item !== null);
}

async function fetchJsonOrThrow<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    const detail =
      errBody && typeof errBody.detail === "string"
        ? errBody.detail
        : `HTTP ${res.status}`;
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export default function SponsyWorkspace() {
  const [activeStep, setActiveStep] = useState<WorkspaceStepId>("audiens");
  const [activeSummary, setActiveSummary] =
    useState<AudienceSummaryResponse | null>(null);
  const [activeMatch, setActiveMatch] = useState<BrandMatchResponse | null>(
    null,
  );
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [hydratedRunData, setHydratedRunData] =
    useState<LiveAgentRunResponse | null>(null);
  const [hydratedProposals, setHydratedProposals] = useState<
    HydratedProposalSnapshot[] | null
  >(null);
  const [approvedPayload, setApprovedPayload] =
    useState<ApprovedShortlistPayload | null>(null);
  const [isPreviewActive, setIsPreviewActive] = useState(false);
  const [resetCounter, setResetCounter] = useState(0);

  // State Sidebar Riwayat (localStorage)
  const [historyItems, setHistoryItems] = useState<EventHistoryItem[]>([]);
  const [isSidebarExpanded, setIsSidebarExpanded] = useState(true);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [loadingHistoryEventId, setLoadingHistoryEventId] = useState<
    string | null
  >(null);
  const [historyNotice, setHistoryNotice] = useState<{
    kind: "error" | "warn";
    text: string;
  } | null>(null);

  const activeEventIdRef = useRef<string | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const hydrationReqIdRef = useRef(0);

  // Muat riwayat setelah mount di client (menghindari hydration mismatch SSR)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setHistoryItems(loadEventHistory());
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const persistLastStep = useCallback(
    (step: WorkspaceStepId) => {
      const eventId = activeEventIdRef.current;
      if (!eventId || eventId.startsWith("demo-") || isPreviewActive) return;
      setHistoryItems(
        upsertEventHistory({
          eventId,
          lastStep: step,
          bumpUpdatedAt: false,
        }),
      );
    },
    [isPreviewActive],
  );

  const navigateToStep = useCallback(
    (step: WorkspaceStepId) => {
      setActiveStep(step);
      persistLastStep(step);
    },
    [persistLastStep],
  );

  const handlePreviewChange = useCallback((active: boolean) => {
    setIsPreviewActive(active);
  }, []);

  const handleEventReady = useCallback((data: AudienceSummaryResponse) => {
    const isSwitchingEvent =
      Boolean(activeEventIdRef.current) &&
      activeEventIdRef.current !== data.event.id;

    if (isSwitchingEvent) {
      activeRunIdRef.current = null;
      setActiveRunId(null);
      setActiveMatch(null);
      setHydratedRunData(null);
      setHydratedProposals(null);
      setApprovedPayload(null);
    }

    activeEventIdRef.current = data.event.id;
    setIsPreviewActive(false);
    setHistoryNotice(null);
    setActiveSummary(data);

    setHistoryItems(
      upsertEventHistory({
        eventId: data.event.id,
        title: data.event.title,
        city: data.event.city,
        targetFund: data.event.target_fund,
        ...(isSwitchingEvent ? { runId: null, status: "Draft" as const } : {}),
        lastStep: "audiens",
        bumpUpdatedAt: true,
      }),
    );
  }, []);

  const handleRunCreated = useCallback((runId: string) => {
    if (activeRunIdRef.current && activeRunIdRef.current !== runId) {
      setActiveMatch(null);
      setHydratedRunData(null);
      setApprovedPayload(null);
      setHydratedProposals(null);
    }
    activeRunIdRef.current = runId;
    setActiveRunId(runId);

    const eventId = activeEventIdRef.current;
    if (eventId && !eventId.startsWith("demo-") && !runId.startsWith("demo-")) {
      setHistoryItems(
        upsertEventHistory({
          eventId,
          runId,
          status: "HITL",
          lastStep: "agen",
          bumpUpdatedAt: true,
        }),
      );
    }
  }, []);

  const handleApproved = useCallback((payload: ApprovedShortlistPayload) => {
    if (activeRunIdRef.current && activeRunIdRef.current !== payload.runId) {
      setActiveMatch(null);
      setHydratedProposals(null);
    }
    activeRunIdRef.current = payload.runId;
    setActiveRunId(payload.runId);
    if (payload.runId.startsWith("demo-")) {
      setIsPreviewActive(true);
    }
    setApprovedPayload(payload);

    const eventId = activeEventIdRef.current;
    if (
      eventId &&
      !eventId.startsWith("demo-") &&
      !payload.runId.startsWith("demo-")
    ) {
      setHistoryItems(
        upsertEventHistory({
          eventId,
          runId: payload.runId,
          status: "Approved",
          isExclusive: payload.includeExclusivity,
          bumpUpdatedAt: true,
        }),
      );
    }
  }, []);

  const handleMatchReady = useCallback((data: BrandMatchResponse) => {
    setActiveMatch(data);
  }, []);

  const handleNextStep = useCallback(() => {
    const idx = WORKSPACE_STEPS.findIndex((s) => s.id === activeStep);
    const next = WORKSPACE_STEPS[(idx + 1) % WORKSPACE_STEPS.length];
    navigateToStep(next.id);
  }, [activeStep, navigateToStep]);

  const handleResetEvent = useCallback(() => {
    hydrationReqIdRef.current += 1;
    activeEventIdRef.current = null;
    activeRunIdRef.current = null;
    setLoadingHistoryEventId(null);
    setHistoryNotice(null);
    setActiveRunId(null);
    setActiveSummary(null);
    setActiveMatch(null);
    setHydratedRunData(null);
    setHydratedProposals(null);
    setApprovedPayload(null);
    setIsPreviewActive(false);
    setResetCounter((prev) => prev + 1);
    setActiveStep("audiens");
  }, []);

  const handleSelectHistoryItem = useCallback(async (item: EventHistoryItem) => {
    const reqId = ++hydrationReqIdRef.current;
    setLoadingHistoryEventId(item.eventId);
    setHistoryNotice(null);

    const realRunId =
      item.runId && !item.runId.startsWith("demo-") ? item.runId : null;

    try {
      let agentData: LiveAgentRunResponse | null = null;
      let matchData: BrandMatchResponse | null = null;
      let proposalsData: unknown = null;
      let inboxData: unknown = null;
      const warnings: string[] = [];

      if (realRunId) {
        const [agentRes, matchRes, propRes, inboxRes] =
          await Promise.allSettled([
            fetchJsonOrThrow<LiveAgentRunResponse>(
              `${API_BASE_URL}/api/agent/${encodeURIComponent(realRunId)}`,
            ),
            fetchJsonOrThrow<BrandMatchResponse>(
              `${API_BASE_URL}/api/brands/match/${encodeURIComponent(realRunId)}?refresh=false`,
            ),
            fetchJsonOrThrow<unknown>(
              `${API_BASE_URL}/api/proposals?run_id=${encodeURIComponent(realRunId)}`,
            ),
            fetchJsonOrThrow<unknown>(`${API_BASE_URL}/api/proposals/inbox`),
          ]);

        if (reqId !== hydrationReqIdRef.current) return;

        if (agentRes.status === "fulfilled") {
          agentData = agentRes.value;
        } else {
          warnings.push(`detail agen (${realRunId.slice(0, 8)}) gagal dimuat`);
        }

        if (matchRes.status === "fulfilled") {
          matchData = matchRes.value;
        } else {
          warnings.push("snapshot merek & lokasi gagal dimuat");
        }

        if (propRes.status === "fulfilled") {
          proposalsData = propRes.value;
        }
        if (inboxRes.status === "fulfilled") {
          inboxData = inboxRes.value;
        }
      }

      const resolvedExclusive = agentData
        ? resolveExclusivityFlag(agentData)
        : item.isExclusive;

      const summaryData = await fetchJsonOrThrow<AudienceSummaryResponse>(
        `${API_BASE_URL}/api/events/${encodeURIComponent(item.eventId)}/audience-summary?is_exclusive=${resolvedExclusive ? "true" : "false"}`,
      );

      if (reqId !== hydrationReqIdRef.current) return;

      const nextApprovedPayload = agentData
        ? buildApprovedPayloadFromAgentRun(agentData)
        : null;
      const nextHydratedProposals =
        nextApprovedPayload && proposalsData
          ? buildHydratedProposals(proposalsData, inboxData)
          : null;
      const resolvedRunId = agentData
        ? (agentData.run_id ?? agentData.run?.id ?? realRunId)
        : realRunId;
      const resolvedStatus = mapBackendRunStatusToHistoryStatus(
        resolvedRunId,
        agentData?.run?.status ?? agentData?.status,
      );

      activeEventIdRef.current = summaryData.event.id;
      activeRunIdRef.current = resolvedRunId;
      setIsPreviewActive(false);
      setActiveSummary(summaryData);
      setActiveRunId(resolvedRunId);
      setActiveMatch(matchData);
      setHydratedRunData(agentData);
      setApprovedPayload(nextApprovedPayload);
      setHydratedProposals(
        nextHydratedProposals && nextHydratedProposals.length > 0
          ? nextHydratedProposals
          : null,
      );

      // Pastikan tab yang dibuka sesuai data yang berhasil dipulihkan
      const targetStep: WorkspaceStepId =
        item.lastStep === "dokumen" && !nextApprovedPayload
          ? resolvedRunId
            ? "agen"
            : "audiens"
          : (item.lastStep === "agen" || item.lastStep === "merek") &&
              !resolvedRunId
            ? "audiens"
            : item.lastStep;

      setResetCounter((prev) => prev + 1);
      setActiveStep(targetStep);

      // Sinkronkan metadata tanpa mengubah posisi urutan waktu (bumpUpdatedAt: false)
      setHistoryItems(
        upsertEventHistory({
          eventId: summaryData.event.id,
          title: summaryData.event.title,
          city: summaryData.event.city,
          targetFund: summaryData.event.target_fund,
          runId: resolvedRunId,
          status: resolvedStatus,
          isExclusive: resolvedExclusive,
          bumpUpdatedAt: false,
        }),
      );

      if (warnings.length > 0) {
        setHistoryNotice({
          kind: "warn",
          text: `Acara dimuat sebagian: ${warnings.join(", ")}.`,
        });
      }
    } catch (err) {
      if (reqId !== hydrationReqIdRef.current) return;
      setHistoryNotice({
        kind: "error",
        text: `Gagal memuat "${item.title}" dari backend (${err instanceof Error ? err.message : "koneksi terputus"}). Cek apakah server API aktif atau hapus item ini dari riwayat lokal.`,
      });
    } finally {
      if (reqId === hydrationReqIdRef.current) {
        setLoadingHistoryEventId(null);
      }
    }
  }, []);

  const handleDeleteHistoryItem = useCallback(
    (eventId: string) => {
      const next = removeEventHistory(eventId);
      setHistoryItems(next);
      if (activeEventIdRef.current === eventId) {
        handleResetEvent();
      }
    },
    [handleResetEvent],
  );

  function hasStepData(stepId: WorkspaceStepId): boolean {
    if (stepId === "audiens") return Boolean(activeSummary);
    if (stepId === "merek") return Boolean(activeMatch);
    if (stepId === "agen") return Boolean(activeRunId || approvedPayload);
    return Boolean(
      approvedPayload && approvedPayload.approvedCandidates.length > 0,
    );
  }

  const currentStepIndex = WORKSPACE_STEPS.findIndex((s) => s.id === activeStep);
  const nextStep =
    WORKSPACE_STEPS[(currentStepIndex + 1) % WORKSPACE_STEPS.length];
  const renderBrandLogo = (closeMobileOnClick: boolean) => (
    <button
      type="button"
      onClick={() => {
        navigateToStep("audiens");
        if (closeMobileOnClick) setIsMobileSidebarOpen(false);
      }}
      className="flex min-w-0 items-center gap-2 text-left transition hover:opacity-90"
    >
      <img
        src="/logosponsy2_nobg.png"
        alt="Sponsy"
        className="pointer-events-none h-9 w-auto shrink-0 origin-left scale-250 object-contain"
      />
    </button>
  );

  return (
    <div className="flex min-h-screen bg-[#090A0F] text-[#F8FAFC]">
      {/* Desktop Collapsible Left Sidebar */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 border-r border-[#1E2230] transition-[width] duration-200 lg:block ${
          isSidebarExpanded ? "w-[272px]" : "w-[64px]"
        }`}
      >
        <EventHistorySidebar
          items={historyItems}
          activeEventId={activeSummary?.event.id ?? null}
          loadingEventId={loadingHistoryEventId}
          isExpanded={isSidebarExpanded}
          isMobileOpen={false}
          onToggleDesktop={() => setIsSidebarExpanded((prev) => !prev)}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          onNewEvent={handleResetEvent}
          onSelectItem={(item) => void handleSelectHistoryItem(item)}
          onDeleteItem={handleDeleteHistoryItem}
          brandLogo={renderBrandLogo(false)}
          collapsedLogo={
            <img
              src={ICON_LOGO_SRC}
              alt=""
              aria-hidden="true"
              className="h-8 w-8 shrink-0 object-contain"
            />
          }
        />
      </aside>

      {/* Mobile Drawer Sidebar */}
      {isMobileSidebarOpen && (
        <div
          className="fixed inset-0 z-[70] flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Riwayat acara"
        >
          <div
            onClick={() => setIsMobileSidebarOpen(false)}
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
          />
          <aside className="relative z-10 h-full w-[280px] max-w-[85vw] border-r border-[#1E2230] shadow-2xl">
            <EventHistorySidebar
              items={historyItems}
              activeEventId={activeSummary?.event.id ?? null}
              loadingEventId={loadingHistoryEventId}
              isExpanded={true}
              isMobileOpen={true}
              onToggleDesktop={() => setIsSidebarExpanded((prev) => !prev)}
              onCloseMobile={() => setIsMobileSidebarOpen(false)}
              onNewEvent={handleResetEvent}
              onSelectItem={(item) => void handleSelectHistoryItem(item)}
              onDeleteItem={handleDeleteHistoryItem}
              brandLogo={renderBrandLogo(true)}
            />
          </aside>
        </div>
      )}

      {/* Right Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Bar 64px */}
        <header className="sticky top-0 z-50 border-b border-[#1E2230] bg-[#090A0F]/85 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1440px] flex-nowrap items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
            {/* Left: compact di mobile agar pill lega; sm:flex-1 agar pill tetap di tengah pada tablet/desktop */}
            <div className="flex shrink-0 items-center gap-2 sm:flex-1 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                aria-label="Buka riwayat acara"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E2230] bg-[#101218] text-[#CBD5E1] transition hover:border-[#334155] hover:text-[#F8FAFC] lg:hidden"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => navigateToStep("audiens")}
                aria-label="Sponsy — kembali ke 01/ Audiens & Valuasi"
                className="flex shrink-0 items-center transition hover:opacity-90 lg:hidden"
              >
                <img
                  src={ICON_LOGO_SRC}
                  alt="Sponsy"
                  className="h-8 w-8 shrink-0 object-contain"
                />
              </button>
            </div>

            {/* Center Active Event Pill */}
            <div className="flex min-w-0 flex-1 items-center justify-center gap-2 sm:flex-none sm:max-w-[55%]">
              {loadingHistoryEventId ? (
                <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#3B82F6]/40 bg-[#101218] px-2.5 py-1 text-[11px] text-[#93C5FD] sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-xs">
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin sm:h-3.5 sm:w-3.5" />
                  <span className="truncate">Memuat riwayat acara...</span>
                </div>
              ) : activeSummary ? (
                <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#1E2230] bg-[#101218] px-2.5 py-1 text-[11px] text-[#E2E8F0] sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-xs">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-[#C3F55B] shadow-[0_0_8px_rgba(195,245,91,0.9)]"
                  />
                  <span className="truncate font-medium">
                    {activeSummary.event.title}
                  </span>
                  <span className="hidden text-[#475569] sm:inline">·</span>
                  <span className="hidden shrink-0 font-mono text-[11px] font-medium tabular-nums text-[#C3F55B] sm:inline">
                    {formatRupiah(activeSummary.event.target_fund)}
                  </span>
                </div>
              ) : isPreviewActive ? (
                <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#C3F55B]/35 bg-[#101218] px-2.5 py-1 text-[11px] text-[#E2E8F0] sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-xs">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-[#C3F55B] shadow-[0_0_8px_rgba(195,245,91,0.9)]"
                  />
                  <span className="truncate font-medium">
                    {DEMO_EVENT_TITLE}
                  </span>
                  <span className="hidden text-[#475569] sm:inline">·</span>
                  <span className="hidden shrink-0 font-mono text-[11px] font-medium tabular-nums text-[#C3F55B] sm:inline">
                    {formatRupiah(DEMO_EVENT_TARGET_FUND)}
                  </span>
                  <span className="shrink-0 rounded-full bg-[#C3F55B]/15 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider text-[#C3F55B] ring-1 ring-[#C3F55B]/35">
                    DEMO
                  </span>
                </div>
              ) : (
                <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#1E2230] bg-[#101218] px-2.5 py-1 text-[11px] text-[#94A3B8] sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-xs">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#475569]"
                  />
                  <span className="truncate">Belum ada acara aktif</span>
                </div>
              )}

              {activeRunId && (
                <span className="hidden rounded-full border border-[#1E2230] bg-[#101218] px-3 py-1 font-mono text-[11px] text-[#94A3B8] lg:inline-flex">
                  run:{" "}
                  <span className="ml-1 text-[#E2E8F0]">
                    {activeRunId.slice(0, 12)}
                  </span>
                </span>
              )}
            </div>

            {/* Right Controls */}
            <div className="flex shrink-0 items-center justify-end gap-2 sm:flex-1">
              <button
                type="button"
                onClick={handleNextStep}
                title={`Lanjut ke ${nextStep.code} ${nextStep.label}`}
                aria-label={`Lanjut ke ${nextStep.code} ${nextStep.label}`}
                className="sponsy-glow-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#C3F55B] text-[#090A0F] transition hover:scale-105 hover:bg-[#D4F982]"
              >
                <ArrowUpRight className="h-4 w-4" strokeWidth={2.25} />
              </button>
            </div>
          </div>

          {/* Slim Numbered Stepper */}
          <nav
            aria-label="Alur modul Sponsy"
            className="border-t border-[#1E2230]/80"
          >
            <div className="mx-auto flex max-w-[1440px] items-center gap-1 overflow-x-auto px-4 sm:gap-2 sm:px-6">
              {WORKSPACE_STEPS.map((step) => {
                const isActive = step.id === activeStep;
                const filled = hasStepData(step.id);
                return (
                  <button
                    key={step.id}
                    type="button"
                    aria-current={isActive ? "step" : undefined}
                    onClick={() => navigateToStep(step.id)}
                    className={`relative flex shrink-0 items-center gap-1.5 px-3 py-3 text-xs font-medium tracking-tight transition sm:px-3.5 sm:text-[13px] ${
                      isActive
                        ? "text-[#F8FAFC]"
                        : "text-[#94A3B8] hover:text-[#E2E8F0]"
                    }`}
                  >
                    <span
                      className={`font-mono text-xs font-semibold ${
                        isActive ? "text-[#C3F55B]" : "text-[#64748B]"
                      }`}
                    >
                      {step.code}
                    </span>
                    <span>{step.label}</span>
                    {filled && !isActive && (
                      <span
                        aria-label="Data sudah dimuat"
                        className="ml-0.5 h-1.5 w-1.5 rounded-full bg-[#3B82F6]"
                      />
                    )}
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[#C3F55B] shadow-[0_0_10px_rgba(195,245,91,0.8)]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </nav>
        </header>

        {/* Main Content */}
        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6">
          {historyNotice && (
            <div
              role="alert"
              className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                historyNotice.kind === "error"
                  ? "border-[#FB7185]/40 bg-[#FB7185]/10 text-[#FECDD3]"
                  : "border-[#FBBF24]/40 bg-[#FBBF24]/10 text-[#FDE68A]"
              }`}
            >
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{historyNotice.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setHistoryNotice(null)}
                aria-label="Tutup peringatan"
                className="rounded p-0.5 opacity-80 transition hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {activeStep === "audiens" && (
            <AudienceCard
              key={`audience-${resetCounter}`}
              initialData={activeSummary}
              onEventReady={handleEventReady}
              onNextStep={() => navigateToStep("agen")}
              onPreviewChange={handlePreviewChange}
            />
          )}
          <div className={activeStep === "agen" ? "block" : "hidden"}>
            <AgentTraceGate
              key={`agent-${resetCounter}-${activeSummary?.event.id ?? "none"}`}
              eventId={activeSummary?.event.id ?? null}
              runId={activeRunId}
              eventName={activeSummary?.event.title ?? null}
              eventCity={activeSummary?.event.city ?? null}
              targetFund={activeSummary?.event.target_fund ?? null}
              initialRunData={hydratedRunData}
              onRunCreated={handleRunCreated}
              onApproved={handleApproved}
              onNextStep={() => navigateToStep("merek")}
              onPreviewChange={handlePreviewChange}
            />
          </div>
          {activeStep === "merek" && (
            <BrandCompare
              key={`brand-${resetCounter}`}
              runId={activeRunId}
              eventCity={activeSummary?.event.city ?? null}
              eventCategories={activeSummary?.event.target_categories ?? []}
              targetFund={activeSummary?.event.target_fund ?? null}
              venueLat={activeSummary?.event.venue_lat ?? null}
              venueLng={activeSummary?.event.venue_lng ?? null}
              venueName={activeSummary?.event.venue_name ?? null}
              initialData={activeMatch}
              onMatchReady={handleMatchReady}
              onNextStep={() => navigateToStep("dokumen")}
              onPreviewChange={handlePreviewChange}
            />
          )}
          {activeStep === "dokumen" && (
            <ProposalInbox
              key={`inbox-${resetCounter}-${approvedPayload?.approvedAt ?? "init"}`}
              runId={approvedPayload?.runId ?? null}
              eventName={activeSummary?.event.title ?? null}
              eventCity={activeSummary?.event.city ?? null}
              targetFund={activeSummary?.event.target_fund ?? null}
              approvedCandidates={approvedPayload?.approvedCandidates ?? null}
              includeCoupon={approvedPayload?.includeCoupon ?? true}
              includeExclusivity={approvedPayload?.includeExclusivity ?? false}
              initialHydratedProposals={hydratedProposals}
              onPreviewChange={handlePreviewChange}
            />
          )}
        </main>

        {/* Minimal Obsidian Footer */}
        <footer className="border-t border-[#1E2230] bg-[#090A0F]">
          <div className="mx-auto flex max-w-[1440px] flex-col gap-1 px-4 py-4 text-xs text-[#94A3B8] sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <span>
              <strong className="font-semibold text-[#E2E8F0]">Sponsy AI</strong>{" "}
              · Workspace Modular Tim
            </span>
            <span className="font-mono text-[11px] text-[#94A3B8]">
              Data audiens diproses anonim (tanpa PII &amp; gender)
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}