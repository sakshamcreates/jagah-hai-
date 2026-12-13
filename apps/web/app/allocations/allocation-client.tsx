"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ReviewerAccess } from "../review/review-client";
import {
  message,
  reviewerRequest,
  reviewerWrite,
  type Reading,
} from "../review/reviewer-api";
import type { Session } from "../survey/survey-api";
import {
  allocationApi,
  formHours,
  statuses,
  simulation,
  type RequestSummary,
  type Spot,
  type SpotRequest,
  type WorkspaceData,
} from "./allocation-api";
import { HoursFields, Inventory } from "./inventory";
import { RequestFlow } from "./request-flow";

function NewRequest({
  session,
  onSaved,
}: {
  session: Session;
  onSaved: (request: SpotRequest) => void;
}) {
  const [summary, review] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (!summary.length) {
      review([
        "Vendor · " + fields.get("vendor_label"),
        "Area · " + fields.get("preferred_locality"),
        "Stall · " +
          fields.get("stall_width_cm") +
          " × " +
          fields.get("stall_depth_cm") +
          " cm",
        "Hours · " +
          fields.get("requested_start") +
          "–" +
          fields.get("requested_end") +
          " IST",
        "Request consent recorded · Report sharing " +
          (fields.has("report_consent") ? "allowed" : "withheld"),
      ]);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const request = await reviewerWrite<SpotRequest>(
        allocationApi + "/requests",
        session,
        "POST",
        {
          vendor_label: fields.get("vendor_label"),
          preferred_locality: fields.get("preferred_locality"),
          current_location: fields.get("current_location"),
          stall_width_cm: Number(fields.get("stall_width_cm")),
          stall_depth_cm: Number(fields.get("stall_depth_cm")),
          requested_hours: formHours(fields, "requested"),
          vendor_consent: fields.has("vendor_consent"),
          report_consent: fields.has("report_consent"),
        },
      );
      onSaved(request);
    } catch (error) {
      setError(message(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="survey-card"
      onSubmit={save}
      aria-label="New vending request"
    >
      <h2>{summary.length ? "Review request" : "Tell us what you need"}</h2>
      <fieldset className="survey-fields" hidden={!!summary.length}>
        <p className="survey-context">
          The vendor can start with a preferred locality and their stall
          requirements.
        </p>
        <label>
          Vendor name or private reference
          <input name="vendor_label" maxLength={160} required />
        </label>
        <label>
          Preferred locality
          <input name="preferred_locality" maxLength={160} required />
        </label>
        <label>
          Current stall location (optional)
          <input name="current_location" maxLength={1500} />
        </label>
        <div className="allocation-field-pair">
          <label>
            Stall width (cm)
            <input
              type="number"
              name="stall_width_cm"
              min={1}
              max={2147483647}
              step={1}
              required
            />
          </label>
          <label>
            Stall depth (cm)
            <input
              type="number"
              name="stall_depth_cm"
              min={1}
              max={2147483647}
              step={1}
              required
            />
          </label>
        </div>
        <HoursFields
          prefix="requested"
          startLabel="Requested start (IST)"
          endLabel="Requested end (IST)"
        />
        <label className="survey-check">
          <input type="checkbox" name="vendor_consent" required />
          The vendor consents to making this request
        </label>
        <label className="survey-check">
          <input type="checkbox" name="report_consent" />
          The vendor consents to sharing the evidence report
        </label>
      </fieldset>
      {!!summary.length && (
        <>
          {summary.map((s) => (
            <p key={s}>{s}</p>
          ))}
          <button type="button" onClick={() => review([])}>
            Edit details
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="survey-error">
          {error}
        </p>
      )}
      <button type="submit" className="survey-primary" disabled={saving}>
        {saving
          ? "Saving…"
          : summary.length
            ? "Save request"
            : "Review request"}
      </button>
    </form>
  );
}

function Workspace({ session }: { session: Session }) {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [tab, setTab] = useState<"requests" | "inventory">("requests");
  const [active, setActive] = useState<SpotRequest | null>(null);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void Promise.all([
      reviewerRequest<Spot[]>(allocationApi + "/spots", options),
      reviewerRequest<RequestSummary[]>(allocationApi + "/requests", options),
      reviewerRequest<Reading[]>("/observations", options),
    ])
      .then(([spots, requests, readings]) => {
        if (!controller.signal.aborted) setData({ spots, requests, readings });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(message(error));
      });
    return () => controller.abort();
  }, []);

  function saved(request: SpotRequest) {
    setActive(request);
    setData(
      (previous) =>
        previous && {
          ...previous,
          requests: previous.requests.some((item) => item.id === request.id)
            ? previous.requests.map((item) =>
                item.id === request.id ? request : item,
              )
            : [...previous.requests, request],
        },
    );
  }

  async function openRequest(id: string) {
    setOpening(true);
    setError("");
    try {
      setActive(
        await reviewerRequest<SpotRequest>(allocationApi + "/requests/" + id),
      );
    } catch (error) {
      setError(message(error));
    } finally {
      setOpening(false);
    }
  }

  return (
    <>
      {error && (
        <p className="survey-error" role="alert">
          {error}
        </p>
      )}
      {!data ? (
        !error && <p role="status">Loading spot requests…</p>
      ) : (
        <>
          <div
            className="review-actions"
            role="group"
            aria-label="Staff workspaces"
          >
            <button
              type="button"
              aria-pressed={tab === "requests"}
              onClick={() => setTab("requests")}
            >
              Requests
            </button>
            <button
              type="button"
              aria-pressed={tab === "inventory"}
              onClick={() => setTab("inventory")}
            >
              Inventory
            </button>
          </div>
          {tab === "inventory" ? (
            <Inventory
              spots={data.spots}
              session={session}
              onSaved={(spot) =>
                setData({
                  ...data,
                  spots: data.spots.some((item) => item.code === spot.code)
                    ? data.spots.map((item) =>
                        item.code === spot.code ? spot : item,
                      )
                    : [...data.spots, spot],
                })
              }
            />
          ) : (
            <div className="allocation-staff-grid">
              <section className="survey-card">
                <h2>Saved requests</h2>
                <button
                  type="button"
                  disabled={opening}
                  onClick={() => {
                    setError("");
                    setActive(null);
                  }}
                >
                  New request
                </button>
                {!data.requests.length && <p>No saved requests yet.</p>}
                <ul className="staff-list">
                  {data.requests.map((request) => (
                    <li key={request.id}>
                      <button
                        type="button"
                        disabled={opening}
                        aria-pressed={active?.id === request.id}
                        onClick={() => void openRequest(request.id)}
                      >
                        <strong>{request.vendor_label}</strong>
                        <span>
                          {request.preferred_locality} ·{" "}
                          {simulation(
                            active?.id === request.id ? active : request,
                            data.spots,
                          )
                            ? "Simulation · " +
                              (request.status === "allotted"
                                ? "Allotted"
                                : statuses[request.status])
                            : statuses[request.status]}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              <div>
                {active ? (
                  <RequestFlow
                    key={active.id}
                    request={active}
                    spots={data.spots}
                    readings={data.readings}
                    session={session}
                    onSaved={saved}
                  />
                ) : (
                  <NewRequest session={session} onSaved={saved} />
                )}
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function AllocationClient() {
  return (
    <ReviewerAccess>
      {(session) => <Workspace session={session} />}
    </ReviewerAccess>
  );
}
