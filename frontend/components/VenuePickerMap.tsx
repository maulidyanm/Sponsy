"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Loader2, MapPin, Search, X } from "lucide-react";

export interface SelectedSearchResult {
  venueName?: string;
  city?: string;
}

export interface VenuePickerMapProps {
  lat: number | null;
  lng: number | null;
  venueName?: string;
  resetKey?: number;
  onSelectLocation: (lat: number, lng: number) => void;
  onSelectSearchResult?: (place: SelectedSearchResult) => void;
}

interface NominatimAddress {
  city?: string;
  town?: string;
  municipality?: string;
  county?: string;
  city_district?: string;
  state_district?: string;
}

interface NominatimResult {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  address?: NominatimAddress;
}

const DEFAULT_CENTER: [number, number] = [-2.5489, 118.0149];
const DEFAULT_ZOOM = 5;

function createVenueIcon(): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    html: `
      <div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;cursor:grab;">
        <span class="sponsy-venue-pulse" style="position:absolute;width:20px;height:20px;border-radius:999px;border:2px solid #3B82F6;background:rgba(59,130,246,0.22);"></span>
        <span style="position:relative;width:14px;height:14px;border-radius:999px;background:#F8FAFC;border:3px solid #2563EB;box-shadow:0 0 14px rgba(59,130,246,0.95);"></span>
      </div>
    `,
  });
}

function extractCityFromAddress(address?: NominatimAddress): string | undefined {
  const raw =
    address?.city ||
    address?.town ||
    address?.municipality ||
    address?.county ||
    address?.city_district ||
    address?.state_district ||
    "";

  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Rapikan awalan "Kota " / "Kota Administrasi " agar selaras dengan format kolom Kota
  const cleaned = trimmed.replace(/^Kota\s+(Administrasi\s+)?/i, "").trim();
  return cleaned || trimmed;
}

