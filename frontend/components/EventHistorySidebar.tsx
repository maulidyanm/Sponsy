"use client";

import { useMemo, type ReactNode } from "react";
import {
  History,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  groupHistoryByTime,
  type EventHistoryItem,
  type HistoryEventStatus,
} from "@/lib/eventHistory";

export interface EventHistorySidebarProps {
  items: EventHistoryItem[];
  activeEventId: string | null;
  loadingEventId: string | null;
  isExpanded: boolean;
  isMobileOpen: boolean;
  onToggleDesktop: () => void;
  onCloseMobile: () => void;
  onNewEvent: () => void;
  onSelectItem: (item: EventHistoryItem) => void;
  onDeleteItem: (eventId: string) => void;
  brandLogo?: ReactNode;
  collapsedLogo?: ReactNode;
}

function getStatusBadgeClass(status: HistoryEventStatus): string {
  if (status === "Approved") {
    return "bg-[#C3F55B]/15 text-[#C3F55B] ring-1 ring-[#C3F55B]/30";
  }
  if (status === "HITL") {
    return "bg-[#FBBF24]/15 text-[#FBBF24] ring-1 ring-[#FBBF24]/35";
  }
  return "bg-[#1E2230] text-[#CBD5E1]";
}

export default function EventHistorySidebar({
  items,
  activeEventId,
  loadingEventId,
  isExpanded,
  isMobileOpen,
  onToggleDesktop,
  onCloseMobile,
  onNewEvent,
  onSelectItem,
  onDeleteItem,
  brandLogo,
  collapsedLogo,
}: EventHistorySidebarProps) {
  const groups = useMemo(
    () => (items.length === 0 ? [] : groupHistoryByTime(items)),
    [items],
  );

  const renderHistoryContent = (mobileMode: boolean) => (
    <div className="flex h-full flex-col bg-[#0B0D13]">
      {/* Header Sidebar: Logo Sponsy + Tombol Collapse/Tutup */}
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[#1E2230] px-3">
        {mobileMode || isExpanded ? (
          <>
            <div className="flex min-w-0 items-center gap-2 pl-1">
              {brandLogo ?? (
                <>
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB]/20 text-[#C3F55B] ring-1 ring-[#3B82F6]/40">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="truncate text-sm font-bold tracking-tight text-[#F8FAFC]">
                    Sponsy
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={mobileMode ? onCloseMobile : onToggleDesktop}
              aria-label={
                mobileMode ? "Tutup riwayat" : "Ciutkan sidebar riwayat"
              }
              title={mobileMode ? "Tutup" : "Ciutkan sidebar"}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-[#94A3B8] transition hover:border-[#272D40] hover:bg-[#151822] hover:text-[#F8FAFC]"
            >
              {mobileMode ? (
                <X className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onToggleDesktop}
            aria-label="Buka sidebar riwayat"
            title="Buka sidebar"
            className="group relative mx-auto flex h-10 w-10 items-center justify-center rounded-lg text-[#94A3B8] transition hover:bg-[#151822] hover:text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
          >
            {collapsedLogo ? (
              <>
                <span className="pointer-events-none flex h-8 w-8 items-center justify-center transition-opacity duration-150 group-hover:opacity-0 group-focus-visible:opacity-0">
                  {collapsedLogo}
                </span>
                <PanelLeftOpen className="absolute h-4 w-4 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100" />
              </>
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Tombol + Acara Baru */}
      <div
        className={
          mobileMode || isExpanded
            ? "shrink-0 px-3 pt-3 pb-2"
            : "shrink-0 p-3"
        }
      >
        {mobileMode || isExpanded ? (
          <button
            type="button"
            onClick={() => {
              onNewEvent();
              if (mobileMode) onCloseMobile();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-[#272D40] bg-[#151822] px-3.5 py-2.5 text-xs font-semibold text-[#F8FAFC] transition hover:border-[#C3F55B]/55 hover:bg-[#1A1F2E] hover:text-[#C3F55B]"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Acara Baru</span>
          </button>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onNewEvent}
              aria-label="Acara Baru"
              title="Acara Baru"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#272D40] bg-[#151822] text-[#F8FAFC] transition hover:border-[#C3F55B]/55 hover:text-[#C3F55B]"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleDesktop}
              aria-label="Lihat daftar riwayat"
              title={`Riwayat (${items.length})`}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] transition hover:bg-[#151822] hover:text-[#F8FAFC]"
            >
              <History className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Label Riwayat Acara + List Dikelompokkan Berdasarkan Waktu */}
      {(mobileMode || isExpanded) && (
        <>
          <div className="flex shrink-0 items-center gap-2 px-4 pt-2 pb-1.5">
            <History
              className="h-3.5 w-3.5 shrink-0 text-[#C3F55B]"
              aria-hidden="true"
            />
            <span className="truncate text-[11px] font-semibold tracking-tight text-[#CBD5E1]">
              Riwayat Acara
            </span>
            {items.length > 0 && (
              <span className="rounded-full bg-[#151822] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[#94A3B8] ring-1 ring-[#1E2230]">
                {items.length}
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 pb-4">
            {groups.length === 0 ? (
              <div className="mx-1 mt-2 rounded-xl border border-dashed border-[#1E2230] px-3.5 py-6 text-center">
                <p className="text-[11px] font-medium text-[#CBD5E1]">
                  Belum ada riwayat acara
                </p>
                <p className="mt-1 text-[10px] leading-relaxed text-[#64748B]">
                  Acara yang disimpan di Tab 01/ akan otomatis muncul di sini
                  (tersimpan di browser ini).
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {groups.map((group) => (
                  <div key={group.label}>
                    <p className="mb-1.5 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                      {group.label}
                    </p>
                    <div className="flex flex-col gap-1">
                      {group.items.map((item) => {
                        const isActive = item.eventId === activeEventId;
                        const isLoading = item.eventId === loadingEventId;
                        return (
                          <div
                            key={item.eventId}
                            className={`group relative flex items-center rounded-xl border transition ${
                              isActive
                                ? "border-[#3B82F6]/60 bg-[#151A28] shadow-[0_0_16px_-10px_rgba(59,130,246,0.9)]"
                                : "border-transparent bg-transparent hover:border-[#1E2230] hover:bg-[#101218]"
                            }`}
                          >
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => {
                                onSelectItem(item);
                                if (mobileMode) onCloseMobile();
                              }}
                              className="flex min-w-0 flex-1 flex-col items-start px-2.5 py-2 pr-8 text-left disabled:opacity-70"
                            >
                              <div className="flex w-full items-center gap-1.5">
                                {isLoading && (
                                  <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#C3F55B]" />
                                )}
                                <span className="truncate text-xs font-medium text-[#F8FAFC]">
                                  {item.title}
                                </span>
                              </div>
                              <div className="mt-1 flex w-full items-center gap-1.5">
                                <span className="truncate text-[10px] text-[#94A3B8]">
                                  {item.city}
                                </span>
                                <span className="text-[#334155]">·</span>
                                <span
                                  className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9px] font-bold leading-none ${getStatusBadgeClass(item.status)}`}
                                >
                                  {item.status}
                                </span>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => onDeleteItem(item.eventId)}
                              aria-label={`Hapus ${item.title} dari riwayat lokal`}
                              title="Hapus dari riwayat browser (data Supabase tetap aman)"
                              className="absolute right-1.5 flex h-6 w-6 items-center justify-center rounded-md text-[#64748B] opacity-75 transition hover:bg-[#FB7185]/15 hover:text-[#FDA4AF] focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Footer Info Lokal */}
      {(mobileMode || isExpanded) && (
        <div className="shrink-0 border-t border-[#1E2230] px-3.5 py-2.5">
          <p className="font-mono text-[10px] leading-snug text-[#64748B]">
            Riwayat disimpan lokal di profil browser ini. Hapus di sini tidak
            menghapus data Supabase.
          </p>
        </div>
      )}
    </div>
  );

  return renderHistoryContent(isMobileOpen);
}