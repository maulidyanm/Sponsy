"use client";

import { useCallback, useState } from "react";
import AudienceCard, {
  type AudienceSummaryResponse,
} from "@/components/AudienceCard";
import BrandCompare, {
  type BrandMatchResponse,
} from "@/components/BrandCompare";
import AgentTraceGate, {
  type AgentRunResponse,
} from "@/components/AgentTraceGate";
import ProposalInbox, { type InboxItem } from "@/components/ProposalInbox";

type StepId = "audiens" | "merek" | "agen" | "dokumen";

interface WorkspaceStep {
  id: StepId;
  code: string;
  label: string;
  shortDesc: string;
  ready: boolean;
}

const WORKSPACE_STEPS: readonly WorkspaceStep[] = [
  {
    id: "audiens",
    code: "01",
    label: "Audiens & Valuasi",
    shortDesc: "Input misi, CSV anonim, profil & tier harga",
    ready: true,
  },
  {
    id: "merek",
    code: "02",
    label: "Merek & Lokasi",
    shortDesc: "Direktori sponsor & perbandingan fit_score",
    ready: true,
  },
  {
    id: "agen",
    code: "03",
    label: "Agen AI & Approval",
    shortDesc: "Orkestrasi agen, trace & Approval Gate",
    ready: true,
  },
  {
    id: "dokumen",
    code: "04",
    label: "Proposal & Inbox",
    shortDesc: "Generator PDF, inbox sponsor & kupon",
    ready: true,
  },
];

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
  const [activeRun, setActiveRun] = useState<AgentRunResponse | null>(null);
  const [activeMatch, setActiveMatch] = useState<BrandMatchResponse | null>(
    null,
  );
  const [activeInbox, setActiveInbox] = useState<InboxItem[] | null>(null);
  const [resetCounter, setResetCounter] = useState(0);

  const handleEventReady = useCallback((data: AudienceSummaryResponse) => {
    setActiveSummary(data);
    setActiveRun((prev) => {
      if (prev && prev.event_id !== data.event.id) {
        setActiveMatch(null);
        setActiveInbox(null);
        return null;
      }
      return prev;
    });
  }, []);

  const handleRunReady = useCallback((data: AgentRunResponse) => {
    setActiveRun(data);
    setActiveMatch((prev) => {
      if (prev && prev.run_id !== data.run_id) {
        setActiveInbox(null);
        return null;
      }
      return prev;
    });
  }, []);

  const handleMatchReady = useCallback((data: BrandMatchResponse) => {
    setActiveMatch(data);
  }, []);

  const handleInboxReady = useCallback((items: InboxItem[]) => {
    setActiveInbox(items);
  }, []);

  function handleResetEvent() {
    setActiveSummary(null);
    setActiveRun(null);
    setActiveMatch(null);
    setActiveInbox(null);
    setResetCounter((prev) => prev + 1);
    setActiveStep("audiens");
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Header Global */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <div
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-sm font-bold text-white shadow-xs"
            >
              S
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight tracking-tight text-slate-900">
                Sponsy
              </h1>
              <p className="text-xs text-slate-500">
                Workspace Perencanaan &amp; Valuasi Sponsorship
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeSummary ? (
              <>
                <div className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">
                  Acara aktif:{" "}
                  <strong className="font-semibold">
                    {activeSummary.event.title}
                  </strong>{" "}
                  · {formatRupiah(activeSummary.event.target_fund)}
                </div>
                {activeRun && (
                  <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 font-mono text-[11px] font-medium text-sky-800">
                    run: {activeRun.run_id}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleResetEvent}
                  className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                >
                  Acara Baru
                </button>
              </>
            ) : (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                Belum ada acara aktif
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Konten Utama */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
        {/* Navigasi Langkah / Modul */}
        <nav
          aria-label="Alur modul Sponsy"
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
        >
          {WORKSPACE_STEPS.map((step) => {
            const isActive = step.id === activeStep;
            return (
              <button
                key={step.id}
                type="button"
                aria-current={isActive ? "step" : undefined}
                onClick={() => setActiveStep(step.id)}
                className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition ${
                  isActive
                    ? "border-sky-600 bg-white shadow-xs ring-2 ring-sky-100"
                    : "border-slate-200 bg-white/80 hover:border-slate-300 hover:bg-white"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                      isActive
                        ? "bg-sky-600 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {step.code}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      step.ready
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {step.ready ? "Siap" : "Antrean UI"}
                  </span>
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-900">
                  {step.label}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{step.shortDesc}</p>
              </button>
            );
          })}
        </nav>

        {/* Area Modul Aktif */}
        {activeStep === "audiens" ? (
          <AudienceCard
            key={`audience-${resetCounter}`}
            initialData={activeSummary}
            onEventReady={handleEventReady}
          />
        ) : activeStep === "merek" ? (
          <BrandCompare
            key={`brand-${resetCounter}`}
            runId={activeRun?.run_id ?? null}
            eventCity={activeSummary?.event.city ?? null}
            eventCategories={activeSummary?.event.target_categories ?? []}
            targetFund={activeSummary?.event.target_fund ?? null}
            initialData={activeMatch}
            onMatchReady={handleMatchReady}
          />
        ) : activeStep === "agen" ? (
          <AgentTraceGate
            key={`agent-${resetCounter}`}
            eventId={activeSummary?.event.id ?? null}
            eventTitle={activeSummary?.event.title ?? null}
            targetFund={activeSummary?.event.target_fund ?? null}
            initialRunData={activeRun}
            onRunReady={handleRunReady}
          />
        ) : (
          <ProposalInbox
            key={`inbox-${resetCounter}`}
            eventId={activeSummary?.event.id ?? null}
            runId={activeRun?.run_id ?? null}
            eventTitle={activeSummary?.event.title ?? null}
            targetFund={activeSummary?.event.target_fund ?? null}
            initialItems={activeInbox}
            onInboxReady={handleInboxReady}
          />
        )}
      </main>

      {/* Footer Minimal */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>Sponsy · Workspace Modular Tim</span>
          <span>Data audiens diproses anonim (tanpa PII).</span>
        </div>
      </footer>
    </div>
  );
}