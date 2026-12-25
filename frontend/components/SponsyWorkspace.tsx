"use client";

import { useCallback, useRef, useState } from "react";
import { ArrowUpRight, Plus, TrendingUp } from "lucide-react";
import AudienceCard, {
  type AudienceSummaryResponse,
} from "@/components/AudienceCard";
import BrandCompare, {
  type BrandMatchResponse,
} from "@/components/BrandCompare";
import AgentTraceGate, {
  type ApprovedShortlistPayload,
} from "@/components/AgentTraceGate";
import ProposalInbox from "@/components/ProposalInbox";

type StepId = "audiens" | "merek" | "agen" | "dokumen";

interface WorkspaceStep {
  id: StepId;
  code: string;
  label: string;
}

const WORKSPACE_STEPS: readonly WorkspaceStep[] = [
  { id: "audiens", code: "01/", label: "Audiens & Valuasi" },
  { id: "merek", code: "02/", label: "Merek & Lokasi" },
  { id: "agen", code: "03/", label: "Agen AI & Approval" },
  { id: "dokumen", code: "04/", label: "Proposal & Inbox" },
];

const DEMO_EVENT_TITLE = "Festival Musik Indie Semarang";
const DEMO_EVENT_TARGET_FUND = 25_000_000;

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export default function SponsyWorkspace() {
  const [activeStep, setActiveStep] = useState<StepId>("audiens");
  const [activeSummary, setActiveSummary] =
    useState<AudienceSummaryResponse | null>(null);
  const [activeMatch, setActiveMatch] = useState<BrandMatchResponse | null>(
    null,
  );
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [approvedPayload, setApprovedPayload] =
    useState<ApprovedShortlistPayload | null>(null);
  const [isPreviewActive, setIsPreviewActive] = useState(false);
  const [resetCounter, setResetCounter] = useState(0);

  const activeEventIdRef = useRef<string | null>(null);
  const activeRunIdRef = useRef<string | null>(null);

  const handlePreviewChange = useCallback((active: boolean) => {
    setIsPreviewActive(active);
  }, []);

  const handleEventReady = useCallback((data: AudienceSummaryResponse) => {
    if (
      activeEventIdRef.current &&
      activeEventIdRef.current !== data.event.id
    ) {
      activeRunIdRef.current = null;
      setActiveRunId(null);
      setActiveMatch(null);
      setApprovedPayload(null);
    }
    activeEventIdRef.current = data.event.id;
    setIsPreviewActive(false);
    setActiveSummary(data);
  }, []);

  const handleRunCreated = useCallback((runId: string) => {
    if (activeRunIdRef.current && activeRunIdRef.current !== runId) {
      setActiveMatch(null);
      setApprovedPayload(null);
    }
    activeRunIdRef.current = runId;
    setActiveRunId(runId);
  }, []);

  const handleApproved = useCallback((payload: ApprovedShortlistPayload) => {
    if (activeRunIdRef.current && activeRunIdRef.current !== payload.runId) {
      setActiveMatch(null);
    }
    activeRunIdRef.current = payload.runId;
    setActiveRunId(payload.runId);
    if (payload.runId.startsWith("demo-")) {
      setIsPreviewActive(true);
    }
    setApprovedPayload(payload);
  }, []);

  const handleMatchReady = useCallback((data: BrandMatchResponse) => {
    setActiveMatch(data);
  }, []);

  const handleNextStep = useCallback(() => {
    setActiveStep((prev) => {
      const idx = WORKSPACE_STEPS.findIndex((s) => s.id === prev);
      const next = WORKSPACE_STEPS[(idx + 1) % WORKSPACE_STEPS.length];
      return next.id;
    });
  }, []);

  function handleResetEvent() {
    activeEventIdRef.current = null;
    activeRunIdRef.current = null;
    setActiveRunId(null);
    setActiveSummary(null);
    setActiveMatch(null);
    setApprovedPayload(null);
    setIsPreviewActive(false);
    setResetCounter((prev) => prev + 1);
    setActiveStep("audiens");
  }

  function hasStepData(stepId: StepId): boolean {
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

  return (
    <div className="flex min-h-screen flex-col bg-[#090A0F] text-[#F8FAFC]">
      {/* Sticky Top Bar 64px */}
      <header className="sticky top-0 z-50 border-b border-[#1E2230] bg-[#090A0F]/85 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Brand Mark */}
          <button
            type="button"
            onClick={() => setActiveStep("audiens")}
            className="flex items-center gap-2 text-left transition hover:opacity-90"
          >
            <TrendingUp
              className="h-5 w-5 text-[#C3F55B]"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <span className="text-[19px] font-bold tracking-tight text-[#F8FAFC]">
              Sponsy
            </span>
            <span className="rounded bg-[#2563EB]/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[#60A5FA] ring-1 ring-[#3B82F6]/30">
              AI
            </span>
          </button>

          {/* Center Active Event Pill */}
          <div className="order-3 flex w-full flex-wrap items-center justify-center gap-2 sm:order-2 sm:w-auto">
            {activeSummary ? (
              <div className="inline-flex max-w-full items-center gap-2 rounded-full border border-[#1E2230] bg-[#101218] px-3.5 py-1.5 text-xs text-[#E2E8F0]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full bg-[#C3F55B] shadow-[0_0_8px_rgba(195,245,91,0.9)]"
                />
                <span className="truncate font-medium">
                  {activeSummary.event.title}
                </span>
                <span className="text-[#475569]">·</span>
                <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[#C3F55B]">
                  {formatRupiah(activeSummary.event.target_fund)}
                </span>
              </div>
            ) : isPreviewActive ? (
              <div className="inline-flex max-w-full items-center gap-2 rounded-full border border-[#C3F55B]/35 bg-[#101218] px-3.5 py-1.5 text-xs text-[#E2E8F0]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full bg-[#C3F55B] shadow-[0_0_8px_rgba(195,245,91,0.9)]"
                />
                <span className="truncate font-medium">{DEMO_EVENT_TITLE}</span>
                <span className="text-[#475569]">·</span>
                <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[#C3F55B]">
                  {formatRupiah(DEMO_EVENT_TARGET_FUND)}
                </span>
                <span className="shrink-0 rounded-full bg-[#C3F55B]/15 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider text-[#C3F55B] ring-1 ring-[#C3F55B]/35">
                  DEMO
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 rounded-full border border-[#1E2230] bg-[#101218] px-3.5 py-1.5 text-xs text-[#94A3B8]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[#475569]"
                />
                <span>Belum ada acara aktif</span>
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
          <div className="order-2 flex items-center gap-2 sm:order-3">
            <button
              type="button"
              onClick={handleResetEvent}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#272D40] bg-[#101218] px-3.5 py-1.5 text-xs font-medium text-[#E2E8F0] transition hover:border-[#475569] hover:bg-[#151822]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Acara Baru</span>
            </button>

            <button
              type="button"
              onClick={handleNextStep}
              title={`Lanjut ke ${nextStep.code} ${nextStep.label}`}
              aria-label={`Lanjut ke ${nextStep.code} ${nextStep.label}`}
              className="sponsy-glow-btn flex h-8 w-8 items-center justify-center rounded-full bg-[#C3F55B] text-[#090A0F] transition hover:scale-105 hover:bg-[#D4F982]"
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
                  onClick={() => setActiveStep(step.id)}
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
        {activeStep === "audiens" && (
          <AudienceCard
            key={`audience-${resetCounter}`}
            initialData={activeSummary}
            onEventReady={handleEventReady}
            onNextStep={() => setActiveStep("merek")}
            onPreviewChange={handlePreviewChange}
          />
        )}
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
            onNextStep={() => setActiveStep("agen")}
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
            onRunCreated={handleRunCreated}
            onApproved={handleApproved}
            onNextStep={() => setActiveStep("dokumen")}
            onPreviewChange={handlePreviewChange}
          />
        </div>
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
            Data audiens diproses anonim (tanpa PII & gender)
          </span>
        </div>
      </footer>
    </div>
  );
}