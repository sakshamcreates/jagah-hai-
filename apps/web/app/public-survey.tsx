"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CorridorMap } from "./corridor-map";
import {
  corridorId,
  defaultSurveyDate,
  demoCorridorId,
  demoSurveyDate,
  getPublicData,
  type CorridorObservations,
  type CorridorPoints,
  type Observation,
} from "./public-data";

const captureTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const surveyDay = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
});

type Result<T> = { key: string; data: T } | { key: string; data?: undefined };

function EvidencePhoto({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);

  if (!url || failed) return <p className="photo-unavailable">Photo unavailable</p>;

  return (
    // The public feed can reference photos on different hosts.
    // eslint-disable-next-line @next/next/no-img-element
    <img className="reading-photo" src={url} alt="Footpath at this survey point" loading="lazy"
      referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  );
}

function ReadingCard({ label, observation }: { label: string; observation?: Observation }) {
  const width = observation?.usable_width_cm;
  return (
    <article className="reading-card">
      <h3>{label}</h3>
      {observation ? (
        <>
          <p className={width === 0 ? "reading-width blocked-width" : "reading-width"}>
            {width === null ? "Not measured" : `${width} cm`}
            {width === 0 && <span>Fully blocked</span>}
          </p>
          <dl className="reading-facts">
            <div>
              <dt>Capture time</dt>
              <dd><time dateTime={observation.captured_at}>{captureTime.format(new Date(observation.captured_at))} IST</time></dd>
            </div>
            <div>
              <dt>Blockage reason</dt>
              <dd>{observation.blockage_label || "Reason not recorded"}</dd>
            </div>
          </dl>
          <EvidencePhoto key={observation.public_photo_url} url={observation.public_photo_url} />
        </>
      ) : <p className="no-reading">No reading</p>}
    </article>
  );
}

function DemoVendingCase({ morning, evening, hasReadings }: {
  morning?: Observation;
  evening?: Observation;
  hasReadings: boolean;
}) {
  const slots = [morning && "Morning", evening && "Evening"].filter(Boolean);
  return (
    <section className="demo-case" aria-labelledby="demo-case-heading">
      <div className="demo-case-copy">
        <h2 id="demo-case-heading">Demo vending case</h2>
        <p>An illustrative stall beside P01.</p>
        <dl className="case-facts">
          <div><dt>Position</dt><dd>Along the frontage at Demo marker 01</dd></div>
          <div><dt>Stall size</dt><dd>90 cm wide × 75 cm deep</dd></div>
          <div>
            <dt>Available evidence</dt>
            <dd>{!hasReadings ? "Readings unavailable" : slots.length
              ? `${slots.join(" and ")} background readings`
              : "No readings for this date"}</dd>
          </div>
        </dl>
      </div>
      <div className="case-gap">
        <h3>Needs more evidence</h3>
        <p>Measure the clear passage with the proposed stall in place. The demo readings describe background conditions.</p>
      </div>
    </section>
  );
}

