"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { ProposalStatus } from "@/components/AgentTraceGate";

export type InboxStatus = "UNREAD" | "OPENED" | "ACCEPTED" | "DECLINED";

export interface InboxItem {
  proposal_id: string;
  brand_id: string;
  brand_name: string;
  sandbox_email: string;
  tier_name: string;
  package_price: number;
  proposal_status: ProposalStatus;
  inbox_status: InboxStatus;
  discount_offer: string;
  coupon_code: string;
  estimated_claims: number;
  redeemed_count: number;
  proposal_pdf_url: string;
  mou_pdf_url: string;
  response_note?: string | null;
  dispatched_at?: string | null;
  responded_at?: string | null;
  event_id?: string | null;
  run_id?: string | null;
}

interface RedemptionLog {
  id: string;
  coupon_code: string;
  brand_name: string;
  quantity: number;
  redeemed_at: string;
  note?: string;
}

export interface ProposalInboxProps {
  /** URL backend FastAPI (default NEXT_PUBLIC_API_URL atau localhost:8000) */
  apiBaseUrl?: string;
  /** Event ID aktif dari Modul 01 */
  eventId?: string | null;
  /** Run ID live dari Modul 03 */
  runId?: string | null;
  /** Nama acara & target dana dari Modul 01 */
  eventTitle?: string | null;
  targetFund?: number | null;
  /** Opsional: data hasil fetch sebelumnya dari SponsyWorkspace */
  initialItems?: InboxItem[] | null;
  /** Dipanggil saat data live (non-pratinjau) berhasil dimuat / diperbarui */
  onInboxReady?: (items: InboxItem[]) => void;
}

const DEFAULT_API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

const INBOX_STATUS_META: Record<
  InboxStatus,
  { label: string; className: string }
> = {
  UNREAD: {
    label: "UNREAD",
    className: "bg-slate-100 text-slate-700 border-slate-200",
  },
  OPENED: {
    label: "OPENED",
    className: "bg-sky-100 text-sky-800 border-sky-200",
  },
  ACCEPTED: {
    label: "ACCEPTED",
    className: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  DECLINED: {
    label: "DECLINED",
    className: "bg-rose-100 text-rose-800 border-rose-200",
  },
};

const PROPOSAL_STATUS_STYLE: Record<ProposalStatus, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  DISPATCHED: "bg-sky-100 text-sky-800",
  ACCEPTED: "bg-emerald-100 text-emerald-800",
  DECLINED: "bg-rose-100 text-rose-800",
};

const FILTER_OPTIONS: readonly ("ALL" | InboxStatus)[] = [
  "ALL",
  "UNREAD",
  "OPENED",
  "ACCEPTED",
  "DECLINED",
];

