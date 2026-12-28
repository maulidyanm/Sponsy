export type WorkspaceStepId = "audiens" | "merek" | "agen" | "dokumen";
export type HistoryEventStatus = "Draft" | "HITL" | "Approved";

export interface EventHistoryItem {
  eventId: string;
  title: string;
  city: string;
  targetFund: number;
  runId: string | null;
  status: HistoryEventStatus;
  lastStep: WorkspaceStepId;
  isExclusive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HistoryGroup {
  label: string;
  items: EventHistoryItem[];
}

const STORAGE_KEY = "sponsy_workspace_history_v1";
const MAX_HISTORY_ITEMS = 50;

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function isValidItem(value: unknown): value is EventHistoryItem {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.eventId === "string" &&
    v.eventId.length > 0 &&
    typeof v.title === "string" &&
    typeof v.city === "string" &&
    typeof v.targetFund === "number" &&
    (typeof v.runId === "string" || v.runId === null) &&
    (v.status === "Draft" || v.status === "HITL" || v.status === "Approved") &&
    (v.lastStep === "audiens" ||
      v.lastStep === "merek" ||
      v.lastStep === "agen" ||
      v.lastStep === "dokumen") &&
    typeof v.isExclusive === "boolean" &&
    typeof v.createdAt === "string" &&
    typeof v.updatedAt === "string"
  );
}

export function loadEventHistory(): EventHistoryItem[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidItem)
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
      .slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export function saveEventHistory(items: EventHistoryItem[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)),
    );
  } catch {
    // Abaikan jika quota penuh atau mode privat memblokir localStorage
  }
}

export function mapBackendRunStatusToHistoryStatus(
  runId: string | null | undefined,
  runStatus?: string | null,
): HistoryEventStatus {
  if (!runId) return "Draft";
  const normalized = (runStatus || "").toUpperCase();
  if (
    normalized === "APPROVED_DISPATCHING" ||
    normalized === "COMPLETED"
  ) {
    return "Approved";
  }
  return "HITL";
}

export interface UpsertEventHistoryInput {
  eventId: string;
  title?: string;
  city?: string;
  targetFund?: number;
  runId?: string | null;
  status?: HistoryEventStatus;
  lastStep?: WorkspaceStepId;
  isExclusive?: boolean;
  bumpUpdatedAt?: boolean;
}

export function upsertEventHistory(
  input: UpsertEventHistoryInput,
): EventHistoryItem[] {
  // Jangan simpan event/ID simulasi demo ke riwayat browser
  if (!input.eventId || input.eventId.startsWith("demo-")) {
    return loadEventHistory();
  }

  const current = loadEventHistory();
  const existing = current.find((item) => item.eventId === input.eventId);
  const nowIso = new Date().toISOString();
  const shouldBump = input.bumpUpdatedAt !== false;

  const merged: EventHistoryItem = existing
    ? {
        ...existing,
        title: input.title ?? existing.title,
        city: input.city ?? existing.city,
        targetFund: input.targetFund ?? existing.targetFund,
        runId: input.runId !== undefined ? input.runId : existing.runId,
        status: input.status ?? existing.status,
        lastStep: input.lastStep ?? existing.lastStep,
        isExclusive: input.isExclusive ?? existing.isExclusive,
        updatedAt: shouldBump ? nowIso : existing.updatedAt,
      }
    : {
        eventId: input.eventId,
        title: input.title ?? "Acara Tanpa Judul",
        city: input.city ?? "-",
        targetFund: input.targetFund ?? 0,
        runId: input.runId ?? null,
        status: input.status ?? (input.runId ? "HITL" : "Draft"),
        lastStep: input.lastStep ?? "audiens",
        isExclusive: input.isExclusive ?? false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

  const next = [
    merged,
    ...current.filter((item) => item.eventId !== input.eventId),
  ]
    .sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    )
    .slice(0, MAX_HISTORY_ITEMS);

  saveEventHistory(next);
  return next;
}

export function removeEventHistory(eventId: string): EventHistoryItem[] {
  const next = loadEventHistory().filter((item) => item.eventId !== eventId);
  saveEventHistory(next);
  return next;
}

export function groupHistoryByTime(
  items: EventHistoryItem[],
  now: Date = new Date(),
): HistoryGroup[] {
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const msPerDay = 86_400_000;

  const buckets: Record<string, EventHistoryItem[]> = {
    "Hari Ini": [],
    Kemarin: [],
    "7 Hari Terakhir": [],
    "30 Hari Terakhir": [],
    "Lebih Lama": [],
  };

  for (const item of items) {
    const ts = new Date(item.updatedAt).getTime();
    if (ts >= startOfToday) {
      buckets["Hari Ini"].push(item);
    } else if (ts >= startOfToday - msPerDay) {
      buckets["Kemarin"].push(item);
    } else if (ts >= startOfToday - 7 * msPerDay) {
      buckets["7 Hari Terakhir"].push(item);
    } else if (ts >= startOfToday - 30 * msPerDay) {
      buckets["30 Hari Terakhir"].push(item);
    } else {
      buckets["Lebih Lama"].push(item);
    }
  }

  return Object.entries(buckets)
    .filter(([, groupItems]) => groupItems.length > 0)
    .map(([label, groupItems]) => ({ label, items: groupItems }));
}