export function PublicSurvey() {
  const [activeCorridor, setActiveCorridor] = useState(corridorId);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [date, setDate] = useState(defaultSurveyDate);
  const [pointsResult, setPointsResult] = useState<Result<CorridorPoints>>();
  const [readingsResult, setReadingsResult] = useState<Result<CorridorObservations>>();
  const evidence = useRef<HTMLElement>(null);
  const isDemoCorridor = activeCorridor === demoCorridorId;
  const readingsKey = `${activeCorridor}/${date}`;

  useEffect(() => {
    const request = new AbortController();
    void getPublicData<CorridorPoints>(activeCorridor, "/points", request.signal)
      .then((data) => {
        if (!request.signal.aborted) setPointsResult({ key: activeCorridor, data });
      })
      .catch(() => {
        if (!request.signal.aborted) setPointsResult({ key: activeCorridor });
      });
    return () => request.abort();
  }, [activeCorridor]);

  useEffect(() => {
    if (!date) return;
    const request = new AbortController();
    const query = new URLSearchParams({ survey_date: date });
    void getPublicData<CorridorObservations>(activeCorridor, `/observations?${query}`, request.signal)
      .then((data) => {
        if (!request.signal.aborted) setReadingsResult({ key: readingsKey, data });
      })
      .catch(() => {
        if (!request.signal.aborted) setReadingsResult({ key: readingsKey });
      });
    return () => request.abort();
  }, [activeCorridor, date, readingsKey]);

  const points = pointsResult?.key === activeCorridor ? pointsResult : undefined;
  const data = points?.data;
  const point = data?.points.find((item) => item.id === selectedId) ??
    (isDemoCorridor ? data?.points.find((item) => item.point_code === "P01") : undefined) ??
    data?.points[0];
  const readings = readingsResult?.key === readingsKey ? readingsResult : undefined;
  const records = readings?.data?.observations;
  const pointReadings = records?.filter((item) => item.survey_point_id === point?.id && (!isDemoCorridor || item.is_demo));
  const morning = pointReadings?.find((item) => item.time_slot === "morning");
  const evening = pointReadings?.find((item) => item.time_slot === "evening");
  const isDemoSpot = isDemoCorridor && point?.point_code === "P01" && data?.corridor.is_demo;
  const parsedDate = new Date(`${date}T00:00:00Z`);

  const selectLocation = useCallback((id: number) => {
    setSelectedId(id);
    evidence.current?.focus({ preventScroll: true });
    evidence.current?.scrollIntoView({ block: "start" });
  }, []);

  function openCorridor(id: string) {
    setActiveCorridor(id);
    setDate(id === demoCorridorId ? demoSurveyDate : defaultSurveyDate);
    setSelectedId(null);
  }

  return (
    <div className="public-home">
      <section className="task-hero" aria-labelledby="home-heading">
        <p className="hero-context">Kanpur footpath survey</p>
        <h1 id="home-heading">How much room is there to walk?</h1>
        <p className="hero-description">Compare morning and evening readings at a proposed vending spot.</p>
        <a className="demo-action" href="#location-evidence" onClick={() => openCorridor(demoCorridorId)}>
          See a demo vending spot <span aria-hidden="true">↘</span>
        </a>
      </section>

      <section id="location-evidence" className="location-evidence" aria-labelledby="location-heading" tabIndex={-1} ref={evidence}>
        <div className="comparison-heading">
          <div>
            <h2 id="location-heading">{point?.landmark ?? "Location evidence"}</h2>
            {point && <p className="location-code">Point {point.point_code}</p>}
          </div>
          <div className="comparison-date">
            {(data?.corridor.is_demo || morning?.is_demo || evening?.is_demo) && <span className="demo-label">Demo data</span>}
            {date && !Number.isNaN(parsedDate.getTime()) && <time dateTime={date}>{surveyDay.format(parsedDate)} · IST</time>}
          </div>
        </div>

        {!points ? <p role="status">Loading survey locations…</p>
          : !data ? <p role="status">Survey locations are unavailable right now. Try refreshing the page.</p>
          : !point ? <p>No survey locations are available.</p>
          : !date ? <p>Choose a survey date below.</p>
          : !readings ? <p role="status">Loading readings…</p>
          : !records ? <p role="status">Readings for this date are unavailable right now.</p>
          : (
            <div className="reading-grid" aria-live="polite">
              <ReadingCard label="Morning" observation={morning} />
              <ReadingCard label="Evening" observation={evening} />
            </div>
          )}
      </section>

      {isDemoSpot && <DemoVendingCase morning={morning} evening={evening} hasReadings={Boolean(records)} />}

      <a className="browse-action" href="#survey-locations">Browse survey locations <span aria-hidden="true">↓</span></a>

      <section id="survey-locations" className="locations-panel" aria-labelledby="locations-heading" tabIndex={-1}>
        <div className="locations-heading">
          <div>
            <h2 id="locations-heading">Survey locations</h2>
            {data && <p>{data.corridor.name} · {data.corridor.road_side} side</p>}
          </div>
          <label className="date-control">
            <span>Survey date (IST)</span>
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
        </div>
        {corridorId !== demoCorridorId && (
          <div className="corridor-controls" role="group" aria-label="Corridor">
            <button type="button" aria-pressed={isDemoCorridor} onClick={() => openCorridor(demoCorridorId)}>Demo corridor</button>
            <button type="button" aria-pressed={!isDemoCorridor} onClick={() => openCorridor(corridorId)}>Pilot corridor</button>
          </div>
        )}
        <CorridorMap data={data ?? null} selectedId={point?.id ?? null} onSelect={selectLocation} />
        {!!data?.points.length && (
          <ul className="point-list">
            {data.points.map((item) => (
              <li key={item.id}>
                <button type="button" aria-pressed={item.id === point?.id} onClick={() => selectLocation(item.id)}>
                  <strong>{item.landmark}</strong>
                  <span>Point {item.point_code}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