// Data pratinjau lokal selaras dengan angka Modul 01–03
// Total semua paket: Rp25.642.500 (102,6% dari target Rp25.000.000)
const DEMO_INBOX_ITEMS: InboxItem[] = [
  {
    proposal_id: "uuid-prop-3",
    brand_id: "uuid-brand-3",
    brand_name: "Temu Rasa Kuliner (Sintetis)",
    sandbox_email: "partnership+temurasa@sponsy.sandbox",
    tier_name: "Title Partner",
    package_price: 10_192_500,
    proposal_status: "ACCEPTED",
    inbox_status: "ACCEPTED",
    discount_offer: "Voucher paket berdua Rp25.000 khusus pemegang e-ticket",
    coupon_code: "SPONSY-TEMURASA-25",
    estimated_claims: 180,
    redeemed_count: 64,
    proposal_pdf_url: "",
    mou_pdf_url: "",
    response_note: "Siap lanjut tanda tangan MoU & pengiriman materi booth utama.",
    dispatched_at: "2026-12-23T00:12:00Z",
    responded_at: "2026-12-23T00:18:00Z",
  },
  {
    proposal_id: "uuid-prop-1",
    brand_id: "uuid-brand-1",
    brand_name: "Kopi Senja Nusantara (Sintetis)",
    sandbox_email: "brand+kopisenja@sponsy.sandbox",
    tier_name: "Activation Partner",
    package_price: 5_300_000,
    proposal_status: "ACCEPTED",
    inbox_status: "ACCEPTED",
    discount_offer: "Diskon 20% khusus pemegang e-ticket (min. Rp30.000)",
    coupon_code: "SPONSY-SENJA-20",
    estimated_claims: 100,
    redeemed_count: 42,
    proposal_pdf_url: "",
    mou_pdf_url: "",
    response_note: "Setuju dengan paket eksklusivitas kedai kopi & banner e-ticket.",
    dispatched_at: "2026-12-23T00:12:00Z",
    responded_at: "2026-12-23T00:19:30Z",
  },
  {
    proposal_id: "uuid-prop-2",
    brand_id: "uuid-brand-2",
    brand_name: "Kopi Rindu Kala (Sintetis)",
    sandbox_email: "collab+kopirindu@sponsy.sandbox",
    tier_name: "Activation Partner",
    package_price: 5_300_000,
    proposal_status: "DECLINED",
    inbox_status: "DECLINED",
    discount_offer: "Beli 1 gratis 1 minuman dingin sebelum pukul 19.00 WIB",
    coupon_code: "SPONSY-RINDU-B1G1",
    estimated_claims: 100,
    redeemed_count: 0,
    proposal_pdf_url: "",
    mou_pdf_url: "",
    response_note:
      "Ditolak karena kuota eksklusivitas sub-kategori kedai kopi sudah terpenuhi.",
    dispatched_at: "2026-12-23T00:12:00Z",
    responded_at: "2026-12-23T00:20:00Z",
  },
  {
    proposal_id: "uuid-prop-4",
    brand_id: "uuid-brand-4",
    brand_name: "Surya Denim Lokal (Sintetis)",
    sandbox_email: "promo+suryadenim@sponsy.sandbox",
    tier_name: "Community Supporter",
    package_price: 2_425_000,
    proposal_status: "DISPATCHED",
    inbox_status: "OPENED",
    discount_offer: "Potongan 15% merchandise kolaborasi festival",
    coupon_code: "SPONSY-SURYA-15",
    estimated_claims: 50,
    redeemed_count: 0,
    proposal_pdf_url: "",
    mou_pdf_url: "",
    dispatched_at: "2026-12-23T00:12:00Z",
  },
  {
    proposal_id: "uuid-prop-5",
    brand_id: "uuid-brand-5",
    brand_name: "KilasPay Dompet Digital (Sintetis)",
    sandbox_email: "marketing+kilaspay@sponsy.sandbox",
    tier_name: "Community Supporter",
    package_price: 2_425_000,
    proposal_status: "DISPATCHED",
    inbox_status: "UNREAD",
    discount_offer: "Cashback 10% pembayaran QRIS di tenant resmi",
    coupon_code: "SPONSY-KILAS-10",
    estimated_claims: 50,
    redeemed_count: 0,
    proposal_pdf_url: "",
    mou_pdf_url: "",
    dispatched_at: "2026-12-23T00:12:00Z",
  },
];

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatPercent(value: number): string {
  return `${new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 1,
  }).format(value)}%`;
}

