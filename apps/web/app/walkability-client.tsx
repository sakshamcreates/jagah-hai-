"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { corridorId, type TimeSlot } from "./public-data";
import type { Reading, WalkData } from "./walkability-types";
const Map = dynamic(() => import("./walkability-map"), {
  ssr: false,
  loading: () => <p className="walk-loading">Opening Kanpur…</p>,
});
const fmt = (time: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(time)) + " IST";
const width = (r: Reading) =>
  r.state === "absent"
    ? "No survey data for this time"
    : r.state === "not_measured"
      ? "Width not measured"
      : r.observation?.usable_width_cm === 0
        ? "0 cm · Fully blocked"
        : `${r.observation?.usable_width_cm} cm clear`;
const hours = (m: number) =>
  `${Math.floor(m / 60)
    .toString()
    .padStart(2, "0")}:${(m % 60).toString().padStart(2, "0")}`;
export default function WalkabilityClient() {
  const [date, setDate] = useState(
    process.env.NEXT_PUBLIC_WALKABILITY_DATE || "2026-06-02",
  );
  const [slot, setSlot] = useState<TimeSlot>("morning");
  const [data, setData] = useState<WalkData | null>(null);
  const [selected, setSelected] = useState("");
  const [spotCode, setSpotCode] = useState("");
  const [showSpots, setShowSpots] = useState(true);
  const [browse, setBrowse] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [command, setCommand] = useState<{
    kind: "pilot" | "city" | "locate" | "search";
    tick: number;
    coordinates?: [number, number];
  }>({ kind: "pilot", tick: 0 });
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/v1/walkability/${corridorId}?survey_date=${date}`, {
      signal: ctrl.signal,
      cache: "no-store",
    })
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((d: WalkData) => {
        setData(d);
        setSelected(
          (s) =>
            s ||
            (
              d.segments.find(
                (x: WalkData["segments"][number]) =>
                  x.slots.morning.score &&
                  x.slots.morning.score < 80 &&
                  x.slots.evening.score !== null &&
                  d.spots.some(
                    (v: WalkData["spots"][number]) => v.segment_id === x.id,
                  ),
              ) || d.segments[0]
            )?.id ||
            "",
        );
        setError("");
        setLoading(false);
      })
      .catch((e) => {
        if (e.name !== "AbortError") {
          setError("Walking-space evidence is unavailable. Please retry.");
          setLoading(false);
          setData(null);
        }
      });
    return () => ctrl.abort();
  }, [date, retry]);
  useEffect(() => {
    const key = document.querySelector<HTMLDetailsElement>(".atlas .key");
    if (key) key.open = window.innerWidth > 760;
  }, []);
  const [level, setLevel] = useState(1),
    [lines, setLines] = useState(true),
    [index, setIndex] = useState(0);
  const segment = data?.segments.find((s) => s.id === selected);
  const spot = data?.spots.find((s) => s.code === spotCode);
  const r = segment?.slots[slot],
    o = r?.observation;
  function select(id: string, code = "") {
    setSelected(id);
    setSpotCode(code);
    setLevel(1);
    setBrowse(false);
    setQuery("");
  }
  function pick(code: string) {
    const s = data?.spots.find((x) => x.code === code);
    if (s) select(s.segment_id, code);
  }
  function go(
    kind: "city" | "pilot" | "locate" | "search",
    coordinates?: [number, number],
  ) {
    setCommand({ kind, tick: command.tick + 1, coordinates });
    setBrowse(false);
  }
  const results = [
    { name: "Kanpur · City overview", action: () => go("city") },
    ...(data?.segments || []).map((s) => ({
      name:
        s.name +
        " · " +
        s.points.map((p) => p.point_code + " " + p.landmark).join(", "),
      action: () => {
        select(s.id);
        go("search", s.geometry_coordinates[0]);
      },
    })),
    ...(data?.spots || []).map((s) => ({
      name: s.landmark,
      action: () => {
        setShowSpots(true);
        pick(s.code);
        go("search", [s.longitude, s.latitude]);
      },
    })),
  ].filter((x) =>
    (x.name + " " + (data?.corridor.name || ""))
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  );
  const [g, y, a] = data?.formula.thresholds || [80, 60, 40];
  return (
    <div
      className="atlas"
      onKeyDown={(e) => {
        if (e.key === "Escape") setBrowse(false);
      }}
    >
      <Link href="/demo-allocation" className="demo-entry">
        <Coffee />
        Try the chai vendor demo
        <ArrowRight />
      </Link>
      <Map
        activeSpot={spotCode}
        segments={lines ? data?.segments || [] : []}
        spots={data?.spots || []}
        slot={slot}
        selected={selected}
        showSpots={showSpots}
        onSegment={select}
        onSpot={pick}
        onStatus={setStatus}
        command={command}
      />
      <div
        className="searchWrap"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setBrowse(false);
        }}
        onFocus={(e) => {
          if (e.target.tagName === "INPUT") setBrowse(true);
        }}
        onKeyDown={(e) => {
          if (e.target instanceof HTMLInputElement && results.length) {
            if (["ArrowDown", "ArrowUp"].includes(e.key)) {
              e.preventDefault();
              setBrowse(true);
              const n =
                (index + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                results.length;
              setIndex(n);
              document
                .getElementById("match" + n)
                ?.scrollIntoView({ block: "nearest" });
            }
            if (e.key === "Enter") results[index]?.action();
          }
        }}
      >
        <SearchBox
          value={query}
          set={(q) => {
            setQuery(q);
            setBrowse(true);
            setIndex(0);
          }}
          placeholder="Search a street or locality"
        />
        {browse && (
          <div className="matches">
            {!results.length && (
              <Notice>No matching locations in this survey.</Notice>
            )}
            {results.map((x, i) => (
              <button
                id={"match" + i}
                key={i}
                aria-pressed={index === i}
                onClick={x.action}
              >
                <MapPin />
                {x.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="filters">
        <div className="switch">
          {(["morning", "evening"] as const).map((t) => (
            <button
              key={t}
              aria-pressed={slot === t}
              onClick={() => setSlot(t)}
            >
              {t === "morning" ? <Sun /> : <Moon />}
              {t}
            </button>
          ))}
        </div>
        <label className="date">
          <CalendarDays />
          {new Date(date + "T12:00").toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
          <input
            aria-label="Survey date"
            type="date"
            value={date}
            onChange={(e) => {
              if (e.target.value && date !== e.target.value) {
                setDate(e.target.value);
                setLoading(true);
              }
            }}
          />
        </label>
        <details className="layers">
          <summary aria-label="Map layers" title="Map layers">
            <Layers />
          </summary>
          <div>
            <label>
              <input
                type="checkbox"
                checked={lines}
                onChange={() => setLines(!lines)}
              />
              Walkability
            </label>
            <label>
              <input
                type="checkbox"
                checked={showSpots}
                onChange={() => {
                  setShowSpots(!showSpots);
                  setSpotCode("");
                }}
              />
              Vending spots
            </label>
          </div>
        </details>
      </div>
      <div className="tools">
        {(
          [
            ["city", "Kanpur overview", Building2],
            ["pilot", "Fit survey stretch", Scan],
            ["locate", "Locate me", LocateFixed],
          ] as const
        ).map(([k, l, I]) => (
          <button key={k} aria-label={l} title={l} onClick={() => go(k)}>
            <I />
          </button>
        ))}
      </div>
      <details className="key">
        <summary>
          <ChartNoAxesColumn />
          Score key
        </summary>
        <div>
          {Object.entries(bands).map(([k, [name, color]], i) => (
            <span key={k}>
              <i style={{ background: color }} />
              {name}
              <b>
                {
                  [
                    g + "–100",
                    y + "–" + (g - 1),
                    a + "–" + (y - 1),
                    "1–" + (a - 1),
                    "0",
                    "—",
                  ][i]
                }
              </b>
            </span>
          ))}
        </div>
      </details>
      {status && (
        <button className="toast" role="status" onClick={() => setStatus("")}>
          {status}
          <X />
        </button>
      )}
      <Sheet
        label={spot?.landmark || segment?.name || "Survey details"}
        level={level}
        set={setLevel}
      >
        {loading ? (
          <Loading />
        ) : error ? (
          <Notice error>
            {error}
            <button
              onClick={() => {
                setLoading(true);
                setRetry(retry + 1);
              }}
            >
              Retry
            </button>
          </Notice>
        ) : !segment || !r ? (
          <Notice>
            No segments yet. <Link href="/footpaths">View survey points</Link>
          </Notice>
        ) : (
          <>
            <div className="over">
              <MapPin /> Kanpur ·{" "}
              {spot
                ? "Vending spot"
                : segment.points.map((p) => p.point_code).join(", ")}
              {(data?.corridor.is_demo || spot?.is_demo || o?.is_demo) && (
                <em>Demo data</em>
              )}
            </div>
            <h1>{spot?.landmark || segment.name}</h1>
            {spot ? (
              <>
                <p>
                  {spot.footprint_width_cm} × {spot.footprint_depth_cm} cm ·{" "}
                  {hours(spot.permitted_start)}–{hours(spot.permitted_end)} IST
                </p>
                <Notice>
                  {spot.is_demo ? "Illustrative hours · " : ""}Availability{" "}
                  {spot.availability}. Check with staff.
                </Notice>
              </>
            ) : (
              <>
                <Comparison segment={segment} />
                <div className="score">
                  <div
                    style={{
                      background:
                        r.score === 0
                          ? bands.purple[1]
                          : "conic-gradient(" +
                            bands[r.band][1] +
                            " " +
                            (r.score ?? 0) +
                            "%,#dee6e2 0)",
                    }}
                  >
                    <b>
                      {r.score ?? "—"}
                      <small>/100</small>
                    </b>
                  </div>
                  <div>
                    <small>Walkability score</small>
                    <strong>
                      {r.score === null
                        ? width(r)
                        : bands[r.band][0] + " walking space"}
                    </strong>
                    <small>
                      {o
                        ? fmt(o.captured_at)
                        : segment.last_observation_at
                          ? "Last surveyed " + fmt(segment.last_observation_at)
                          : "No published reading"}
                    </small>
                  </div>
                </div>
                {o?.public_photo_url ? (
                  <Image
                    unoptimized
                    width={640}
                    height={340}
                    className="street"
                    src={o.public_photo_url}
                    alt="Published street evidence"
                  />
                ) : (
                  <small className="photo">
                    <ImageOff />
                    Photo unavailable
                  </small>
                )}
                <p className="pair">
                  <Ruler />
                  Clear width{" "}
                  <b>
                    {o?.usable_width_cm == null
                      ? "—"
                      : o.usable_width_cm + " cm"}
                  </b>
                </p>
                <p className="pair">
                  <Construction />
                  Obstruction <b>{o?.blockage_label || "No label"}</b>
                </p>
              </>
            )}
            {spot && (
              <>
                <h2>Linked walking space</h2>
                <Comparison segment={segment} />
              </>
            )}
            {spot ? (
              <>
                <h2>Needs more evidence</h2>
                <p>
                  Measure the passage with the stall in place. A clearance score
                  cannot establish eligibility.
                </p>
                <Link
                  className="cta"
                  href={spot.is_demo ? "/demo-allocation" : "/allocations"}
                >
                  {spot.is_demo ? "Compare demo spots" : "Start with staff"}
                  <ArrowRight />
                </Link>
                <button className="row" onClick={() => select(segment.id)}>
                  View footpath evidence
                </button>
              </>
            ) : (
              <>
                <details>
                  <summary>Score calculation</summary>Clear width ÷{" "}
                  {data?.formula.reference_width_cm} cm × 100, rounded and
                  capped at 100. Each point represents its segment. Missing
                  widths have no score. {data?.formula.version}
                </details>
                <details>
                  <summary>Published readings</summary>
                  {segment.history.map((x, i) => (
                    <p key={i}>
                      {fmt(x.captured_at)} ·{" "}
                      {x.usable_width_cm === null
                        ? "Not measured"
                        : x.usable_width_cm + " cm"}{" "}
                      {x.is_demo && "· Demo"}
                    </p>
                  ))}
                  {!segment.history.length && "No readings yet"}
                </details>
                {data?.spots
                  .filter((x) => x.segment_id === selected)
                  .map((s) => (
                    <button
                      key={s.code}
                      className="row"
                      onClick={() => pick(s.code)}
                    >
                      <Store />
                      {s.landmark}
                    </button>
                  ))}
              </>
            )}
            <button
              className="row"
              onClick={() => {
                setQuery("");
                setIndex(0);
                setBrowse(true);
                document
                  .querySelector<HTMLInputElement>(".finder input")
                  ?.focus();
              }}
            >
              <List />
              Browse locations
              <ArrowRight />
            </button>
          </>
        )}
      </Sheet>
    </div>
  );
}
import {
  ArrowRight,
  CalendarDays,
  Sun,
  Moon,
  Scan,
  Layers,
  LocateFixed,
  Building2,
  List,
  MapPin,
  Coffee,
  ChartNoAxesColumn,
  X,
  Ruler,
  Construction,
  Store,
  ImageOff,
} from "lucide-react";
import { Loading, Sheet, SearchBox, Notice } from "./ui";
import { bands } from "./bands";
export function Comparison({
  segment,
}: {
  segment: WalkData["segments"][number];
}) {
  return (
    <div className="compare">
      {(["morning", "evening"] as const).map((t) => {
        const r = segment.slots[t];
        return (
          <article key={t}>
            <span>
              {t === "morning" ? <Sun /> : <Moon />}
              {t}
            </span>
            <strong>{width(r)}</strong>
            <small>
              {r.observation ? fmt(r.observation.captured_at) : "No reading"}
            </small>
            <small>{r.observation?.blockage_label}</small>
          </article>
        );
      })}
    </div>
  );
}
