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

type StepId = "audiens" | "merek" | "agen" | "dokumen";

interface WorkspaceStep {
  id: StepId;
  code: string;
  label: string;
  shortDesc: string;
  ready: boolean;
  ownerHint?: string;
  integrationNote?: string;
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
    ready: false,
    ownerHint: "UI: Kamu · Backend: Anggota 4 · 04_documents_and_inbox.sql",
    integrationNote:
      "Slot komponen ProposalInbox.tsx untuk endpoint /api/inbox, /api/inbox/{id}/respond, dan /api/coupons/redeem.",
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
  const [resetCounter, setResetCounter] = useState(0);

  const handleEventReady = useCallback((data: AudienceSummaryResponse) => {
    setActiveSummary(data);
    setActiveRun((prev) => {
      if (prev && prev.event_id !== data.event.id) {
        setActiveMatch(null);
        return null;
      }
      return prev;
    });
  }, []);

  const handleRunReady = useCallback((data: AgentRunResponse) => {
    setActiveRun(data);
    setActiveMatch((prev) =>
      prev && prev.run_id !== data.run_id ? null : prev,
    );
  }, []);

  const handleMatchReady = useCallback((data: BrandMatchResponse) => {
    setActiveMatch(data);
  }, []);

  function handleResetEvent() {
    setActiveSummary(null);
    setActiveRun(null);
    setActiveMatch(null);
    setResetCounter((prev) => prev + 1);
    setActiveStep("audiens");
  }

  const currentStep =
    WORKSPACE_STEPS.find((step) => step.id === activeStep) ??
    WORKSPACE_STEPS[0];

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
          <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 sm:p-8">
            <div className="max-w-2xl">
              <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
                {currentStep.ownerHint ?? "Slot integrasi"}
              </span>
              <h2 className="mt-3 text-lg font-semibold tracking-tight text-slate-900">
                {currentStep.label}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {currentStep.integrationNote}
              </p>

              {/* Ringkasan konteks yang akan diteruskan ke modul ini */}
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Konteks Acara &amp; Run yang Tersedia
                </p>
                {activeSummary ? (
                  <dl className="mt-2.5 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-slate-500">Event ID</dt>
                      <dd className="break-all font-mono text-xs text-slate-800">
                        {activeSummary.event.id}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Run ID</dt>
                      <dd className="break-all font-mono text-xs text-slate-800">
                        {activeRun?.run_id ?? "Belum dijalankan"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">
                        Kota &amp; Kapasitas
                      </dt>
                      <dd className="font-medium text-slate-800">
                        {activeSummary.event.city} ·{" "}
                        {activeSummary.audience_summary.total_attendees.toLocaleString(
                          "id-ID",
                        )}{" "}
                        profil
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Target Kategori</dt>
                      <dd className="font-medium text-slate-800">
                        {activeSummary.event.target_categories.join(", ") || "-"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Target Dana</dt>
                      <dd className="font-medium tabular-nums text-slate-800">
                        {formatRupiah(activeSummary.event.target_fund)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-1.5 text-sm text-slate-600">
                    Belum ada acara tersimpan di backend. Simpan misi acara di
                    langkah <strong>01 Audiens &amp; Valuasi</strong> terlebih
                    dahulu agar{" "}
                    <code className="rounded bg-slate-200 px-1 py-0.5 font-mono text-xs">
                      event_id
                    </code>{" "}
                    otomatis diteruskan ke modul ini.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setActiveStep("audiens")}
                className="mt-5 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700"
              >
                Kembali ke 01 Audiens &amp; Valuasi
              </button>
            </div>
          </section>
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