function normalizeInboxItem(raw: Record<string, unknown>): InboxItem {
  const proposalStatusRaw = String(raw.proposal_status ?? raw.status ?? "DISPATCHED").toUpperCase();
  const proposalStatus: ProposalStatus =
    proposalStatusRaw === "DRAFT" ||
    proposalStatusRaw === "ACCEPTED" ||
    proposalStatusRaw === "DECLINED"
      ? proposalStatusRaw
      : "DISPATCHED";

  const inboxStatusRaw = String(raw.inbox_status ?? raw.status ?? "UNREAD").toUpperCase();
  const inboxStatus: InboxStatus =
    inboxStatusRaw === "OPENED" ||
    inboxStatusRaw === "ACCEPTED" ||
    inboxStatusRaw === "DECLINED"
      ? inboxStatusRaw
      : "UNREAD";

  return {
    proposal_id: String(raw.proposal_id ?? raw.id ?? ""),
    brand_id: String(raw.brand_id ?? ""),
    brand_name: String(raw.brand_name ?? "Sponsor Tanpa Nama"),
    sandbox_email: String(raw.sandbox_email ?? "-"),
    tier_name: String(raw.tier_name ?? "-"),
    package_price:
      typeof raw.package_price === "number" ? raw.package_price : 0,
    proposal_status: proposalStatus,
    inbox_status: inboxStatus,
    discount_offer: String(raw.discount_offer ?? "-"),
    coupon_code: String(raw.coupon_code ?? ""),
    estimated_claims:
      typeof raw.estimated_claims === "number" ? raw.estimated_claims : 0,
    redeemed_count:
      typeof raw.redeemed_count === "number" ? raw.redeemed_count : 0,
    proposal_pdf_url:
      typeof raw.proposal_pdf_url === "string" ? raw.proposal_pdf_url : "",
    mou_pdf_url: typeof raw.mou_pdf_url === "string" ? raw.mou_pdf_url : "",
    response_note:
      typeof raw.response_note === "string" ? raw.response_note : null,
    dispatched_at:
      typeof raw.dispatched_at === "string" ? raw.dispatched_at : null,
    responded_at:
      typeof raw.responded_at === "string" ? raw.responded_at : null,
    event_id: typeof raw.event_id === "string" ? raw.event_id : null,
    run_id: typeof raw.run_id === "string" ? raw.run_id : null,
  };
}

function normalizeInboxList(payload: unknown): InboxItem[] {
  let list: unknown[] = [];
  if (Array.isArray(payload)) {
    list = payload;
  } else if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.items)) list = obj.items;
    else if (Array.isArray(obj.inbox)) list = obj.inbox;
    else if (Array.isArray(obj.entries)) list = obj.entries;
    else if (Array.isArray(obj.data)) list = obj.data;
  }

  return list
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object",
    )
    .map(normalizeInboxItem)
    .filter((item) => item.proposal_id.length > 0);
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

