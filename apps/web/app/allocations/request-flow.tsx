"use client";

import { useMemo, useState, type FormEvent } from "react";
import { SpotMap } from "../spot-map";
import {
  assessments,
  captureLabel,
  message,
  readingKinds,
  reviewerApi,
  reviewerRequest,
  reviewerWrite,
  widthLabel,
  type Reading,
  type ReadingKind,
} from "../review/reviewer-api";
import type { Session } from "../survey/survey-api";
import {
  allocationApi,
  availabilityLabels,
  formHours,
  hoursLabel,
  statuses,
  simulation,
  type Outcome,
  type ShortlistItem,
  type Spot,
  type SpotRequest,
} from "./allocation-api";
import { HoursFields } from "./inventory";

export function RequestFlow({
  request,
  spots,
  readings,
  session,
  onSaved,
}: {
  request: SpotRequest;
  spots: Spot[];
  readings: Reading[];
  session: Session;
  onSaved: (request: SpotRequest) => void;
}) {
  const [candidates, setCandidates] = useState<ShortlistItem[]>();
  const [compared, setCompared] = useState<string[]>([]);
  const [choice, setChoice] = useState("");
  const [focus, setFocus] = useState("");
  const [links, setLinks] = useState<Record<string, ReadingKind>>(() =>
    Object.fromEntries(
      request.evidence?.links.map((row) => [row.id, row.reading_kind]) ?? [],
    ),
  );
  const [outcome, setOutcome] = useState<Outcome>("allotted");
  const [correcting, setCorrecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = allocationApi + "/requests/" + request.id;
  const canRecommend = [
    "requested",
    "recommended",
    "more_evidence",
    "alternative_offered",
  ].includes(request.status);
  const canDecide =
    ["submitted", "more_evidence", "alternative_offered"].includes(
      request.status,
    ) ||
    (request.status === "allotted" && correcting);
  const verified = readings.filter(
    (reading) => reading.verified_at && !reading.is_demo,
  );
  const hasLayout = verified.some(
    (reading) =>
      links[reading.id] === "proposed_layout" &&
      reading.usable_width_cm !== null,
  );
  const markers = useMemo(
    () =>
      candidates?.map(({ spot }) => ({
        code: spot.code,
        landmark: spot.landmark,
        latitude: spot.latitude,
        longitude: spot.longitude,
      })) ?? [],
    [candidates],
  );

  async function find() {
    setBusy(true);
    setError("");
    try {
      setCandidates(
        await reviewerRequest<ShortlistItem[]>(path + "/candidates"),
      );
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  async function save(action: string, data: unknown) {
    setBusy(true);
    setError("");
    try {
      onSaved(
        await reviewerWrite<SpotRequest>(
          path + "/" + action,
          session,
          "POST",
          data,
        ),
      );
      if (action === "recommendation") {
        setChoice("");
        setCandidates(undefined);
      }
      if (action === "decision") setCorrecting(false);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  function recommend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save("recommendation", {
      ...Object.fromEntries(new FormData(event.currentTarget)),
      spot_code: choice,
      links: Object.entries(links).map(([observation_id, reading_kind]) => ({
        observation_id,
        reading_kind,
      })),
    });
  }

  const decision = request.decision;
  const simulated = simulation(request, spots);
  const historical = !!request.submitted_on || !!decision;

  return (
    <div className="request-flow">
      <section className="survey-card" aria-label="Request status">
        <div className="steps">
          {[
            "Request created",
            "Evidence review",
            "Recommendation",
            "External submission",
            "Authority response",
          ].map((s, i) => (
            <span
              key={s}
              data-done={
                !![
                  true,
                  request.evidence?.links.length,
                  request.recommended_code,
                  request.submitted_on,
                  decision,
                ][i]
              }
            >
              {[
                true,
                request.evidence?.links.length,
                request.recommended_code,
                request.submitted_on,
                decision,
              ][i]
                ? "✓ "
                : i + 1 + " · "}
              {s}
            </span>
          ))}
        </div>
        <h2>{request.vendor_label}</h2>
        <p>
          <strong>
            {simulated ? "Simulation · " : ""}
            {simulated && request.status === "allotted"
              ? "Allotted"
              : statuses[request.status]}
          </strong>
        </p>
        <p>
          {request.preferred_locality} · {request.stall_width_cm} ×{" "}
          {request.stall_depth_cm} cm · {hoursLabel(request.requested_hours)}
        </p>
        {request.current_location && (
          <p>Current location: {request.current_location}</p>
        )}
        {canRecommend && (
          <button
            type="button"
            className="survey-primary"
            onClick={() => void find()}
            disabled={busy}
          >
            Find candidate spots
          </button>
        )}
        {error && (
          <p className="survey-error" role="alert">
            {error}
          </p>
        )}
      </section>

      {canRecommend && candidates && (
        <section className="survey-card">
          <h2>Explore suitable locations</h2>
          <p>Compare up to two spots in {request.preferred_locality}.</p>
          {candidates.length === 0 && (
            <p>No inventory spots match this locality.</p>
          )}
          {markers.length > 0 && (
            <SpotMap points={markers} active={focus} pick={setFocus} />
          )}
          <ul className="staff-list">
            {candidates.map(({ spot, reasons, can_recommend }) => (
              <li
                className="candidate-row"
                key={spot.code}
                data-focused={focus === spot.code}
              >
                <button
                  aria-pressed={focus === spot.code}
                  onClick={() => setFocus(spot.code)}
                >
                  {markers.findIndex((m) => m.code === spot.code) + 1} ·{" "}
                  {spot.landmark}
                </button>
                <span>
                  {spot.footprint_width_cm} × {spot.footprint_depth_cm} cm ·{" "}
                  {hoursLabel(spot.permitted_hours)}
                </span>
                <span>
                  {spot.code} · {availabilityLabels[spot.availability]}
                </span>
                <span>{reasons.join(" · ")}</span>
                <label className="survey-check">
                  <input
                    type="checkbox"
                    checked={compared.includes(spot.code)}
                    disabled={
                      compared.length >= 2 && !compared.includes(spot.code)
                    }
                    onChange={(event) => {
                      setFocus(spot.code);
                      setCompared(
                        event.target.checked
                          ? [...compared, spot.code]
                          : compared.filter((item) => item !== spot.code),
                      );
                    }}
                  />
                  Compare {spot.landmark}
                </label>
                {can_recommend && (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        choice !== spot.code &&
                        request.recommended_code !== spot.code
                      )
                        setLinks({});
                      setChoice(spot.code);
                      setFocus(spot.code);
                    }}
                  >
                    Recommend {spot.landmark}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!!compared.length && (
            <div
              className="demo-candidate-grid"
              aria-label="Candidate comparison"
            >
              {candidates
                .filter(({ spot }) => compared.includes(spot.code))
                .map(({ spot, footprint_fits, hours_fit, hours_available }) => (
                  <article key={spot.code}>
                    <h3>{spot.landmark}</h3>
                    <p>
                      {spot.footprint_width_cm} × {spot.footprint_depth_cm} cm ·{" "}
                      {footprint_fits
                        ? "Stall fits"
                        : "Stall exceeds footprint"}
                    </p>
                    <p>
                      {hoursLabel(spot.permitted_hours)} ·{" "}
                      {hours_fit ? "Hours fit" : "Hours exceed permission"}
                    </p>
                    <p>
                      {hours_available
                        ? "Available in the inventory"
                        : "Verify availability or check overlap"}
                    </p>
                    {request.recommended_code === spot.code &&
                    request.evidence ? (
                      <>
                        <p>
                          {assessments[request.evidence.effective_assessment]} ·{" "}
                          {request.evidence.assessment_reason}
                        </p>
                        {request.evidence.links.map((r) => (
                          <p key={r.id}>
                            {readingKinds[r.reading_kind]} ·{" "}
                            {widthLabel(r.usable_width_cm)}
                          </p>
                        ))}
                      </>
                    ) : (
                      <p>
                        Passage unknown · No evidence linked to this request for
                        this spot.
                      </p>
                    )}
                    <p>
                      {spot.authority_source}
                      {spot.confirmed_on && ` · Confirmed ${spot.confirmed_on}`}
                    </p>
                  </article>
                ))}
            </div>
          )}
        </section>
      )}

      {canRecommend && choice && (
        <form className="survey-card" onSubmit={recommend}>
          <h2>Prepare recommendation</h2>
          <p>
            {
              candidates?.find((item) => item.spot.code === choice)?.spot
                .landmark
            }
          </p>
          <label>
            Proposed placement
            <input name="placement" maxLength={160} required />
          </label>
          <fieldset className="survey-fields">
            <legend>Verified observations</legend>
            {!verified.length && (
              <p>No verified field observations are available.</p>
            )}
            {verified.map((reading) => (
              <div key={reading.id} className="review-evidence">
                <label className="survey-check">
                  <input
                    type="checkbox"
                    checked={!!links[reading.id]}
                    onChange={(event) => {
                      const next = { ...links };
                      if (event.target.checked) next[reading.id] = "background";
                      else delete next[reading.id];
                      setLinks(next);
                    }}
                  />
                  {reading.landmark} · {captureLabel(reading.captured_at)} ·{" "}
                  {widthLabel(reading.usable_width_cm)}
                </label>
                {links[reading.id] && (
                  <label>
                    Reading represents
                    <select
                      value={links[reading.id]}
                      onChange={(event) =>
                        setLinks({
                          ...links,
                          [reading.id]: event.target.value as ReadingKind,
                        })
                      }
                    >
                      {Object.entries(readingKinds).map(([key, value]) => (
                        <option key={key} value={key}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            ))}
          </fieldset>
          {!hasLayout && (
            <p>
              <strong>Needs more evidence.</strong> Measure clear walking
              passage with the proposed stall layout marked on site.
            </p>
          )}
          <label>
            Reviewer assessment
            <select name="assessment">
              {Object.entries(assessments).map(([key, value]) => (
                <option key={key} value={key}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label>
            Assessment reason
            <textarea name="assessment_reason" maxLength={1500} />
          </label>
          <label>
            Evidence gaps
            <textarea name="evidence_gaps" maxLength={1500} />
          </label>
          {error && <p className="survey-error">{error}</p>}
          <button type="submit" className="survey-primary" disabled={busy}>
            Save recommendation
          </button>
        </form>
      )}

      {request.status === "recommended" && (
        <form
          className="survey-card"
          onSubmit={(event) => {
            event.preventDefault();
            void save(
              "submission",
              Object.fromEntries(new FormData(event.currentTarget)),
            );
          }}
        >
          <h2>External submission</h2>
          <label>
            Submission date
            <input name="submitted_on" type="date" required />
          </label>
          <label>
            Submission channel
            <input name="submission_channel" maxLength={160} required />
          </label>
          <label>
            External reference (optional)
            <input name="submission_reference" maxLength={1500} />
          </label>
          <button type="submit" className="survey-primary" disabled={busy}>
            Record external submission
          </button>
        </form>
      )}

      {request.submitted_on && (
        <p className="allocation-submitted">
          Submitted {request.submitted_on} via {request.submission_channel}
          {request.submission_reference && ` · ${request.submission_reference}`}
        </p>
      )}

      {decision && request.status === "allotted" && decision.approved_hours && (
        <section
          className="allocation-outcome"
          aria-label="Vendor allocation outcome"
        >
          <p className="allocation-context">
            {simulated ? "Simulated allotment" : "Recorded authority allotment"}{" "}
            · {decision.decision_on}
          </p>
          <h2>Your vending spot: {decision.landmark}</h2>
          {spots.some((s) => s.code === decision.spot_code) && (
            <SpotMap
              points={spots.filter((s) => s.code === decision.spot_code)}
              active={decision.spot_code || ""}
            />
          )}
          <dl>
            <div>
              <dt>Requested stall</dt>
              <dd>
                {request.stall_width_cm} × {request.stall_depth_cm} cm
              </dd>
            </div>
            <div>
              <dt>Spot and locality</dt>
              <dd>
                {decision.spot_code} · {decision.locality}
              </dd>
            </div>
            <div>
              <dt>Approved hours</dt>
              <dd>{hoursLabel(decision.approved_hours)}</dd>
            </div>
            <div>
              <dt>Conditions</dt>
              <dd>{decision.conditions || "None recorded"}</dd>
            </div>
            <div>
              <dt>Authority and official reference</dt>
              <dd>
                {decision.authority} · {decision.official_reference}
              </dd>
            </div>
            {decision.certificate_reference && (
              <div>
                <dt>Certificate of Vending reference</dt>
                <dd>{decision.certificate_reference}</dd>
              </div>
            )}
          </dl>
          <a
            className="allocation-primary"
            href={reviewerApi + path + "/summary"}
            target="_blank"
            rel="noreferrer"
          >
            Open private vendor summary
          </a>
          {!correcting && (
            <button type="button" onClick={() => setCorrecting(true)}>
              Record updated authority decision
            </button>
          )}
        </section>
      )}

      {decision && request.status !== "allotted" && (
        <section className="survey-card">
          <h2>
            {simulated
              ? "Simulated authority response"
              : "Recorded authority response"}
          </h2>
          <p>
            {statuses[decision.outcome]} · {decision.decision_on} ·{" "}
            {decision.authority}
            {decision.official_reference && ` · ${decision.official_reference}`}
          </p>
          {decision.landmark && (
            <p>
              {decision.landmark} · {decision.spot_code}
            </p>
          )}
          {decision.conditions && <p>{decision.conditions}</p>}
        </section>
      )}

      {request.evidence && (
        <details className="survey-card" open={!historical}>
          <summary>
            {historical
              ? "Earlier assessment and evidence at recommendation"
              : "Current recommendation and evidence"}
          </summary>
          <p>{request.evidence.assessment_reason}</p>
          {request.evidence.evidence_gaps && (
            <p>
              {historical ? "Gaps recorded then" : "Current gaps"} ·{" "}
              {request.evidence.evidence_gaps}
            </p>
          )}
          <p>{request.evidence.proposed_location}</p>
          <p>
            <strong>
              {assessments[request.evidence.effective_assessment]}
            </strong>
          </p>
          {request.evidence.layout_gap && <p>{request.evidence.layout_gap}</p>}
          {request.evidence.links.map((reading) => (
            <p key={reading.id}>
              {reading.landmark} · {widthLabel(reading.usable_width_cm)} ·{" "}
              {readingKinds[reading.reading_kind]}
            </p>
          ))}
          {request.report_consent && (
            <a
              className="review-report-link"
              target="_blank"
              rel="noreferrer"
              href={
                reviewerApi + "/cases/" + request.evidence_case_id + "/report"
              }
            >
              Open evidence report
            </a>
          )}
        </details>
      )}

      {canDecide && (
        <form
          className="survey-card"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            void save("decision", {
              outcome,
              decision_on: fields.get("decision_on"),
              authority: fields.get("authority"),
              official_reference: fields.get("official_reference"),
              spot_code: fields.get("spot_code") || null,
              approved_hours:
                outcome === "allotted" ? formHours(fields, "approved") : null,
              conditions: fields.get("conditions"),
              certificate_reference: fields.get("certificate_reference") || "",
            });
          }}
        >
          <h2>Record authority decision</h2>
          <p className="survey-context">
            Enter the decision already issued by the responsible authority.
          </p>
          {!correcting && (
            <label>
              Authority outcome
              <select
                value={outcome}
                onChange={(event) => setOutcome(event.target.value as Outcome)}
              >
                {(
                  [
                    "allotted",
                    "more_evidence",
                    "rejected",
                    "alternative_offered",
                  ] as const
                ).map((key) => (
                  <option key={key} value={key}>
                    {statuses[key]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Decision date
            <input
              name="decision_on"
              type="date"
              min={request.submitted_on ?? undefined}
              required
            />
          </label>
          <label>
            Authority
            <input name="authority" maxLength={160} required />
          </label>
          <label>
            Official decision reference
            <input
              name="official_reference"
              maxLength={1500}
              required={outcome === "allotted"}
            />
          </label>
          {(outcome === "allotted" || outcome === "alternative_offered") && (
            <label>
              Selected spot
              <select
                name="spot_code"
                defaultValue={
                  decision?.spot_code ?? request.recommended_code ?? ""
                }
                required
              >
                <option value="">Choose a spot</option>
                {spots
                  .filter((spot) => !spot.is_demo)
                  .map((spot) => (
                    <option key={spot.code} value={spot.code}>
                      {spot.landmark} · {spot.code}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {outcome === "allotted" && (
            <>
              <HoursFields
                prefix="approved"
                startLabel="Approved start (IST)"
                endLabel="Approved end (IST)"
                value={decision?.approved_hours ?? request.requested_hours}
              />
              <label>
                Certificate of Vending reference (if issued)
                <input name="certificate_reference" maxLength={1500} />
              </label>
            </>
          )}
          <label>
            {outcome === "allotted"
              ? "Approved conditions"
              : "Authority response"}
            <textarea
              name="conditions"
              maxLength={1500}
              required={outcome === "more_evidence" || outcome === "rejected"}
            />
          </label>
          {error && <p className="survey-error">{error}</p>}
          <button type="submit" className="survey-primary" disabled={busy}>
            Save authority decision
          </button>
        </form>
      )}
    </div>
  );
}
