"use client";

import { useState, type FormEvent } from "react";
import type { Session } from "../survey/survey-api";
import {
  assessments, captureLabel, caseStatuses, message, readingKinds,
  reviewerApi, reviewerRequest, reviewerWrite, widthLabel,
  type CaseDetail, type CaseSummary, type Reading, type ReadingKind,
} from "./reviewer-api";

type CaseProps = {
  record: CaseDetail | null;
  readings: Reading[];
  session: Session;
  onSaved: (record: CaseDetail) => void;
};

function Tracking({ record, session, onSaved }: Required<Pick<CaseProps, "session" | "onSaved">> & {
  record: CaseDetail;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function track(data: Record<string, FormDataEntryValue>) {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      onSaved(await reviewerWrite<CaseDetail>(`/cases/${record.id}/tracking`, session, "POST", data));
      setSaved(true);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, status: string) {
    event.preventDefault();
    void track({ ...Object.fromEntries(new FormData(event.currentTarget)), status });
  }

  return (
    <section className="survey-card">
      <h2>Submission tracking</h2>
      {record.is_demo && <p><span className="demo-label">Demo data · Rehearsal tracking</span></p>}
      <p><strong>{caseStatuses[record.status]}</strong></p>
      <p>Record external submissions and authority responses here after they occur.</p>
      {record.status === "draft" && (
        <button type="button" disabled={busy} onClick={() => void track({ status: "ready_to_submit" })}>
          Mark ready to submit
        </button>
      )}
      {record.status === "ready_to_submit" && (
        <button type="button" disabled={busy} onClick={() => void track({ status: "draft" })}>Return to draft</button>
      )}
      {(record.status === "ready_to_submit" || record.status === "submitted") && (
        <form className="review-fields" onSubmit={(event) => submit(event, "submitted")}>
          <label>Submission date<input type="date" name="submitted_on" defaultValue={record.submitted_on ?? ""} required /></label>
          <label>Submission channel<input name="submission_channel" defaultValue={record.submission_channel ?? ""} maxLength={300} required /></label>
          <label>External submission reference<input name="submission_reference" defaultValue={record.submission_reference ?? ""} maxLength={2000} /></label>
          <button type="submit" disabled={busy}>Record external submission</button>
        </form>
      )}
      {record.status === "response_recorded" && (
        <p>Submission recorded for {record.submitted_on} via {record.submission_channel}
          {record.submission_reference && ` · ${record.submission_reference}`}
        </p>
      )}
      {(record.status === "submitted" || record.status === "response_recorded") && (
        <form className="review-fields" onSubmit={(event) => submit(event, "response_recorded")}>
          <h3>Authority response</h3>
          <label>Response date<input type="date" name="response_on" min={record.submitted_on ?? undefined} defaultValue={record.response_on ?? ""} required /></label>
          <label>Actual authority response<textarea name="authority_response" defaultValue={record.authority_response ?? ""} maxLength={2000} required /></label>
          <label>Official response reference<input name="authority_reference" defaultValue={record.authority_reference ?? ""} maxLength={2000} /></label>
          <button type="submit" disabled={busy}>Record authority response</button>
        </form>
      )}
      {saved && <p role="status">Tracking record saved locally.</p>}
      {error && <p className="survey-error" role="alert">{error}</p>}
    </section>
  );
}

function CaseEditor({ record, readings, session, onSaved }: CaseProps) {
  const [demo, setDemo] = useState(record?.is_demo ?? false);
  const [links, setLinks] = useState<Record<string, ReadingKind>>(
    () => Object.fromEntries(record?.links.map((row) => [row.id, row.reading_kind]) ?? []),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const verified = readings.filter((row) => row.verified_at && row.is_demo === demo);
  const hasMeasure = verified.some((row) => links[row.id] === "proposed_layout" && row.usable_width_cm !== null);

  function toggleEvidence(id: string, selected: boolean) {
    setLinks((current) => {
      const next = { ...current };
      if (selected) next[id] = "background";
      else delete next[id];
      return next;
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const payload = {
      ...Object.fromEntries(fields),
      stall_width_cm: Number(fields.get("stall_width_cm")),
      stall_depth_cm: Number(fields.get("stall_depth_cm")),
      vendor_consent: fields.has("vendor_consent"),
      is_demo: demo,
      links: Object.entries(links).map(([observation_id, reading_kind]) => ({ observation_id, reading_kind })),
    };
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const updated = await reviewerWrite<CaseDetail>(record ? `/cases/${record.id}` : "/cases", session, record ? "PUT" : "POST", payload);
      onSaved(updated);
      setSaved(true);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form className="survey-card" onSubmit={save}>
        <h2>{record ? "Vending case" : "New vending case"}</h2>
        <label>Proposed location<input name="proposed_location" defaultValue={record?.proposed_location} maxLength={300} required /></label>
        <label>
          Spot type
          <select name="spot_type" defaultValue={record?.spot_type ?? "current"}>
            <option value="current">Current spot</option><option value="alternative">Alternative spot</option>
          </select>
        </label>
        <div className="review-actions">
          <label>Stall width (cm)<input name="stall_width_cm" type="number" min={1} max={2147483647} step={1} defaultValue={record?.stall_width_cm} required /></label>
          <label>Stall depth (cm)<input name="stall_depth_cm" type="number" min={1} max={2147483647} step={1} defaultValue={record?.stall_depth_cm} required /></label>
        </div>
        <label>Placement<textarea name="placement" defaultValue={record?.placement} maxLength={300} required /></label>
        <label>Vending hours (IST)<input name="vending_hours" defaultValue={record?.vending_hours} placeholder="08:00–11:00" maxLength={300} required /></label>
        <label className="survey-check"><input type="checkbox" name="vendor_consent" defaultChecked={record?.vendor_consent} />Vendor consented to sharing the report</label>
        <label className="survey-check">
          <input type="checkbox" checked={demo} onChange={(event) => { setDemo(event.target.checked); setLinks({}); }} />
          Demo case with synthetic evidence
        </label>

        <fieldset className="survey-fields">
          <legend>Verified readings</legend>
          {!verified.length && <p>No verified {demo ? "demo" : "real"} readings are available to link.</p>}
          {verified.map((row) => (
            <div className="review-evidence" key={row.id}>
              <label className="survey-check">
                <input type="checkbox" checked={Boolean(links[row.id])} onChange={(event) => toggleEvidence(row.id, event.target.checked)} />
                {row.point_code} · {captureLabel(row.captured_at)} · {widthLabel(row.usable_width_cm)}
              </label>
              {links[row.id] && (
                <label>Reading represents
                  <select value={links[row.id]} onChange={(event) => setLinks({ ...links, [row.id]: event.target.value as ReadingKind })}>
                    {Object.entries(readingKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              )}
            </div>
          ))}
        </fieldset>

        <label>Reviewer assessment
          <select name="assessment" defaultValue={record?.assessment ?? "needs_more_evidence"}>
            {Object.entries(assessments).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {!hasMeasure && <p><strong>Needs more evidence.</strong> Measure usable walking width on site with the proposed footprint and placement marked out, during the proposed vending hours.</p>}
        <label>Assessment reason<textarea name="assessment_reason" defaultValue={record?.assessment_reason} maxLength={2000} /></label>
        <label>Evidence gaps<textarea name="evidence_gaps" defaultValue={record?.evidence_gaps} maxLength={2000} /></label>
        <p className="survey-context">Keep vendor contact details out of report fields.</p>
        {saved && <p role="status">Case saved.</p>}
        {error && <p className="survey-error" role="alert">{error}</p>}
        <button className="survey-primary" type="submit" disabled={busy}>Save case</button>
      </form>
      {record && (
        <>
          <section className="survey-card">
            <h2>Evidence report</h2>
            <p>{assessments[record.effective_assessment]}</p>
            {record.layout_gap && <p>{record.layout_gap}</p>}
            {record.is_demo || record.vendor_consent ? (
              <a className="review-report-link" href={`${reviewerApi}/cases/${record.id}/report`} target="_blank" rel="noreferrer">
                Open printable report
              </a>
            ) : <p>Record vendor consent and save the case to open its report for sharing.</p>}
          </section>
          <Tracking record={record} session={session} onSaved={onSaved} />
        </>
      )}
    </>
  );
}

export function VendingCases({ readings, initial, session }: { readings: Reading[]; initial: CaseSummary[]; session: Session }) {
  const [cases, setCases] = useState(initial);
  const [record, setRecord] = useState<CaseDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function open(id: string) {
    setError("");
    setLoading(true);
    try {
      setRecord(await reviewerRequest<CaseDetail>(`/cases/${id}`));
      setEditing(true);
      setEditorKey((current) => current + 1);
    } catch (error) {
      setError(message(error));
    } finally {
      setLoading(false);
    }
  }

  function saved(updated: CaseDetail) {
    setRecord(updated);
    setCases((current) => current.some((row) => row.id === updated.id)
      ? current.map((row) => row.id === updated.id ? updated : row)
      : [...current, updated]);
  }

  return (
    <>
      <section className="survey-card">
        <h2>Vending cases</h2>
        <button type="button" disabled={loading} onClick={() => {
          setError("");
          setRecord(null);
          setEditing(true);
          setEditorKey((current) => current + 1);
        }}>Create vending case</button>
        {cases.map((row) => (
          <button type="button" key={row.id} disabled={loading} onClick={() => void open(row.id)}>
            {row.proposed_location} · {caseStatuses[row.status]}{row.is_demo && " · Demo data"}
          </button>
        ))}
        {loading && <p role="status">Loading case…</p>}
        {error && <p className="survey-error" role="alert">{error}</p>}
      </section>
      {editing && <CaseEditor key={editorKey} record={record} readings={readings} session={session} onSaved={saved} />}
    </>
  );
}
