"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadGoogleMaps, mapsAuthFailure } from "./load-google-maps";
import type { CorridorPoints } from "./public-data";

const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();
const mapId = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID?.trim() || "DEMO_MAP_ID";

type LoadedMap = {
  map: google.maps.Map;
  Polyline: typeof google.maps.Polyline;
  Marker: typeof google.maps.marker.AdvancedMarkerElement;
};

type MapPoint<T> = { id: T; title: string; latitude: number; longitude: number };

export function LocationMap<T extends string | number>({ points, coordinates, selectedId, onSelect, ariaLabel }: {
  points: MapPoint<T>[];
  coordinates?: [number, number][];
  selectedId: T | null;
  onSelect: (id: T) => void;
  ariaLabel: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<T, HTMLSpanElement>());
  const [loaded, setLoaded] = useState<LoadedMap | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    if (!key) return;

    let active = true;
    let failed = false;
    let tileListener: google.maps.MapsEventListener | undefined;
    const fail = () => {
      failed = true;
      window.clearTimeout(tileTimeout);
      tileListener?.remove();
      if (active) setStatus("failed");
    };

    window.addEventListener(mapsAuthFailure, fail);
    const tileTimeout = window.setTimeout(fail, 25000);
    async function start(browserKey: string) {
      try {
        await loadGoogleMaps(browserKey);
        const [maps, marker] = await Promise.all([
          google.maps.importLibrary("maps") as Promise<google.maps.MapsLibrary>,
          google.maps.importLibrary("marker") as Promise<google.maps.MarkerLibrary>,
        ]);
        if (!active || failed || !element.current) return;
        const map = new maps.Map(element.current, {
          center: { lat: 26.4499, lng: 80.3319 },
          zoom: 12,
          mapId,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          zoomControl: true,
        });
        tileListener = map.addListener("tilesloaded", () => {
          window.clearTimeout(tileTimeout);
          tileListener?.remove();
          if (active) setStatus("ready");
        });
        setLoaded({ map, Polyline: maps.Polyline, Marker: marker.AdvancedMarkerElement });
      } catch {
        fail();
      }
    }

    void start(key);
    return () => {
      active = false;
      window.removeEventListener(mapsAuthFailure, fail);
      window.clearTimeout(tileTimeout);
      tileListener?.remove();
    };
  }, []);

  useEffect(() => {
    if (!loaded || !points.length || status !== "ready") return;
    const line = coordinates && new loaded.Polyline({
      map: loaded.map,
      path: coordinates.map(([lng, lat]) => ({ lat, lng })),
      strokeColor: "#215b44",
      strokeOpacity: 1,
      strokeWeight: 6,
    });
    const pointMarkers = points.map((point) => {
      const marker = new loaded.Marker({
        map: loaded.map,
        position: { lat: point.latitude, lng: point.longitude },
        title: point.title,
        gmpClickable: true,
      });
      const dot = document.createElement("span");
      dot.className = "survey-marker";
      marker.append(dot);
      markers.current.set(point.id, dot);
      const select = () => onSelect(point.id);
      marker.addEventListener("gmp-click", select);
      return { marker, select };
    });

    const bounds = new google.maps.LatLngBounds();
    for (const [lng, lat] of coordinates ?? []) bounds.extend({ lat, lng });
    for (const point of points) bounds.extend({ lat: point.latitude, lng: point.longitude });
    loaded.map.fitBounds(bounds, 48);

    const markerElements = markers.current;
    return () => {
      line?.setMap(null);
      for (const { marker, select } of pointMarkers) {
        marker.removeEventListener("gmp-click", select);
        marker.map = null;
      }
      markerElements.clear();
    };
  }, [loaded, points, coordinates, onSelect, status]);

  useEffect(() => {
    for (const [id, dot] of markers.current) {
      dot.setAttribute("data-selected", String(id === selectedId));
    }
  }, [loaded, points, coordinates, selectedId, status]);

  if (!key || status === "failed") return null;

  return (
    <div
      ref={element}
      className="map-canvas"
      aria-label={ariaLabel}
      data-loading={status !== "ready"}
    />
  );
}


export function CorridorMap({ data, selectedId, onSelect }: {
  data: CorridorPoints | null; selectedId: number | null; onSelect: (id: number) => void;
}) {
  const points = useMemo(() => data?.points.map((point) => ({
    ...point, title: `${point.landmark} · Point ${point.point_code}`,
  })) ?? [], [data]);
  return <LocationMap points={points} coordinates={data?.corridor.geometry_coordinates}
    selectedId={selectedId} onSelect={onSelect} ariaLabel="Interactive map of the survey locations" />;
}
