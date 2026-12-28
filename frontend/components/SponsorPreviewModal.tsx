"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  AlertTriangle,
  FileSpreadsheet,
  MapPin,
  MapPinOff,
  X,
} from "lucide-react";
import type { ParsedSponsorsAttachment } from "./AgentCommandBar";

export interface SponsorPreviewModalProps {
  open: boolean;
  attachment: ParsedSponsorsAttachment | null;
  onClose: () => void;
  onToggleRow: (index: number) => void;
  onToggleAll: (checked: boolean) => void;
}

function formatRupiah(amount: number | null | undefined): string {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return "—";
  }
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function SponsorPreviewModal({
  open,
  attachment,
  onClose,
  onToggleRow,
  onToggleAll,
}: SponsorPreviewModalProps) {
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const sponsors = attachment?.sponsors ?? [];
  const selectedCount = useMemo(
    () => sponsors.filter((s) => s.selected).length,
    [sponsors],
  );
  const allSelected = sponsors.length > 0 && selectedCount === sponsors.length;
  const someSelected = selectedCount > 0 && !allSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open || !attachment) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sponsor-preview-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#272D40] bg-[#101218] shadow-[0_24px_64px_-12px_rgba(0,0,0,0.9)]"
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1E2230] px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C3F55B]/15 text-[#C3F55B] ring-1 ring-[#C3F55B]/30">
              <FileSpreadsheet className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="sponsor-preview-title"
                className="text-sm font-semibold text-[#F8FAFC]"
              >
                Preview Sponsor Tahun Lalu
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8]">
                <span className="truncate font-mono text-[#CBD5E1]">
                  {attachment.file_name}
                </span>
                <span>·</span>
                <span className="font-mono">
                  <span className="font-semibold text-[#C3F55B]">
                    {selectedCount}
                  </span>
                  /{sponsors.length} dipilih
                </span>
                {typeof attachment.skipped_count === "number" &&
                  attachment.skipped_count > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-[#FBBF24]">
                        {attachment.skipped_count} baris dilewati
                      </span>
                    </>
                  )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup preview"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#272D40] bg-[#151822] text-[#94A3B8] transition hover:border-[#475569] hover:text-[#F8FAFC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Peringatan Parser (jika ada) */}
        {attachment.warnings && attachment.warnings.length > 0 && (
          <div className="mx-5 mt-3 rounded-xl border border-[#FBBF24]/35 bg-[#FBBF24]/[0.07] px-3.5 py-2.5 text-[11px] text-[#FDE68A]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
              <div className="space-y-0.5">
                {attachment.warnings.map((warn, idx) => (
                  <p key={`${idx}-${warn}`}>{warn}</p>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Toolbar Checklist */}
        <div className="flex items-center justify-between gap-2 px-5 pt-3 pb-2 text-[11px] text-[#94A3B8]">
          <span>
            Centang merek yang ingin diprioritaskan pada eksekusi agen
            berikutnya.
          </span>
          <button
            type="button"
            onClick={() => onToggleAll(!allSelected)}
            className="shrink-0 font-semibold text-[#C3F55B] transition hover:text-[#D4F982]"
          >
            {allSelected ? "Batalkan semua" : "Pilih semua"}
          </button>
        </div>

        {/* Tabel Preview */}
        <div className="flex-1 overflow-auto border-t border-[#1E2230]">
          {sponsors.length === 0 ? (
            <p className="px-5 py-12 text-center text-xs text-[#94A3B8]">
              Tidak ada baris sponsor valid yang terbaca dari file ini.
            </p>
          ) : (
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[#0B0D13] text-[10px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                <tr className="border-b border-[#1E2230]">
                  <th className="w-10 px-4 py-2.5">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      aria-label="Pilih semua sponsor"
                      checked={allSelected}
                      onChange={(e) => onToggleAll(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#C3F55B]"
                    />
                  </th>
                  <th className="px-3 py-2.5">Nama Brand</th>
                  <th className="px-3 py-2.5">Kategori</th>
                  <th className="px-3 py-2.5">Historis</th>
                  <th className="px-3 py-2.5">Lokasi</th>
                  <th className="px-4 py-2.5">Email PIC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2230]/70">
                {sponsors.map((row, idx) => (
                  <tr
                    key={`${row.name}-${idx}`}
                    onClick={() => onToggleRow(idx)}
                    className={`cursor-pointer transition ${
                      row.selected
                        ? "bg-[#C3F55B]/[0.04] hover:bg-[#C3F55B]/[0.08]"
                        : "opacity-65 hover:bg-[#151822]/70"
                    }`}
                  >
                    <td
                      className="px-4 py-3 align-top"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Pilih ${row.name}`}
                        checked={Boolean(row.selected)}
                        onChange={() => onToggleRow(idx)}
                        className="mt-0.5 h-3.5 w-3.5 accent-[#C3F55B]"
                      />
                    </td>
                    <td className="px-3 py-3 align-top">
                      <p className="font-medium text-[#F8FAFC]">{row.name}</p>
                      {row.notes && (
                        <p className="mt-0.5 line-clamp-2 text-[10px] text-[#94A3B8]">
                          {row.notes}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top text-[11px] text-[#CBD5E1]">
                      {row.category || "—"}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <p className="font-mono text-[11px] tabular-nums text-[#E2E8F0]">
                        {formatRupiah(row.historical_amount)}
                      </p>
                      {row.historical_tier && (
                        <p className="mt-0.5 text-[10px] text-[#94A3B8]">
                          {row.historical_tier}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top text-[11px]">
                      {row.address_hint ? (
                        <span className="inline-flex items-start gap-1 text-[#CBD5E1]">
                          <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-[#60A5FA]" />
                          <span className="line-clamp-2">
                            {row.address_hint}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-[#1E2230] px-1.5 py-0.5 font-mono text-[10px] text-[#94A3B8]">
                          <MapPinOff className="h-2.5 w-2.5" />
                          Tanpa lokasi
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-[10px] text-[#94A3B8]">
                      {row.email_pic || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#1E2230] bg-[#0B0D13] px-5 py-3.5">
          <p className="text-[11px] text-[#94A3B8]">
            Setelah ditutup, tekan tombol{" "}
            <span className="font-mono font-bold text-[#C3F55B]">↑</span> pada
            command bar untuk menjalankan agen.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#C3F55B] px-5 py-2 text-xs font-bold text-[#090A0F] transition hover:bg-[#D4F982]"
          >
            Simpan Pilihan ({selectedCount})
          </button>
        </div>
      </div>
    </div>
  );
}