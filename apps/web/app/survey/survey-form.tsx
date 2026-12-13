"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { corridorId, type CorridorPoints, type TimeSlot } from "../public-data";
import {
  newSubmissionId,
  SurveyApiError,
  surveyRequest,
  uploadObservation,
  type Receipt,
  type Session,
} from "./survey-api";

import {Camera,ImagePlus,CheckCircle2} from "lucide-react"
const maxPhotoBytes = 10 * 1024 * 1024;
const imageFormats = "image/jpeg,image/png,image/webp";
const istClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function nowInIst() {
  const parts = Object.fromEntries(istClock.formatToParts(Date.now()).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

function defaultSlot(timestamp: string): TimeSlot {
  return Number(timestamp.slice(11, 13)) < 12 ? "morning" : "evening";
}

export function SurveyForm({ session, onExpired }: { session: Session | null; onExpired: () => void }) {
  const [points, setPoints] = useState<CorridorPoints | null>(null);
  const [pointsError, setPointsError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pointId, setPointId] = useState("");
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [capturedAt, setCapturedAt] = useState(nowInIst);
  const [slot, setSlot] = useState<TimeSlot>(() => defaultSlot(nowInIst()));
  const [notMeasured, setNotMeasured] = useState(false);
  const [width, setWidth] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [requestError, setRequestError] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const id = useRef<string | null>(null);
  const upload = useRef<AbortController | null>(null);
  const editedTime = useRef(false);
  const editedSlot = useRef(false);

  const email = session?.email;
  useEffect(() => {
    if (!email) return;
    const request = new AbortController();
    const query = new URLSearchParams({ corridor_id: corridorId });
    void surveyRequest<CorridorPoints>(`/points?${query}`, { signal: request.signal })
      .then((data) => {
        if (!request.signal.aborted) setPoints(data);
      })
      .catch(() => {
        if (!request.signal.aborted) setPointsError("Could not load the fixed survey points.");
      });
    return () => request.abort();
  }, [email, loadAttempt]);

  const preview = photo?.preview;
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  useEffect(() => () => upload.current?.abort(), []);

  function changed() {
    id.current = null;
    setErrors({});
    setRequestError("");
  }

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    changed();
    if (file.size > maxPhotoBytes) {
      setPhoto(null);
      setErrors({ photo: "Photo must be 10 MiB or smaller." });
      return;
    }
    setPhoto({ file, preview: URL.createObjectURL(file) });
    if (!editedTime.current) {
      const time = nowInIst();
      setCapturedAt(time);
      if (!editedSlot.current) setSlot(defaultSlot(time));
    }
  }

  function reset() {
    changed();
    setReceipt(null);
    setPhoto(null);
    setPointId("");
    const time = nowInIst();
    setCapturedAt(time);
    setSlot(defaultSlot(time));
    setNotMeasured(false);
    setWidth("");
    editedTime.current = false;
    editedSlot.current = false;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || upload.current) return;
    const issues: Record<string, string> = {};
    if (!pointId) issues.survey_point_id = "Choose a fixed survey point.";
    if (!photo) issues.photo = "Take or choose a photo.";
    if (!capturedAt || !Number.isFinite(Date.parse(`${capturedAt}+05:30`))) {
      issues.captured_at = "Enter a valid capture date and time.";
    }
    if (!notMeasured && (!/^[0-9]{1,10}$/.test(width) || Number(width) > 2_147_483_647)) {
      issues.usable_width_cm = "Enter a whole number of centimetres or choose Not measured.";
    }
    setErrors(issues);
    if (Object.keys(issues).length || !photo) return;

    id.current ??= newSubmissionId();
    const data = new FormData();
    data.set("submission_id", id.current);
    data.set("survey_point_id", pointId);
    data.set("captured_at", `${capturedAt}+05:30`);
    data.set("time_slot", slot);
    data.set("measurement", notMeasured ? "not_measured" : "measured");
    if (!notMeasured) data.set("usable_width_cm", width);
    data.set("photo", photo.file);

    const request = new AbortController();
    upload.current = request;
    setSubmitting(true);
    setUploadProgress(null);
    setRequestError("");
    try {
      const result = await uploadObservation(data, session.csrf_token, request.signal, setUploadProgress);
      setReceipt(result);
      setPhoto(null);
    } catch (error) {
      if (request.signal.aborted) return;
      if (error instanceof SurveyApiError && error.status === 401) {
        onExpired();
      } else if (error instanceof SurveyApiError && error.field) {
        setErrors({ [error.field]: error.message });
      } else {
        setRequestError(error instanceof Error ? error.message : "Could not submit. Try again.");
      }
    } finally {
      upload.current = null;
      setSubmitting(false);
    }
  }

  if (receipt) {
    return (
      <section className="survey-card" aria-labelledby="receipt-heading">
        <h2 id="receipt-heading"><CheckCircle2/> Pending review</h2>
        {points?.corridor.is_demo && <span className="demo-label">Demo data</span>}
        <p role="status">Observation submitted. The original photo is private.</p>
        <p>Observation ID <code>{receipt.observation_id}</code></p>
        <button className="survey-primary" type="button" onClick={reset}>Start another observation</button>
      </section>
    );
  }

  const point = points?.points.find((item) => String(item.id) === pointId);

  return (
    <form className="survey-card" onSubmit={submit} noValidate aria-labelledby="observation-heading">
      <h2 id="observation-heading">New observation</h2>
      <fieldset className="survey-fields" disabled={submitting}>
        {pointsError && (
          <p className="survey-error" role="alert">
            {pointsError}{" "}
            <button type="button" onClick={() => { setPointsError(""); setLoadAttempt(loadAttempt + 1); }}>Retry points</button>
          </p>
        )}
        {!points && !pointsError && <p role="status">Loading survey points…</p>}
        {points && (
          <p className="survey-context">{points.corridor.name} · {points.corridor.road_side} side
            {points.corridor.is_demo && <> · <strong>Demo data</strong></>}
          </p>
        )}
        <label>
          Fixed survey point
          <select value={pointId} disabled={!points?.points.length}
            aria-invalid={Boolean(errors.survey_point_id)} aria-describedby="point-details"
            onChange={(event) => { changed(); setPointId(event.target.value); }}>
            <option value="">Choose a point</option>
            {points?.points.map((item) => (
              <option key={item.id} value={item.id}>{item.point_code} · {item.landmark}</option>
            ))}
          </select>
        </label>
        <div id="point-details">
          {point && <p className="survey-context">{point.point_code} · {point.landmark}</p>}
          {points?.points.length === 0 && <p>No fixed points are available.</p>}
          {errors.survey_point_id && <p className="survey-error" role="alert">{errors.survey_point_id}</p>}
        </div>

        <div className="survey-photo">
          <h3>Photo</h3>
          <div className="survey-photo-controls">
            <label className="survey-file"><Camera/>Take photo<input type="file" accept={imageFormats} capture="environment" onChange={choosePhoto} /></label>
            <label className="survey-file"><ImagePlus/>{photo ? "Replace photo" : "Choose photo"}<input type="file" accept={imageFormats} onChange={choosePhoto} /></label>
          </div>
          <p className="survey-context">JPEG, PNG or WebP · up to 10 MiB</p>
          {photo && (
            // The browser previews the local file before upload.
            // eslint-disable-next-line @next/next/no-img-element
            <img className="survey-preview" src={photo.preview} alt="Selected survey photo preview" />
          )}
          {errors.photo && <p className="survey-error" role="alert">{errors.photo}</p>}
        </div>

        <label>
          Capture date and time (IST, UTC+05:30)
          <input type="datetime-local" step={1} value={capturedAt} aria-invalid={Boolean(errors.captured_at)}
            onChange={(event) => {
              changed();
              editedTime.current = true;
              setCapturedAt(event.target.value);
              if (!editedSlot.current && event.target.value) setSlot(defaultSlot(event.target.value));
            }} />
        </label>
        {errors.captured_at && <p className="survey-error" role="alert">{errors.captured_at}</p>}
        <label>
          Survey time slot
          <select value={slot} onChange={(event) => { changed(); editedSlot.current = true; setSlot(event.target.value as TimeSlot); }}>
            <option value="morning">Morning</option>
            <option value="evening">Evening</option>
          </select>
        </label>
        {errors.time_slot && <p className="survey-error" role="alert">{errors.time_slot}</p>}

        <label className="survey-check">
          <input type="checkbox" checked={notMeasured} onChange={(event) => { changed(); setNotMeasured(event.target.checked); }} />
          Not measured
        </label>
        {!notMeasured && (
          <label>
            Usable walking width (cm)
            <input type="text" inputMode="numeric" value={width} maxLength={10}
              aria-invalid={Boolean(errors.usable_width_cm)} aria-describedby="width-hint"
              onChange={(event) => { changed(); setWidth(event.target.value); }} />
          </label>
        )}
        <p id="width-hint" className="survey-context">Enter 0 cm for a measured complete blockage.</p>
        {errors.usable_width_cm && <p className="survey-error" role="alert">{errors.usable_width_cm}</p>}
      </fieldset>
      {Object.entries(errors).filter(([field]) => !["survey_point_id", "photo", "captured_at", "time_slot", "usable_width_cm"].includes(field))
        .map(([field, message]) => <p className="survey-error" role="alert" key={field}>{message}</p>)}
      {requestError && <p className="survey-error" role="alert">{requestError}</p>}
      {submitting && (
        <div role="status">
          <p>{uploadProgress === 100 ? "Saving observation…" : "Uploading photo…"}</p>
          <progress aria-label="Photo upload progress" max={100} value={uploadProgress ?? undefined} />
        </div>
      )}
      <button className="survey-primary" type="submit" disabled={submitting || !points?.points.length}>
        {submitting ? "Submitting…" : requestError ? "Retry submission" : "Submit for review"}
      </button>
    </form>
  );
}
