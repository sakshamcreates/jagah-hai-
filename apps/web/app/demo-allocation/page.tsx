"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Coffee, ArrowRight } from "lucide-react";
import { demoCorridorId } from "../public-data";
import { SpotMap } from "../spot-map";
import type { WalkData } from "../walkability-types";
import { Loading, Notice, Confirm } from "../ui";
export default function Demo() {
  const [data, set] = useState<WalkData>(),
    [error, fail] = useState(false),
    [step, next] = useState(0),
    [area, choose] = useState(""),
    [start, time] = useState(9),
    [focus, pick] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/v1/walkability/" + demoCorridorId + "?survey_date=2026-06-02", {
      signal: ctrl.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(set)
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      });
    return () => ctrl.abort();
  }, []);
  const spots =
    data?.spots
      .filter(
        (s) => s.is_demo && ["DEMO-WALK-A", "DEMO-WALK-B"].includes(s.code),
      )
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((s) => ({ ...s, landmark: "Spot " + s.code.slice(-1) })) || [];
  const chosen =
    step < 2 ? spots.find((s) => s.code === focus) || spots[1] : spots[1];
  const fit = (s: WalkData["spots"][number]) =>
    s.footprint_width_cm >= 90 && s.footprint_depth_cm >= 75;
  const covers = (s: WalkData["spots"][number]) =>
    s.permitted_start <= start * 60 && s.permitted_end >= (start + 3) * 60;
  const recommended = spots.length === 2 && fit(spots[1]) && covers(spots[1]);
  const clock = (m: number) =>
    Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0");

  const hours = start + ":00–" + (start + 3) + ":00 IST";
  const titles = [
    "A chai vendor needs a spot",
    "Compare two locations",
    "Why recommend Spot B?",
    "Simulated decision",
  ];
  return (
    <div className="journey">
      <div className="over">
        <Coffee />
        Chai vendor · Step {step + 1} of 4<em>Demo data · Simulation</em>
      </div>
      <h1>{titles[step]}</h1>
      {error || (data && spots.length !== 2) ? (
        <Notice error>
          Demo locations unavailable. <Link href="/">Explore the map</Link>
        </Notice>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          {!step ? (
            <form
              className="survey-card"
              onSubmit={(e) => {
                e.preventDefault();
                next(1);
                window.scrollTo(0, 0);
              }}
            >
              <SpotMap points={spots} active={chosen.code} pick={pick} />
              <p>
                Help a chai vendor find space for a 90 × 75 cm cart in Kanpur.
              </p>
              <label>
                Preferred area
                <select
                  required
                  value={area}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Choose an area</option>
                  <option>North footpath · Kanpur pilot</option>
                </select>
              </label>
              <label>
                Vending hours
                <select
                  value={start}
                  onChange={(e) => time(Number(e.target.value))}
                >
                  {[9, 12, 15].map((t) => (
                    <option value={t} key={t}>
                      {t}:00–{t + 3}:00 IST
                    </option>
                  ))}
                </select>
              </label>
              <button className="survey-primary">
                Compare spots <ArrowRight />
              </button>
            </form>
          ) : (
            <>
              <SpotMap
                points={step === 1 ? spots : [chosen]}
                active={chosen.code}
                pick={step === 1 ? pick : undefined}
              />
              {step === 1 ? (
                <>
                  <div className="choices">
                    {spots.map((s, i) => {
                      const seg = data.segments.find(
                        (t) => t.id === s.segment_id,
                      );
                      return (
                        <button
                          key={s.code}
                          aria-pressed={chosen === s}
                          onClick={() => pick(s.code)}
                        >
                          <strong>{s.landmark}</strong>
                          <span>
                            {s.footprint_width_cm} × {s.footprint_depth_cm} cm ·
                            {fit(s) ? "Fits" : "Too small"}
                          </span>
                          <span>
                            {clock(s.permitted_start)}–{clock(s.permitted_end)}{" "}
                            · {covers(s) ? "Hours fit" : "Hours conflict"}
                          </span>
                          <b>
                            {i
                              ? "Documented availability"
                              : "Needs verification"}
                          </b>
                          <small>Background · 2 Jun 2026</small>
                          {(["morning", "evening"] as const).map((t) => {
                            const r = seg?.slots[t];
                            return (
                              <span key={t}>
                                {t} ·{" "}
                                {r?.observation
                                  ? r.observation.usable_width_cm === null
                                    ? "Not measured"
                                    : r.observation.usable_width_cm + " cm"
                                  : "No reading"}
                              </span>
                            );
                          })}
                        </button>
                      );
                    })}
                  </div>
                  <Notice>
                    {recommended
                      ? "Spot A still needs verification. Spot B has a fictional availability record and a separate cart-layout reading."
                      : "Spot B does not match this request. Go back to adjust the hours."}
                  </Notice>
                </>
              ) : step === 2 ? (
                <>
                  <p>
                    {area} · {hours}
                  </p>
                  <h2>Spot B · Fictional evidence</h2>
                  <p>
                    <strong>Availability documented</strong> · Demo register
                    B-02 lists {clock(chosen.permitted_start)}–
                    {clock(chosen.permitted_end)} IST, covering the requested
                    shift.
                  </p>
                  <p>
                    <strong>Cart fits</strong> · The 90 × 75 cm cart fits the{" "}
                    {chosen.footprint_width_cm} × {chosen.footprint_depth_cm} cm
                    footprint.
                  </p>
                  <Notice>
                    <div>
                      <strong>
                        125 cm clear with the proposed cart in place
                      </strong>
                      <br />
                      Fictional layout measurement · 2 June 2026. Separate from
                      the background survey.
                    </div>
                  </Notice>
                  <p>
                    Recommend Spot B because the shift and cart fit,
                    availability is documented and the layout was measured. Spot
                    A lacks that verification.
                  </p>
                </>
              ) : (
                <Confirm
                  title={
                    "Illustrative allotment · Spot " + chosen.code.slice(-1)
                  }
                >
                  <b>{chosen.landmark}</b>
                  <span>{hours} · 90 × 75 cm</span>Keep the marked walking
                  passage clear. This fictional outcome has no official
                  standing.
                  <Link href="/allocations">Find a spot with staff</Link>
                </Confirm>
              )}
              <div className="review-actions">
                <button
                  onClick={() => {
                    next(step - 1);
                    window.scrollTo(0, 0);
                  }}
                >
                  Back
                </button>
                <button
                  className="cta"
                  disabled={step === 1 && !recommended}
                  onClick={() => {
                    next((step + 1) % 4);
                    window.scrollTo(0, 0);
                  }}
                >
                  {
                    [
                      "",
                      "See Spot B evidence",
                      "See simulated decision",
                      "Restart demo",
                    ][step]
                  }
                  <ArrowRight />
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
