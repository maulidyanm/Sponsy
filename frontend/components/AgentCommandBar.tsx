"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  X,
} from "lucide-react";

export interface PreviousSponsorItem {
  name: string;
  category?: string | null;
  address_hint?: string | null;
  historical_amount?: number | null;
  historical_tier?: string | null;
  email_pic?: string | null;
  notes?: string | null;
  selected: boolean;
}

export interface ParsedSponsorsAttachment {
  file_name: string;
  total_rows?: number;
  valid_count: number;
  skipped_count?: number;
  warnings?: string[];
  sponsors: PreviousSponsorItem[];
}

export interface AgentCommandBarProps {
  hasRun: boolean;
  isSubmitting: boolean;
  isParsingFile: boolean;
  attachment: ParsedSponsorsAttachment | null;
  onSelectExcel: (file: File) => void;
  onClearAttachment: () => void;
  onOpenPreview: () => void;
  onDownloadTemplate: () => void;
  onSubmit: (text: string) => void;
}

export function AgentCommandBar({
  hasRun,
  isSubmitting,
  isParsingFile,
  attachment,
  onSelectExcel,
  onClearAttachment,
  onOpenPreview,
  onDownloadTemplate,
  onSubmit,
}: AgentCommandBarProps) {
  const [text, setText] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const menuWrapperRef = useRef<HTMLDivElement | null>(null);

  const selectedCount = useMemo(
    () => (attachment ? attachment.sponsors.filter((s) => s.selected).length : 0),
    [attachment],
  );

  const busy = isSubmitting || isParsingFile;
  const canSubmit = !busy && (text.trim().length > 0 || selectedCount > 0);

  // Tutup popover tombol "+" saat klik di luar atau tekan Escape
  useEffect(() => {
    if (!menuOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        menuWrapperRef.current &&
        !menuWrapperRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  // Auto-resize textarea hingga maksimal ~3 baris
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [text]);

  function handleTriggerSubmit() {
    if (!canSubmit) return;
    const payload = text.trim();
    onSubmit(payload);
    setText("");
    setMenuOpen(false);
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset supaya file yang sama tetap memicu onChange kalau dipilih ulang
    event.target.value = "";
    if (!file) return;
    setMenuOpen(false);
    onSelectExcel(file);
  }

  return (
    <div className="sticky bottom-4 z-30 mt-2">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-2">
        {/* Chip Lampiran Excel jika ada */}
        {attachment && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#272D40] bg-[#101218]/95 px-3.5 py-2 shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={onOpenPreview}
              className="flex min-w-0 items-center gap-2 text-left transition hover:opacity-85"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#C3F55B]/15 text-[#C3F55B] ring-1 ring-[#C3F55B]/30">
                <FileSpreadsheet className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[#F8FAFC]">
                  {attachment.file_name}
                </p>
                <p className="font-mono text-[10px] text-[#94A3B8]">
                  <span className="text-[#C3F55B]">{selectedCount}</span> dari{" "}
                  {attachment.sponsors.length} sponsor dipilih · klik untuk cek
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenPreview}
                className="rounded-full border border-[#272D40] bg-[#151822] px-2.5 py-1 text-[10px] font-semibold text-[#E2E8F0] transition hover:border-[#3B82F6] hover:text-white"
              >
                Preview
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onClearAttachment}
                aria-label="Hapus lampiran Excel"
                className="flex h-6 w-6 items-center justify-center rounded-full text-[#94A3B8] transition hover:bg-[#1E2230] hover:text-[#FB7185] disabled:opacity-45"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Kapsul Command Bar: [ + ] · kotak teks · [ ↑ ] */}
        <div className="flex items-end gap-2 rounded-[26px] border border-[#272D40] bg-[#0B0D13]/95 p-2 shadow-[0_12px_36px_-12px_rgba(0,0,0,0.85)] backdrop-blur-md transition focus-within:border-[#3B82F6]/80">
          {/* Hidden input file Excel/CSV */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            className="hidden"
          />

          {/* Tombol "+" + Popover */}
          <div ref={menuWrapperRef} className="relative shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Lampiran sponsor tahun lalu"
              aria-expanded={menuOpen}
              className={`flex h-9 w-9 items-center justify-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
                menuOpen
                  ? "border-[#C3F55B]/70 bg-[#C3F55B]/15 text-[#C3F55B]"
                  : "border-[#272D40] bg-[#151822] text-[#CBD5E1] hover:border-[#475569] hover:text-[#F8FAFC]"
              }`}
            >
              {isParsingFile ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#C3F55B]" />
              ) : (
                <Plus
                  className={`h-4 w-4 transition-transform ${
                    menuOpen ? "rotate-45" : ""
                  }`}
                />
              )}
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute bottom-12 left-0 w-64 rounded-2xl border border-[#272D40] bg-[#101218] p-1.5 shadow-[0_16px_40px_-10px_rgba(0,0,0,0.9)]"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition hover:bg-[#151822]"
                >
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#C3F55B]" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#F8FAFC]">
                      Upload Excel / CSV
                    </p>
                    <p className="text-[10px] text-[#94A3B8]">
                      Import daftar sponsor tahun lalu
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onDownloadTemplate();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition hover:bg-[#151822]"
                >
                  <Download className="h-4 w-4 shrink-0 text-[#60A5FA]" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#F8FAFC]">
                      Unduh Template (.xlsx)
                    </p>
                    <p className="text-[10px] text-[#94A3B8]">
                      Format kolom siap isi
                    </p>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Input Teks */}
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleTriggerSubmit();
              }
            }}
            placeholder={
              hasRun
                ? "Minta revisi agen (mis. tanpa otomotif, budget >= 4 jt, radius 10 km)..."
                : "Tulis instruksi awal atau lampirkan Excel sponsor lama lewat tombol +"
            }
            className="max-h-24 min-h-[36px] flex-1 resize-none bg-transparent py-2 text-xs leading-relaxed text-[#F8FAFC] outline-none placeholder:text-[#64748B] disabled:opacity-50"
          />

          {/* Tombol Kirim "↑" */}
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleTriggerSubmit}
            aria-label={hasRun ? "Jalankan revisi agen" : "Jalankan agen"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#C3F55B] text-[#090A0F] transition hover:bg-[#D4F982] disabled:cursor-not-allowed disabled:bg-[#1E2230] disabled:text-[#64748B]"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}