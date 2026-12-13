"use client";
import { useEffect, useRef, useState } from "react";
import type { Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
type Point = {
  code: string;
  landmark: string;
  latitude: number;
  longitude: number;
};
export function SpotMap({
  points,
  active,
  pick,
}: {
  points: Point[];
  active: string;
  pick?: (code: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null),
    pins = useRef<Marker[]>([]),
    [failed, fail] = useState(false),
    action = useRef(pick),
    current = useRef(active);
  const json = JSON.stringify(
    points.map(({ code, landmark, latitude, longitude }) => ({
      code,
      landmark,
      latitude,
      longitude,
    })),
  );
  useEffect(() => {
    action.current = pick;
    current.current = active;
    pins.current.forEach((p) =>
      p
        .getElement()
        .setAttribute(
          "aria-pressed",
          String(p.getElement().dataset.code === active),
        ),
    );
  }, [active, pick]);
  useEffect(() => {
    let closed = false,
      dispose = () => {};
    import("maplibre-gl")
      .then((lib) => {
        if (!el.current || closed) return;
        lib.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
        const map = new lib.Map({
          container: el.current,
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
            layers: [{ id: "osm", source: "osm", type: "raster" }],
          },
          attributionControl: { compact: false },
          scrollZoom: false,
        });
        const bounds = new lib.LngLatBounds();
        pins.current = (JSON.parse(json) as Point[]).map((p, i) => {
          const btn = document.createElement(
            action.current ? "button" : "span",
          );
          btn.className = "vendorPin";
          btn.dataset.code = p.code;
          btn.setAttribute("aria-label", p.landmark);
          btn.textContent = /^Spot [AB]$/.test(p.landmark)
            ? p.landmark
            : String(i + 1);
          btn.setAttribute("aria-pressed", String(current.current === p.code));
          btn.onclick = () => action.current?.(p.code);
          bounds.extend([p.longitude, p.latitude]);
          return new lib.Marker({ element: btn })
            .setLngLat([p.longitude, p.latitude])
            .addTo(map);
        });
        if (!bounds.isEmpty())
          map.fitBounds(bounds, {
            padding: { left: 50, right: 82, top: 42, bottom: 50 },
            maxZoom: 18.7,
            duration: 0,
          });
        map.on("idle", () => {
          map.getContainer().dataset.ready = "true";
        });
        map.addControl(new lib.NavigationControl({ showCompass: false }));
        dispose = () => map.remove();
      })
      .catch(() => {
        if (!closed) fail(true);
      });
    return () => {
      closed = true;
      dispose();
    };
  }, [json]);
  return failed ? (
    <p>Map unavailable. Use the location details below.</p>
  ) : (
    <div ref={el} className="mini" aria-label="Vending locations" />
  );
}