export default function ProposalInbox({
  apiBaseUrl = DEFAULT_API_BASE,
  eventId = null,
  runId = null,
  eventTitle = null,
  targetFund = null,
  initialItems = null,
  onInboxReady,
}: ProposalInboxProps) {
  const baseUrl = apiBaseUrl.replace(/\/$/, "");
  const hasLiveContext = Boolean(runId && !runId.startsWith("demo-"));

  const [inboxItems, setInboxItems] = useState<InboxItem[] | null>(
    initialItems,
  );
  const [isPreview, setIsPreview] = useState(false);

  const [statusFilter, setStatusFilter] = useState<"ALL" | InboxStatus>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [responseDrafts, setResponseDrafts] = useState<Record<string, string>>(
    {},
  );

  // State Simulator Redeem Kupon
  const [couponInput, setCouponInput] = useState("");
  const [redeemQty, setRedeemQty] = useState("5");
  const [redemptionLogs, setRedemptionLogs] = useState<RedemptionLog[]>([]);

  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const isAutoLoading = Boolean(
    hasLiveContext && !inboxItems && !isPreview && !errorMsg,
  );

  // Muat otomatis dari /api/inbox hanya saat runId live dari Modul 03 tersedia
  useEffect(() => {
    if (!hasLiveContext || initialItems || isPreview) return;
    let cancelled = false;

    async function loadInbox() {
      try {
        const res = await fetch(`${baseUrl}/api/inbox`);
        if (!res.ok) throw new Error(await parseApiError(res));
        const raw = (await res.json()) as unknown;
        const normalized = normalizeInboxList(raw);
        if (!cancelled) {
          setIsPreview(false);
          setInboxItems(normalized);
          setErrorMsg(null);
          onInboxReady?.(normalized);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Gagal memuat daftar penawaran dari /api/inbox.",
          );
        }
      }
    }

    void loadInbox();
    return () => {
      cancelled = true;
    };
  }, [baseUrl, hasLiveContext, initialItems, isPreview, onInboxReady]);

  const scopedItems = useMemo(() => {
    const items = inboxItems ?? [];
    if (isPreview) return items;
    if (runId) {
      const matchedRun = items.filter((item) => !item.run_id || item.run_id === runId);
      if (matchedRun.length > 0) return matchedRun;
    }
    if (eventId) {
      const matchedEvent = items.filter(
        (item) => !item.event_id || item.event_id === eventId,
      );
      if (matchedEvent.length > 0) return matchedEvent;
    }
    return items;
  }, [eventId, inboxItems, isPreview, runId]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedItems.filter((item) => {
      if (statusFilter !== "ALL" && item.inbox_status !== statusFilter) {
        return false;
      }
      if (q) {
        const haystack =
          `${item.brand_name} ${item.tier_name} ${item.coupon_code} ${item.sandbox_email}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [scopedItems, searchQuery, statusFilter]);

  const statusCounts = useMemo(() => {
    const counts: Record<InboxStatus, number> = {
      UNREAD: 0,
      OPENED: 0,
      ACCEPTED: 0,
      DECLINED: 0,
    };
    for (const item of scopedItems) {
      counts[item.inbox_status] += 1;
    }
    return counts;
  }, [scopedItems]);

  const acceptedItems = useMemo(
    () => scopedItems.filter((item) => item.proposal_status === "ACCEPTED"),
    [scopedItems],
  );

  const acceptedFunding = useMemo(
    () => acceptedItems.reduce((sum, item) => sum + item.package_price, 0),
    [acceptedItems],
  );

  const totalEstimatedClaims = useMemo(
    () => acceptedItems.reduce((sum, item) => sum + item.estimated_claims, 0),
    [acceptedItems],
  );

  const totalRedeemedClaims = useMemo(
    () => acceptedItems.reduce((sum, item) => sum + item.redeemed_count, 0),
    [acceptedItems],
  );

  const averageActualCpa =
    totalRedeemedClaims > 0
      ? Math.round(acceptedFunding / totalRedeemedClaims)
      : null;

  const effectiveTargetFund = targetFund ?? 25_000_000;
  const dealCoveragePct =
    effectiveTargetFund > 0
      ? Math.round((acceptedFunding / effectiveTargetFund) * 1000) / 10
      : 0;
  const claimProgressPct =
    totalEstimatedClaims > 0
      ? Math.round((totalRedeemedClaims / totalEstimatedClaims) * 1000) / 10
      : 0;

  async function handleRefreshLive() {
    setErrorMsg(null);
    setStatusMsg(null);
    setIsLoadingLive(true);
    try {
      const res = await fetch(`${baseUrl}/api/inbox`);
      if (!res.ok) throw new Error(await parseApiError(res));
      const raw = (await res.json()) as unknown;
      const normalized = normalizeInboxList(raw);
      setIsPreview(false);
      setInboxItems(normalized);
      setStatusMsg(`Berhasil memuat ${normalized.length} item dari /api/inbox.`);
      onInboxReady?.(normalized);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal terhubung ke endpoint /api/inbox (pastikan backend Modul 04 aktif).",
      );
    } finally {
      setIsLoadingLive(false);
    }
  }

  function handleOpenPreview() {
    setErrorMsg(null);
    setIsPreview(true);
    setInboxItems(DEMO_INBOX_ITEMS);
    setStatusFilter("ALL");
    setSearchQuery("");
    setCouponInput("SPONSY-SENJA-20");
    setRedeemQty("5");
    setRedemptionLogs([
      {
        id: "redeem-init-1",
        coupon_code: "SPONSY-TEMURASA-25",
        brand_name: "Temu Rasa Kuliner (Sintetis)",
        quantity: 64,
        redeemed_at: "2026-12-23 00:18",
        note: "Snapshot klaim awal (simulasi)",
      },
      {
        id: "redeem-init-2",
        coupon_code: "SPONSY-SENJA-20",
        brand_name: "Kopi Senja Nusantara (Sintetis)",
        quantity: 42,
        redeemed_at: "2026-12-23 00:19",
        note: "Snapshot klaim awal (simulasi)",
      },
    ]);
    setStatusMsg(
      "Menampilkan 5 penawaran sintetis di Mock Sponsor Inbox (simulasi lokal, belum terhubung ke backend Anggota 4).",
    );
  }

  function handleMarkOpened(proposalId: string) {
    setInboxItems((prev) => {
      if (!prev) return prev;
      return prev.map((item) =>
        item.proposal_id === proposalId && item.inbox_status === "UNREAD"
          ? { ...item, inbox_status: "OPENED" }
          : item,
      );
    });
    setStatusMsg(
      isPreview
        ? "Status pesan simulasi diubah menjadi OPENED."
        : "Ditandai OPENED di tampilan lokal (menunggu dukungan endpoint status baca backend).",
    );
  }

  async function handleRespond(
    proposalId: string,
    decision: "ACCEPTED" | "DECLINED",
  ) {
    const note = (responseDrafts[proposalId] ?? "").trim();
    setErrorMsg(null);
    setStatusMsg(null);
    setRespondingId(proposalId);

    if (isPreview) {
      setInboxItems((prev) => {
        if (!prev) return prev;
        return prev.map((item) =>
          item.proposal_id === proposalId
            ? {
                ...item,
                inbox_status: decision,
                proposal_status: decision,
                response_note:
                  note ||
                  (decision === "ACCEPTED"
                    ? "Tawaran diterima oleh sponsor (simulasi lokal)."
                    : "Tawaran ditolak oleh sponsor (simulasi lokal)."),
                responded_at: new Date().toISOString(),
              }
            : item,
        );
      });
      setStatusMsg(
        `Simulasi respons berhasil: proposal ${proposalId} berubah ke ${decision}.`,
      );
      setRespondingId(null);
      return;
    }

    try {
      const res = await fetch(
        `${baseUrl}/api/inbox/${encodeURIComponent(proposalId)}/respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: decision,
            note: note || undefined,
          }),
        },
      );
      if (!res.ok) throw new Error(await parseApiError(res));

      const nextList = (inboxItems ?? []).map((item) =>
        item.proposal_id === proposalId
          ? {
              ...item,
              inbox_status: decision,
              proposal_status: decision,
              response_note: note || item.response_note,
              responded_at: new Date().toISOString(),
            }
          : item,
      );
      setInboxItems(nextList);
      onInboxReady?.(nextList);
      setStatusMsg(`Respons ${decision} berhasil dikirim ke backend.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memanggil endpoint /api/inbox/{proposal_id}/respond.",
      );
    } finally {
      setRespondingId(null);
    }
  }

  async function handleRedeemSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const code = couponInput.trim().toUpperCase();
    const qty = Number(redeemQty);

    if (!code) {
      setErrorMsg("Masukkan kode kupon yang ingin ditukarkan.");
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      setErrorMsg("Jumlah klaim kupon harus berupa bilangan bulat lebih dari 0.");
      return;
    }

    const matchedItem = (inboxItems ?? []).find(
      (item) => item.coupon_code.toUpperCase() === code,
    );

    if (isPreview) {
      if (!matchedItem) {
        setErrorMsg(`Kode kupon "${code}" tidak ditemukan di data pratinjau.`);
        return;
      }
      if (matchedItem.proposal_status !== "ACCEPTED") {
        setErrorMsg(
          `Kupon "${code}" belum aktif karena proposal ${matchedItem.brand_name} masih berstatus ${matchedItem.proposal_status}.`,
        );
        return;
      }

      setInboxItems((prev) => {
        if (!prev) return prev;
        return prev.map((item) =>
          item.proposal_id === matchedItem.proposal_id
            ? { ...item, redeemed_count: item.redeemed_count + qty }
            : item,
        );
      });
      setRedemptionLogs((prev) => [
        {
          id: `redeem-${Date.now()}`,
          coupon_code: code,
          brand_name: matchedItem.brand_name,
          quantity: qty,
          redeemed_at: new Date().toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          note: "Simulasi lokal",
        },
        ...prev,
      ]);
      setStatusMsg(
        `+${qty} klaim dicatat untuk ${code} (${matchedItem.brand_name}). Tracking CPA aktual diperbarui.`,
      );
      return;
    }

    setIsRedeeming(true);
    try {
      const res = await fetch(`${baseUrl}/api/coupons/redeem`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          coupon_code: code,
          quantity: qty,
        }),
      });
      if (!res.ok) throw new Error(await parseApiError(res));
      const body = (await res.json()) as Record<string, unknown>;
      const updatedCount =
        typeof body.redeemed_count === "number"
          ? body.redeemed_count
          : typeof body.total_redeemed === "number"
            ? body.total_redeemed
            : null;

      if (matchedItem) {
        const nextList = (inboxItems ?? []).map((item) =>
          item.proposal_id === matchedItem.proposal_id
            ? {
                ...item,
                redeemed_count:
                  updatedCount !== null
                    ? updatedCount
                    : item.redeemed_count + qty,
              }
            : item,
        );
        setInboxItems(nextList);
        onInboxReady?.(nextList);
      }

      setRedemptionLogs((prev) => [
        {
          id: `redeem-${Date.now()}`,
          coupon_code: code,
          brand_name: matchedItem?.brand_name ?? code,
          quantity: qty,
          redeemed_at: new Date().toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          note: "Backend live",
        },
        ...prev,
      ]);
      setStatusMsg(`Penukaran +${qty} kupon "${code}" tercatat di backend.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memanggil endpoint /api/coupons/redeem.",
      );
    } finally {
      setIsRedeeming(false);
    }
  }

  return (
    <section className="w-full rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-sm sm:p-6">
      {/* Header Modul */}
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Proposal, Inbox &amp; Kupon ROI
            </h2>
            {isPreview && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                Mode Pratinjau
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Pantau proposal PDF &amp; MoU terkirim, simulasikan balasan sponsor
            di Mock Inbox, dan lacak penukaran kupon untuk menghitung CPA aktual.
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
            disabled={isLoadingLive}
            className="rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoadingLive ? "Memuat..." : "Muat Inbox Live"}
          </button>
        </div>
      </div>

      {/* Info Konteks Singkat */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span>
            Acara:{" "}
            <strong className="text-slate-900">
              {eventTitle ?? "Festival Musik Indie Semarang (Pratinjau)"}
            </strong>
          </span>
          <span className="font-mono text-[11px]">
            run_id: {runId ?? "belum dijalankan"}
          </span>
        </div>
        <span className="text-[11px] text-slate-500">
          Bucket Storage: <code className="font-mono">sponsy-documents</code>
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
          Memuat penawaran dari <code className="font-mono text-xs">/api/inbox</code>...
        </div>
      )}

      {/* Empty State */}
      {!inboxItems && !isAutoLoading && (
        <div className="mt-5 rounded-xl border border-dashed border-slate-300 p-6 text-center">
          <p className="text-sm font-medium text-slate-800">
            Belum ada penawaran yang dimuat di Mock Sponsor Inbox.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Klik <strong>Lihat Pratinjau Demo</strong> untuk menguji alur
            terima/tolak proposal serta simulator redeem kupon tanpa menunggu
            backend Modul 04.
          </p>
        </div>
      )}

      {/* Konten Utama */}
      {inboxItems && (
        <div className="mt-5 space-y-6">
          {/* KPI Ringkas ROI */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Penawaran di Inbox
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {scopedItems.length}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {statusCounts.ACCEPTED} diterima · {statusCounts.DECLINED}{" "}
                ditolak
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Dana Disetujui (Deal)
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-emerald-700 sm:text-xl">
                {formatRupiah(acceptedFunding)}
              </p>
              <p className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                {formatPercent(dealCoveragePct)} dari target dana
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Kupon Ditukarkan
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-sky-700">
                {totalRedeemedClaims.toLocaleString("id-ID")}
                <span className="text-xs font-normal text-slate-500">
                  {" "}
                  / {totalEstimatedClaims.toLocaleString("id-ID")}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                {formatPercent(claimProgressPct)} dari estimasi klaim
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">
                Rata-Rata CPA Aktual
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-900 sm:text-xl">
                {averageActualCpa !== null ? formatRupiah(averageActualCpa) : "-"}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Dana deal ÷ total klaim
              </p>
            </div>
          </div>

          {/* Simulator Penukaran Kupon & Tracking ROI */}
          <div className="rounded-2xl border border-sky-200 bg-sky-50/40 p-4 sm:p-5">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Simulator Redeem Kupon &amp; Tracking ROI
                </h3>
                <p className="text-xs text-slate-600">
                  Hanya kupon milik sponsor berstatus{" "}
                  <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] text-emerald-800">
                    ACCEPTED
                  </code>{" "}
                  yang dapat ditukarkan.
                </p>
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                POST /api/coupons/redeem
              </span>
            </div>

            <form
              onSubmit={handleRedeemSubmit}
              className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end"
            >
              <div className="sm:col-span-6">
                <label
                  htmlFor="coupon-code-input"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Kode Kupon
                </label>
                <input
                  id="coupon-code-input"
                  type="text"
                  list="active-coupons-list"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  placeholder="Contoh: SPONSY-SENJA-20"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm uppercase text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
                />
                <datalist id="active-coupons-list">
                  {acceptedItems.map((item) => (
                    <option key={item.coupon_code} value={item.coupon_code}>
                      {item.brand_name}
                    </option>
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="coupon-qty-input"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Jumlah Klaim
                </label>
                <input
                  id="coupon-qty-input"
                  type="number"
                  min={1}
                  step={1}
                  value={redeemQty}
                  onChange={(e) => setRedeemQty(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm tabular-nums text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
                />
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={isRedeeming}
                  className="w-full rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isRedeeming ? "Memproses..." : "Redeem Kupon"}
                </button>
              </div>
            </form>

            {acceptedItems.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500">Pilih cepat:</span>
                {acceptedItems.map((item) => (
                  <button
                    key={item.coupon_code}
                    type="button"
                    onClick={() => setCouponInput(item.coupon_code)}
                    className="rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 font-mono font-medium text-emerald-800 transition hover:bg-emerald-50"
                  >
                    {item.coupon_code}
                  </button>
                ))}
              </div>
            )}

            {redemptionLogs.length > 0 && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Riwayat Klaim Terbaru
                </p>
                <ul className="mt-1.5 divide-y divide-slate-100 text-xs">
                  {redemptionLogs.slice(0, 5).map((log) => (
                    <li
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                    >
                      <span>
                        <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800">
                          {log.coupon_code}
                        </code>{" "}
                        <span className="text-slate-600">{log.brand_name}</span>
                      </span>
                      <span className="tabular-nums text-slate-700">
                        <strong className="font-semibold text-emerald-700">
                          +{log.quantity}
                        </strong>{" "}
                        · {log.redeemed_at}
                        {log.note ? ` (${log.note})` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Filter & Pencarian Mock Inbox */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {FILTER_OPTIONS.map((option) => {
                const count =
                  option === "ALL" ? scopedItems.length : statusCounts[option];
                const active = statusFilter === option;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(option)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "border-sky-600 bg-sky-600 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:border-sky-400"
                    }`}
                  >
                    {option === "ALL" ? "Semua" : option} ({count})
                  </button>
                );
              })}
            </div>

            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari merek, email, atau kode kupon..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 sm:w-64"
            />
          </div>

          {/* Daftar Kartu Proposal / Inbox */}
          {filteredItems.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">
              Tidak ada penawaran yang cocok dengan filter saat ini.
            </p>
          ) : (
            <div className="space-y-4">
              {filteredItems.map((item) => {
                const inboxMeta = INBOX_STATUS_META[item.inbox_status];
                const isFinal =
                  item.proposal_status === "ACCEPTED" ||
                  item.proposal_status === "DECLINED";
                const claimPct =
                  item.estimated_claims > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (item.redeemed_count / item.estimated_claims) * 1000,
                        ) / 10,
                      )
                    : 0;
                const brandCpa =
                  item.redeemed_count > 0
                    ? Math.round(item.package_price / item.redeemed_count)
                    : null;

                return (
                  <article
                    key={item.proposal_id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-semibold text-slate-900">
                            {item.brand_name}
                          </h4>
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${inboxMeta.className}`}
                          >
                            Inbox: {inboxMeta.label}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${PROPOSAL_STATUS_STYLE[item.proposal_status]}`}
                          >
                            Proposal: {item.proposal_status}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {item.tier_name} ·{" "}
                          <span className="font-mono text-[11px]">
                            {item.sandbox_email}
                          </span>
                        </p>
                      </div>

                      <div className="shrink-0 text-left sm:text-right">
                        <p className="text-base font-bold tabular-nums text-slate-900">
                          {formatRupiah(item.package_price)}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {item.coupon_code || "Tanpa kupon"}
                        </p>
                      </div>
                    </div>

                    <p className="mt-2.5 text-xs text-slate-700">
                      Penawaran aktivasi:{" "}
                      <strong className="font-medium text-slate-900">
                        {item.discount_offer}
                      </strong>
                    </p>

                    {/* Dokumen PDF & MoU */}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      {item.proposal_pdf_url ? (
                        <a
                          href={item.proposal_pdf_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1 font-medium text-sky-700 transition hover:bg-sky-100"
                        >
                          Buka PDF Proposal
                        </a>
                      ) : (
                        <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-slate-500">
                          PDF Proposal (simulasi lokal)
                        </span>
                      )}

                      {item.mou_pdf_url ? (
                        <a
                          href={item.mou_pdf_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1 font-medium text-sky-700 transition hover:bg-sky-100"
                        >
                          Buka PDF MoU
                        </a>
                      ) : (
                        <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-slate-500">
                          PDF MoU (simulasi lokal)
                        </span>
                      )}

                      {item.inbox_status === "UNREAD" && (
                        <button
                          type="button"
                          onClick={() => handleMarkOpened(item.proposal_id)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-medium text-slate-700 transition hover:bg-slate-100"
                        >
                          Tandai Dibuka
                        </button>
                      )}
                    </div>

                    {/* Progres Kupon untuk Sponsor ACCEPTED */}
                    {item.proposal_status === "ACCEPTED" && (
                      <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
                        <div className="mb-1 flex flex-wrap justify-between gap-2 text-xs">
                          <span className="font-medium text-emerald-900">
                            Realisasi Kupon:{" "}
                            <strong className="tabular-nums">
                              {item.redeemed_count} / {item.estimated_claims}
                            </strong>{" "}
                            klaim ({formatPercent(claimPct)})
                          </span>
                          <span className="tabular-nums text-emerald-800">
                            CPA aktual:{" "}
                            <strong>
                              {brandCpa !== null ? formatRupiah(brandCpa) : "-"}
                            </strong>
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-white ring-1 ring-emerald-100">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all"
                            style={{ width: `${claimPct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Balasan final atau Form Simulasi Balasan Sponsor */}
                    {isFinal ? (
                      <div className="mt-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">
                          Catatan respons sponsor:
                        </span>{" "}
                        {item.response_note || "Tidak ada catatan tambahan."}
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-col gap-2.5 border-t border-slate-100 pt-3 sm:flex-row sm:items-center">
                        <input
                          type="text"
                          aria-label={`Catatan balasan sponsor untuk ${item.brand_name}`}
                          value={responseDrafts[item.proposal_id] ?? ""}
                          onChange={(e) =>
                            setResponseDrafts((prev) => ({
                              ...prev,
                              [item.proposal_id]: e.target.value,
                            }))
                          }
                          placeholder="Catatan balasan sponsor (opsional)..."
                          className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={respondingId === item.proposal_id}
                            onClick={() =>
                              void handleRespond(item.proposal_id, "DECLINED")
                            }
                            className="rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                          >
                            Tolak
                          </button>
                          <button
                            type="button"
                            disabled={respondingId === item.proposal_id}
                            onClick={() =>
                              void handleRespond(item.proposal_id, "ACCEPTED")
                            }
                            className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {respondingId === item.proposal_id
                              ? "Menyimpan..."
                              : "Terima Tawaran"}
                          </button>
                        </div>
                      </div>
                    )}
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