export default function VenuePickerMap({
  lat,
  lng,
  venueName = "Lokasi Venue",
  resetKey = 0,
  onSelectLocation,
  onSelectSearchResult,
}: VenuePickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onSelectRef = useRef(onSelectLocation);
  const initialCoordsRef = useRef<[number, number]>(
    lat !== null && lng !== null ? [lat, lng] : DEFAULT_CENTER,
  );
  const initialZoomRef = useRef<number>(
    lat !== null && lng !== null ? 14 : DEFAULT_ZOOM,
  );
  const lastInternalKeyRef = useRef<string>("");
  const prevCoordKeyRef = useRef<string>(
    lat !== null && lng !== null ? `${lat.toFixed(6)}:${lng.toFixed(6)}` : "",
  );
  const lastResetKeyRef = useRef<number>(resetKey);

  // State pencarian lokasi (OpenStreetMap Nominatim)
  const [searchQuery, setSearchQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    onSelectRef.current = onSelectLocation;
  }, [onSelectLocation]);

  // 1. Inisialisasi peta Leaflet sekali saja (aman untuk React Strict Mode)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: initialCoordsRef.current,
      zoom: initialZoomRef.current,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    map.on("click", (e: L.LeafletMouseEvent) => {
      const roundedLat = Number(e.latlng.lat.toFixed(6));
      const roundedLng = Number(e.latlng.lng.toFixed(6));
      lastInternalKeyRef.current = `${roundedLat.toFixed(6)}:${roundedLng.toFixed(6)}`;
      onSelectRef.current(roundedLat, roundedLng);
    });

    mapRef.current = map;

    // Hitung ulang ukuran tile setelah accordion terbuka
    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 60);

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
      lastInternalKeyRef.current = "";
    };
  }, []);

  // 2. Sinkronkan posisi pin saat lat/lng berubah
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (
      lat === null ||
      lng === null ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng)
    ) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      prevCoordKeyRef.current = "";
      lastInternalKeyRef.current = "";
      return;
    }

    if (!markerRef.current) {
      const marker = L.marker([lat, lng], {
        draggable: true,
        icon: createVenueIcon(),
      }).addTo(map);

      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        const roundedLat = Number(pos.lat.toFixed(6));
        const roundedLng = Number(pos.lng.toFixed(6));
        lastInternalKeyRef.current = `${roundedLat.toFixed(6)}:${roundedLng.toFixed(6)}`;
        onSelectRef.current(roundedLat, roundedLng);
      });

      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([lat, lng]);
    }

    const coordKey = `${lat.toFixed(6)}:${lng.toFixed(6)}`;
    if (
      prevCoordKeyRef.current !== coordKey &&
      lastInternalKeyRef.current !== coordKey
    ) {
      if (prevCoordKeyRef.current === "" || map.getZoom() < 12) {
        map.flyTo([lat, lng], 14, { duration: 0.7 });
      } else {
        map.panTo([lat, lng], { animate: true });
      }
    }
    prevCoordKeyRef.current = coordKey;
  }, [lat, lng]);

  // 3. Reset pencarian & kembalikan peta ke tampilan awal saat tombol Hapus Pin diklik
  useEffect(() => {
    if (lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;

    abortRef.current?.abort();
    setSearchQuery("");
    setResults([]);
    setSearchError(null);
    setIsSearching(false);

    if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
    prevCoordKeyRef.current = "";
    lastInternalKeyRef.current = "";

    mapRef.current?.flyTo(DEFAULT_CENTER, DEFAULT_ZOOM, { duration: 0.6 });
  }, [resetKey]);

  async function handleSearchLocation() {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 3) {
      setSearchError("Ketik minimal 3 karakter nama lokasi atau gedung.");
      setResults([]);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsSearching(true);
    setSearchError(null);

    try {
      const params = new URLSearchParams({
        format: "jsonv2",
        q: trimmed,
        limit: "5",
        countrycodes: "id",
        addressdetails: "1",
        "accept-language": "id",
      });

      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?${params.toString()}`,
        { signal: controller.signal },
      );

      if (!res.ok) {
        throw new Error(`Pencarian gagal (status ${res.status}).`);
      }

      const data = (await res.json()) as NominatimResult[];
      setResults(data);

      if (data.length === 0) {
        setSearchError("Lokasi tidak ditemukan. Coba tambahkan nama kota.");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setResults([]);
      setSearchError(
        err instanceof Error
          ? err.message
          : "Gagal mencari lokasi. Coba lagi sebentar.",
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsSearching(false);
      }
    }
  }

  function handleSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // Cegah tombol Enter men-submit form utama "Simpan & Hitung" di AudienceCard
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      void handleSearchLocation();
    }
  }

  function handlePickResult(item: NominatimResult) {
    const parsedLat = Number(item.lat);
    const parsedLng = Number(item.lon);

    if (
      !Number.isFinite(parsedLat) ||
      !Number.isFinite(parsedLng) ||
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLng < -180 ||
      parsedLng > 180
    ) {
      setSearchError("Koordinat hasil pencarian tidak valid.");
      return;
    }

    const roundedLat = Number(parsedLat.toFixed(6));
    const roundedLng = Number(parsedLng.toFixed(6));
    const shortLabel = (
      item.name?.trim() ||
      item.display_name.split(",")[0] ||
      ""
    ).trim();
    const detectedCity = extractCityFromAddress(item.address);

    lastInternalKeyRef.current = `${roundedLat.toFixed(6)}:${roundedLng.toFixed(6)}`;
    onSelectRef.current(roundedLat, roundedLng);
    onSelectSearchResult?.({
      venueName: shortLabel || undefined,
      city: detectedCity,
    });

    mapRef.current?.flyTo([roundedLat, roundedLng], 16, { duration: 0.7 });

    setSearchQuery(shortLabel);
    setResults([]);
    setSearchError(null);
  }

  function handleClearSearch() {
    abortRef.current?.abort();
    setSearchQuery("");
    setResults([]);
    setSearchError(null);
    setIsSearching(false);
  }

  return (
    <div className="space-y-2">
      {/* Bar pencarian lokasi */}
      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (searchError) setSearchError(null);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Cari nama gedung, kampus, atau area"
            aria-label="Cari lokasi venue di peta"
            className="w-full rounded-lg border border-[#1E2230] bg-[#101218] py-1.5 pl-8 pr-7 text-[11px] text-[#F8FAFC] outline-none transition placeholder:text-[#475569] focus:border-[#3B82F6]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={handleClearSearch}
              aria-label="Hapus pencarian lokasi"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] transition hover:text-[#CBD5E1]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleSearchLocation()}
          disabled={isSearching}
          className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-[#272D40] bg-[#151822] px-2.5 py-1.5 text-[11px] font-medium text-[#60A5FA] transition hover:border-[#3B82F6] hover:bg-[#1E2433] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSearching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            "Cari"
          )}
        </button>
      </div>

      {/* Pesan error / hasil kosong */}
      {searchError && (
        <p role="alert" className="text-[10px] text-[#FDA4AF]">
          {searchError}
        </p>
      )}

      {/* Daftar hasil pencarian (maks. 5 lokasi Indonesia) */}
      {results.length > 0 && (
        <ul
          role="listbox"
          aria-label="Hasil pencarian lokasi"
          className="max-h-40 divide-y divide-[#1E2230] overflow-y-auto rounded-lg border border-[#1E2230] bg-[#101218]"
        >
          {results.map((item) => {
            const primaryTitle =
              item.name?.trim() || item.display_name.split(",")[0];
            const detectedCity = extractCityFromAddress(item.address);
            return (
              <li key={item.place_id}>
                <button
                  type="button"
                  onClick={() => handlePickResult(item)}
                  className="flex w-full items-start gap-2 px-2.5 py-2 text-left transition hover:bg-[#1A1F2E]"
                >
                  <MapPin
                    className="mt-0.5 h-3 w-3 shrink-0 text-[#60A5FA]"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[11px] font-medium text-[#F8FAFC]">
                        {primaryTitle}
                      </span>
                      {detectedCity &&
                        detectedCity.toLowerCase() !==
                          primaryTitle.toLowerCase() && (
                          <span className="shrink-0 rounded bg-[#1E2433] px-1.5 py-0.5 font-mono text-[9px] text-[#93C5FD]">
                            {detectedCity}
                          </span>
                        )}
                    </span>
                    <span className="line-clamp-2 text-[10px] leading-snug text-[#94A3B8]">
                      {item.display_name}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Kanvas peta interaktif */}
      <div
        ref={containerRef}
        className="sponsy-leaflet-map h-[220px] w-full cursor-crosshair rounded-lg border border-[#1E2230]"
        aria-label={`Peta interaktif untuk memilih titik koordinat ${venueName || "venue"}`}
      />
    </div>
  );
}