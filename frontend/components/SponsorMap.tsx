"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapBrandPoint {
  id: string;
  brand_code: string;
  name: string;
  category: string;
  sub_category: string;
  lat: number | null;
  lng: number | null;
  distance_km: number | null;
  budget_min: number;
  budget_max: number;
  fit_score: number;
  has_conflict: boolean;
  osm_verified: boolean;
  is_previous_sponsor?: boolean;
  has_location?: boolean;
}

export interface MapConflictGroup {
  sub_category: string;
  brand_ids: string[];
}

export interface SponsorMapProps {
  centerLat: number;
  centerLng: number;
  venueName: string;
  activeRadiusMeters: 5000 | 10000;
  brands: MapBrandPoint[];
  conflictGroups: MapConflictGroup[];
  selectedIds: string[];
  focusedBrandId: string | null;
  onSelectBrand: (brandId: string) => void;
}

function hasValidCoord(
  brand: MapBrandPoint | undefined,
): brand is MapBrandPoint & { lat: number; lng: number } {
  if (!brand || brand.has_location === false) return false;
  return (
    typeof brand.lat === "number" &&
    Number.isFinite(brand.lat) &&
    typeof brand.lng === "number" &&
    Number.isFinite(brand.lng)
  );
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&" + "amp;",
  "<": "&" + "lt;",
  ">": "&" + "gt;",
  '"': "&" + "quot;",
  "'": "&" + "#39;",
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

function formatBudgetShort(min: number, max: number): string {
  const fmt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
  return `Rp${fmt.format(min / 1_000_000)}–${fmt.format(max / 1_000_000)} jt`;
}

function formatDistance(km: number | null | undefined): string {
  if (typeof km !== "number" || !Number.isFinite(km)) return "—";
  return `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(km)} km`;
}

function formatScore(score: number): string {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(score);
}

export default function SponsorMap({
  centerLat,
  centerLng,
  venueName,
  activeRadiusMeters,
  brands,
  conflictGroups,
  selectedIds,
  focusedBrandId,
  onSelectBrand,
}: SponsorMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const staticLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const markerMapRef = useRef(new Map<string, L.Marker>());
  const initialCenterRef = useRef<[number, number]>([centerLat, centerLng]);
  const prevViewKeyRef = useRef<string>("");

  const mappedCount = brands.filter(hasValidCoord).length;
  const unmappedCount = brands.length - mappedCount;
  const unmappedPrevCount = brands.filter(
    (b) => !hasValidCoord(b) && b.is_previous_sponsor,
  ).length;

  // 1. Inisialisasi peta Leaflet sekali saja (aman untuk React Strict Mode)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: initialCenterRef.current,
      zoom: 13,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    staticLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const markerMap = markerMapRef.current;

    return () => {
      markerMap.clear();
      map.remove();
      mapRef.current = null;
      staticLayerRef.current = null;
      markersLayerRef.current = null;
      prevViewKeyRef.current = "";
    };
  }, []);

  // 2. Render ulang radius ring, garis konflik, venue, & pin kandidat
  useEffect(() => {
    const map = mapRef.current;
    const staticLayer = staticLayerRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !staticLayer || !markersLayer) return;

    staticLayer.clearLayers();
    markersLayer.clearLayers();
    markerMapRef.current.clear();

    const is10kmActive = activeRadiusMeters === 10000;

    // Cincin luar 10 km (Replan) — dashed Amber
    const outerCircle = L.circle([centerLat, centerLng], {
      radius: 10000,
      color: "#FBBF24",
      weight: is10kmActive ? 1.75 : 1.25,
      opacity: is10kmActive ? 0.85 : 0.35,
      dashArray: "6 6",
      fillColor: "#FBBF24",
      fillOpacity: is10kmActive ? 0.04 : 0.01,
      interactive: false,
    }).addTo(staticLayer);

    // Cincin dalam 5 km — solid Electric Cobalt
    const innerCircle = L.circle([centerLat, centerLng], {
      radius: 5000,
      color: "#3B82F6",
      weight: !is10kmActive ? 2 : 1.5,
      opacity: !is10kmActive ? 0.95 : 0.6,
      fillColor: "#2563EB",
      fillOpacity: !is10kmActive ? 0.09 : 0.05,
      interactive: false,
    }).addTo(staticLayer);

    // Label kecil pada batas utara cincin radius
    L.marker([centerLat + 0.045, centerLng + 0.013], {
      interactive: false,
      icon: L.divIcon({
        className: "",
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        html: `<span style="display:inline-block;transform:translate(-50%,-50%);padding:2px 7px;border-radius:999px;background:rgba(16,18,24,0.92);border:1px solid rgba(59,130,246,0.65);color:#93C5FD;font-family:var(--font-geist-mono),monospace;font-size:10px;font-weight:600;white-space:nowrap;">5 km</span>`,
      }),
    }).addTo(staticLayer);

    L.marker([centerLat + 0.089, centerLng + 0.02], {
      interactive: false,
      icon: L.divIcon({
        className: "",
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        html: `<span style="display:inline-block;transform:translate(-50%,-50%);padding:2px 7px;border-radius:999px;background:rgba(16,18,24,0.92);border:1px solid rgba(251,191,36,${is10kmActive ? "0.7" : "0.35"});color:#FBBF24;opacity:${is10kmActive ? "1" : "0.55"};font-family:var(--font-geist-mono),monospace;font-size:10px;font-weight:600;white-space:nowrap;">10 km (Replan)</span>`,
      }),
    }).addTo(staticLayer);

    // Garis penghubung konflik per grup (warna beda per sub_category, tanpa badge menumpuk)
    const CONFLICT_COLORS = ["#FB7185", "#F97316", "#A78BFA", "#F472B6", "#2DD4BF"];
    const brandById = new Map(brands.map((b) => [b.id, b]));
    const formatSubLabel = (raw: string) =>
      (raw || "kompetitor")
        .split("_")
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");

    conflictGroups.forEach((group, groupIdx) => {
      const members = group.brand_ids
        .map((id) => brandById.get(id))
        .filter(hasValidCoord);
      if (members.length < 2) return;

      const lineColor = CONFLICT_COLORS[groupIdx % CONFLICT_COLORS.length];
      const subLabel = escapeHtml(formatSubLabel(group.sub_category));
      const focusedMember = members.find((m) => m.id === focusedBrandId);

      if (focusedMember) {
        // Mode fokus: tarik garis langsung dari brand yang diklik ke SEMUA lawannya di grup
        for (const rival of members) {
          if (rival.id === focusedMember.id) continue;
          L.polyline(
            [
              [focusedMember.lat, focusedMember.lng],
              [rival.lat, rival.lng],
            ],
            {
              color: lineColor,
              weight: 2.25,
              opacity: 0.95,
              dashArray: "6 5",
              interactive: false,
            },
          ).addTo(staticLayer);

          const midLat = (focusedMember.lat + rival.lat) / 2;
          const midLng = (focusedMember.lng + rival.lng) / 2;
          L.marker([midLat, midLng], {
            interactive: false,
            icon: L.divIcon({
              className: "",
              iconSize: [0, 0],
              iconAnchor: [0, 0],
              html: `<span style="display:inline-block;transform:translate(-50%,-50%);padding:2px 6px;border-radius:999px;background:rgba(16,18,24,0.95);border:1px solid ${lineColor};color:${lineColor};font-family:var(--font-geist-mono),monospace;font-size:9px;font-weight:700;white-space:nowrap;">${subLabel}</span>`,
            }),
          }).addTo(staticLayer);
        }
      } else {
        // Mode ringkas: garis rantai tipis tanpa spam label, cukup 1 badge nama grup di tengah
        for (let i = 0; i < members.length - 1; i += 1) {
          const a = members[i];
          const b = members[i + 1];
          L.polyline(
            [
              [a.lat, a.lng],
              [b.lat, b.lng],
            ],
            {
              color: lineColor,
              weight: 1.5,
              opacity: 0.5,
              dashArray: "4 6",
              interactive: false,
            },
          ).addTo(staticLayer);
        }

        const avgLat = members.reduce((sum, m) => sum + m.lat, 0) / members.length;
        const avgLng = members.reduce((sum, m) => sum + m.lng, 0) / members.length;
        L.marker([avgLat, avgLng], {
          interactive: false,
          icon: L.divIcon({
            className: "",
            iconSize: [0, 0],
            iconAnchor: [0, 0],
            html: `<span style="display:inline-block;transform:translate(-50%,-50%);padding:2px 7px;border-radius:999px;background:rgba(16,18,24,0.92);border:1px solid ${lineColor};color:${lineColor};font-family:var(--font-geist-mono),monospace;font-size:9px;font-weight:700;white-space:nowrap;">${subLabel} · ${members.length}</span>`,
          }),
        }).addTo(staticLayer);
      }
    });


    // Pin Pusat Venue
    const safeVenue = escapeHtml(venueName);
    L.marker([centerLat, centerLng], {
      zIndexOffset: 300,
      icon: L.divIcon({
        className: "",
        iconSize: [32, 32],
        iconAnchor: [16, 16],
        popupAnchor: [0, -14],
        html: `
          <div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;">
            <span class="sponsy-venue-pulse" style="position:absolute;width:20px;height:20px;border-radius:999px;border:2px solid #3B82F6;background:rgba(59,130,246,0.22);"></span>
            <span style="position:relative;width:14px;height:14px;border-radius:999px;background:#F8FAFC;border:3px solid #2563EB;box-shadow:0 0 14px rgba(59,130,246,0.95);"></span>
          </div>
        `,
      }),
    })
      .bindPopup(
        `<div style="min-width:170px;">
          <div style="font-size:10px;font-family:var(--font-geist-mono),monospace;color:#60A5FA;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;">Pusat Venue</div>
          <div style="margin-top:2px;font-size:12px;font-weight:600;color:#F8FAFC;">${safeVenue}</div>
          <div style="margin-top:2px;font-size:10px;font-family:var(--font-geist-mono),monospace;color:#94A3B8;">${centerLat.toFixed(4)}, ${centerLng.toFixed(4)}</div>
        </div>`,
        { autoPan: false, closeButton: false },
      )
      .addTo(markersLayer);

    // Pin setiap kandidat merek yang memiliki koordinat valid
    const selectedSet = new Set(selectedIds);
    const mappedBrands = brands.filter(hasValidCoord);

    for (const brand of mappedBrands) {
      const isSelected = selectedSet.has(brand.id);
      const isFocused = brand.id === focusedBrandId;
      const isPrev = Boolean(brand.is_previous_sponsor);
      const outsideActiveRadius =
        typeof brand.distance_km === "number" &&
        Number.isFinite(brand.distance_km) &&
        brand.distance_km * 1000 > activeRadiusMeters;

      const dotColor = brand.has_conflict
        ? "#FB7185"
        : isSelected
          ? "#C3F55B"
          : isPrev
            ? "#FBBF24"
            : "#3B82F6";

      const ringColor = isFocused
        ? "#C3F55B"
        : isSelected
          ? "rgba(195,245,91,0.5)"
          : brand.has_conflict
            ? "rgba(251,113,133,0.45)"
            : isPrev
              ? "rgba(251,191,36,0.45)"
              : "rgba(59,130,246,0.4)";

      const dotSize = isFocused ? 14 : 11;
      const haloSize = isFocused ? 28 : 22;

      const marker = L.marker([brand.lat, brand.lng], {
        zIndexOffset: isFocused ? 500 : isSelected ? 200 : 100,
        opacity: outsideActiveRadius ? 0.45 : 1,
        icon: L.divIcon({
          className: "",
          iconSize: [28, 28],
          iconAnchor: [14, 14],
          popupAnchor: [0, -14],
          html: `
            <div style="width:28px;height:28px;display:flex;align-items:center;justify-content:center;cursor:pointer;">
              <span style="width:${haloSize}px;height:${haloSize}px;border-radius:999px;display:flex;align-items:center;justify-content:center;background:${ringColor};box-shadow:0 0 ${isFocused ? 16 : 10}px ${dotColor}80;transition:all 0.2s;">
                <span style="width:${dotSize}px;height:${dotSize}px;border-radius:999px;background:${dotColor};border:2px solid #090A0F;"></span>
              </span>
            </div>
          `,
        }),
      });

      const safeName = escapeHtml(
        (brand.name || "").replace(/\s*\(Sintetis\)\s*/gi, "").trim(),
      );
      const safeSub = escapeHtml(brand.sub_category || brand.category);
      const conflictBadge = brand.has_conflict
        ? `<span style="padding:1px 6px;border-radius:999px;background:rgba(251,113,133,0.18);border:1px solid rgba(251,113,133,0.45);color:#FDA4AF;font-size:9px;font-weight:600;">Konflik</span>`
        : "";
      const prevBadge = isPrev
        ? `<span style="padding:1px 6px;border-radius:999px;background:rgba(251,191,36,0.16);border:1px solid rgba(251,191,36,0.45);color:#FDE68A;font-size:9px;font-weight:600;">Sponsor Lama</span>`
        : "";
      const osmBadge = brand.osm_verified
        ? `<span style="padding:1px 6px;border-radius:999px;background:rgba(195,245,91,0.14);border:1px solid rgba(195,245,91,0.4);color:#C3F55B;font-size:9px;font-weight:600;">OSM</span>`
        : "";

      marker.bindPopup(
        `<div style="min-width:205px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span style="font-size:12px;font-weight:700;color:#F8FAFC;line-height:1.25;">${safeName}</span>
          </div>
          <div style="margin-top:5px;display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-family:var(--font-geist-mono),monospace;font-size:10px;color:#CBD5E1;">
            <span style="color:#C3F55B;font-weight:700;">Fit ${formatScore(brand.fit_score)}</span>
            <span style="color:#475569;">·</span>
            <span>${formatDistance(brand.distance_km)}</span>
            <span style="color:#475569;">·</span>
            <span>${formatBudgetShort(brand.budget_min, brand.budget_max)}</span>
          </div>
          <div style="margin-top:5px;display:flex;flex-wrap:wrap;align-items:center;gap:4px;">
            <span style="font-family:var(--font-geist-mono),monospace;font-size:10px;color:#94A3B8;">${safeSub}</span>
            ${conflictBadge}
            ${prevBadge}
            ${osmBadge}
          </div>
        </div>`,
        { autoPan: false, closeButton: false },
      );

      marker.on("click", () => {
        onSelectBrand(brand.id);
      });

      marker.addTo(markersLayer);
      markerMapRef.current.set(brand.id, marker);
    }

    // Sesuaikan zoom otomatis hanya saat radius toggle atau titik pusat berubah
    const viewKey = `${centerLat.toFixed(4)}:${centerLng.toFixed(4)}:${activeRadiusMeters}`;
    if (prevViewKeyRef.current !== viewKey) {
      const targetBounds = is10kmActive
        ? outerCircle.getBounds()
        : innerCircle.getBounds();
      map.fitBounds(targetBounds, { padding: [22, 22], maxZoom: 13 });
      prevViewKeyRef.current = viewKey;
    }
  }, [
    activeRadiusMeters,
    brands,
    centerLat,
    centerLng,
    conflictGroups,
    focusedBrandId,
    onSelectBrand,
    selectedIds,
    venueName,
  ]);

  // 3. Sinkronkan popup saat pengguna memilih merek dari panel daftar 02B
  useEffect(() => {
    if (!focusedBrandId) return;
    const marker = markerMapRef.current.get(focusedBrandId);
    if (marker) {
      marker.openPopup();
    }
  }, [focusedBrandId]);

  return (
    <div className="relative isolate h-[430px] w-full">
      <div
        ref={containerRef}
        className="sponsy-leaflet-map h-full w-full rounded-xl border border-[#1E2230]"
        aria-label={`Peta interaktif sebaran sponsor di sekitar ${venueName}`}
      />
      {unmappedCount > 0 && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-[650] rounded-full border border-[#FBBF24]/45 bg-[#101218]/90 px-3 py-1 font-mono text-[10px] font-medium text-[#FDE68A] shadow-lg backdrop-blur-sm">
          {unmappedPrevCount > 0 && unmappedPrevCount === unmappedCount
            ? `+${unmappedPrevCount} sponsor tahun lalu tanpa pin peta`
            : `+${unmappedCount} kandidat tanpa lokasi peta`}
        </div>
      )}
    </div>
  );
}