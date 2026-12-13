"use client";
import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as LibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { bands } from "./bands";
import type { Segment, Spot } from "./walkability-types";
import type { TimeSlot } from "./public-data";

export default function WalkabilityMap({
  activeSpot,
  segments,
  spots,
  slot,
  selected,
  showSpots,
  onSegment,
  onSpot,
  onStatus,
  command,
}: {
  activeSpot: string;
  segments: Segment[];
  spots: Spot[];
  slot: TimeSlot;
  selected: string;
  showSpots: boolean;
  onSegment: (id: string) => void;
  onSpot: (code: string) => void;
  onStatus: (message: string) => void;
  command: {
    kind: "pilot" | "city" | "locate" | "search";
    tick: number;
    coordinates?: [number, number];
  };
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const callbacks = useRef({ onSegment, onSpot, onStatus });
  useEffect(() => {
    callbacks.current = { onSegment, onSpot, onStatus };
  }, [onSegment, onSpot, onStatus]);
  const initial = useRef(segments);
  const fitted = useRef(false);
  useEffect(() => {
    if (!container.current) return;
    maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
    let instance: LibreMap;
    try {
      instance = new maplibregl.Map({
        container: container.current,
        center: [80.32045, 26.45],
        zoom: 18.5,
        maxZoom: 20,
        style: {
          version: 8,
          sources: {
            osm: {
              type: "raster",
              tiles: [
                process.env.NEXT_PUBLIC_MAP_TILE_URL ||
                  "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
              ],
              tileSize: 256,
              maxzoom: 19,
              attribution:
                process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ||
                '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            },
          },
          layers: [{ id: "basemap", type: "raster", source: "osm" }],
        },
        attributionControl: { compact: false },
      });
      map.current = instance;
    } catch {
      callbacks.current.onStatus(
        "Map unavailable. Browse locations below to explore the same evidence.",
      );
      return;
    }
    instance.on("moveend", () => {
      instance.getContainer().dataset.zoom = instance.getZoom().toFixed(6);
      instance.getContainer().dataset.center = instance
        .getCenter()
        .toArray()
        .join(",");
    });
    instance.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(container.current);
    instance.addControl(
      new maplibregl.ScaleControl({ unit: "metric" }),
      "bottom-left",
    );
    instance.on("error", () =>
      callbacks.current.onStatus(
        "The map could not fully load. Browse locations to explore the same evidence.",
      ),
    );
    instance.on("load", () => {
      const empty: GeoJSON.FeatureCollection = {
        type: "FeatureCollection",
        features: [],
      };
      instance.addSource("segments", { type: "geojson", data: empty });
      instance.addLayer({
        id: "segment-outline",
        type: "line",
        source: "segments",
        paint: { "line-color": "#ffffff", "line-width": 16 },
        layout: { "line-cap": "round" },
      });
      instance.addLayer({
        id: "segment-colors",
        type: "line",
        source: "segments",
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["get", "selected"], 12, 9],
        },
      });
      instance.on("click", "segment-colors", (e) => {
        const id = e.features?.[0]?.properties?.id;
        if (id) callbacks.current.onSegment(id);
      });

      for (const layer of ["segment-colors"]) {
        instance.on("mouseenter", layer, () => {
          instance.getCanvas().style.cursor = "pointer";
        });
        instance.on("mouseleave", layer, () => {
          instance.getCanvas().style.cursor = "";
        });
      }
      if (initial.current.length) {
        fitPilot(instance, initial.current);
        fitted.current = true;
      }
      setReady(true);
    });
    return () => {
      resize.disconnect();
      instance.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    if (!fitted.current && segments.length) {
      fitPilot(m, segments);
      fitted.current = true;
    }
    (m.getSource("segments") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: segments.map((s) => ({
        type: "Feature",
        properties: {
          id: s.id,
          color: bands[s.slots[slot].band][1],
          selected: selected === s.id,
        },
        geometry: { type: "LineString", coordinates: s.geometry_coordinates },
      })),
    });
    const active = segments.find((s) => s.id === selected);
    if (!active?.points.length) return;
    const pin = document.createElement("div");
    pin.className = "pin";
    pin.style.background = bands[active.slots[slot].band][1];
    pin.textContent = active.points[0]?.point_code || String(active.sequence);
    const marker = new maplibregl.Marker({
      element: pin,
      anchor: "top",
      offset: [0, 10],
    })
      .setLngLat([active.points[0].longitude, active.points[0].latitude])
      .addTo(m);
    return () => {
      marker.remove();
    };
  }, [ready, segments, selected, slot]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !showSpots) return;
    const pins = spots.map((s) => {
      const btn = document.createElement("button");
      btn.className = "vendorPin";
      btn.setAttribute("aria-pressed", String(s.code === activeSpot));
      btn.setAttribute("aria-label", s.landmark);
      btn.textContent = s.is_demo ? "Spot " + s.code.split("-").pop()! : s.code;
      btn.onclick = () => callbacks.current.onSpot(s.code);
      return new maplibregl.Marker({
        element: btn,
        anchor: "bottom",
        offset: [0, -12],
      })
        .setLngLat([s.longitude, s.latitude])
        .addTo(m);
    });
    return () => pins.forEach((p) => p.remove());
  }, [ready, spots, showSpots, activeSpot]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    if (command.kind === "city")
      m.flyTo({
        center: [80.3319, 26.4499],
        offset:
          window.innerWidth <= 760
            ? [0, -m.getContainer().clientHeight * 0.15]
            : [160, 0],
        zoom: 12,
        duration: 250,
      });
    if (command.kind === "pilot") fitPilot(m, segments);
    if (command.kind === "search" && command.coordinates)
      m.flyTo({
        center: command.coordinates,
        offset:
          window.innerWidth <= 760
            ? [0, -m.getContainer().clientHeight * 0.15]
            : [165, 0],
        zoom: window.innerWidth <= 760 ? 17.3 : 18.5,
        duration: 250,
      });
    if (command.kind === "locate") {
      if (!navigator.geolocation) {
        callbacks.current.onStatus(
          "Location is unavailable in this browser. Search a known location instead.",
        );
        return;
      }
      callbacks.current.onStatus("Waiting for location permission…");
      navigator.geolocation.getCurrentPosition(
        (p) => {
          m.flyTo({
            center: [p.coords.longitude, p.coords.latitude],
            zoom: 16,
            offset:
              window.innerWidth <= 760
                ? [0, -m.getContainer().clientHeight * 0.15]
                : [160, 0],
            duration: 250,
          });
          callbacks.current.onStatus("Showing your approximate location.");
        },
        (e) =>
          callbacks.current.onStatus(
            e.code === 1
              ? "Location permission was not granted. You can still browse the map."
              : "Could not find your location. Try searching a known location.",
          ),
        { timeout: 10000 },
      );
    }
    // Only explicit navigation changes the camera, never date/slot/data updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command, ready]);
  return (
    <div
      className="walk-map-canvas"
      ref={container}
      role="region"
      aria-label="Interactive Kanpur walking space map"
    />
  );
}
function fitPilot(map: LibreMap, segments: Segment[]) {
  if (!segments.length) return;
  const bounds = new maplibregl.LngLatBounds();
  segments.forEach((s) =>
    s.geometry_coordinates.forEach((c) => bounds.extend(c)),
  );
  map.fitBounds(bounds, {
    padding: {
      top: window.innerWidth <= 760 ? 116 : 95,
      bottom:
        window.innerWidth <= 760
          ? Math.round(map.getContainer().clientHeight * 0.46)
          : 90,
      left: window.innerWidth <= 760 ? 28 : 404,
      right: window.innerWidth <= 760 ? 65 : 90,
    },
    maxZoom: 18.7,
    duration: 220,
  });
}
