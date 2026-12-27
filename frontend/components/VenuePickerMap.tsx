"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface VenuePickerMapProps {
  lat: number | null;
  lng: number | null;
  venueName?: string;
  onSelectLocation: (lat: number, lng: number) => void;
}

const DEFAULT_CENTER: [number, number] = [-6.9932, 110.4203];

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

export default function VenuePickerMap({
  lat,
  lng,
  venueName = "Lokasi Venue",
  onSelectLocation,
}: VenuePickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onSelectRef = useRef(onSelectLocation);
  const initialCoordsRef = useRef<[number, number]>(
    lat !== null && lng !== null ? [lat, lng] : DEFAULT_CENTER,
  );
  const lastInternalKeyRef = useRef<string>("");
  const prevCoordKeyRef = useRef<string>(
    lat !== null && lng !== null ? `${lat.toFixed(6)}:${lng.toFixed(6)}` : "",
  );

  useEffect(() => {
    onSelectRef.current = onSelectLocation;
  }, [onSelectLocation]);

  // 1. Inisialisasi peta Leaflet sekali saja (aman untuk React Strict Mode)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: initialCoordsRef.current,
      zoom: 14,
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
      map.panTo([lat, lng], { animate: true });
    }
    prevCoordKeyRef.current = coordKey;
  }, [lat, lng]);

  return (
    <div
      ref={containerRef}
      className="sponsy-leaflet-map h-[220px] w-full cursor-crosshair rounded-lg border border-[#1E2230]"
      aria-label={`Peta interaktif untuk memilih titik koordinat ${venueName || "venue"}`}
    />
  );
}