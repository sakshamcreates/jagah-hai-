"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "../survey/survey-api";
import {
  captureLabel,
  categories,
  message,
  reviewerApi,
  reviewerWrite,
  widthLabel,
  type Reading,
} from "./reviewer-api";

type ReviewProps = {
  reading: Reading;
  session: Session;
  onSaved: (reading: Reading) => void;
};

function ObservationReview({ reading, session, onSaved }: ReviewProps) {
  const [category, setCategory] = useState<keyof typeof categories>(
    reading.category ?? "cause_unclear",
  );
  const [note, setNote] = useState(reading.note ?? "");
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(
    null,
  );
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const path = `/observations/${reading.id}`;
  const previewUrl = photo?.preview;

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  async function save(
    action: string,
    method: string,
    data: unknown,
    success: string,
  ) {
    setBusy(true);
    setFeedback("");
    setError("");
    try {
      onSaved(
        await reviewerWrite<Reading>(path + action, session, method, data),
      );
      setFeedback(success);
      return true;
    } catch (error) {
      setError(message(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function attach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!photo || !checked) return;
    const form = new FormData();
    form.set("checked", "true");
    form.set("photo", photo.file);
    if (
      await save(
        "/redacted-photo",
        "PUT",
        form,
        "Checked redacted photo attached.",
      )
    ) {
      setPhoto(null);
      setChecked(false);
    }
  }

  return (
    <section className="survey-card" aria-labelledby="review-reading-heading">
      <h2 id="review-reading-heading">
        {reading.point_code} · {reading.landmark}
      </h2>
      <p>
        {reading.corridor_name} · {reading.road_side} side
      </p>
      <p>
        <time dateTime={reading.captured_at}>
          {captureLabel(reading.captured_at)}
        </time>{" "}
        · {reading.time_slot}
      </p>
      <p>
        <strong>Usable walking width</strong>{" "}
        {widthLabel(reading.usable_width_cm)}
      </p>
      {reading.is_demo && <span className="demo-label">Demo data</span>}
      <p>
        {reading.verified_at ? "Verified for case" : "Awaiting verification"} ·{" "}
        {reading.publication_status === "published"
          ? "Published on public map"
          : "Unpublished"}
      </p>
      {reading.has_original && (
        <figure className="review-photo">
          {/* Only the signed-in reviewer can fetch the private original. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={reviewerApi + path + "/original"}
            alt="Private original survey photo"
          />
          <figcaption>Private original</figcaption>
        </figure>
      )}

      <form
        className="review-fields"
        onSubmit={(event) => {
          event.preventDefault();
          void save(
            "/verification",
            "PUT",
            { category, note },
            "Verified for case.",
          );
        }}
      >
        <label>
          Obstruction category
          <select
            value={category}
            onChange={(event) =>
              setCategory(event.target.value as keyof typeof categories)
            }
          >
            {Object.entries(categories).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Private review note
          <textarea
            value={note}
            maxLength={2000}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <button type="submit" className="survey-primary" disabled={busy}>
          Verify for case
        </button>
      </form>

      {reading.verified_at && (
        <>
          <h3>Redacted photo for sharing</h3>
          {reading.redacted_at && (
            <figure className="review-photo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`${reviewerApi}${path}/redacted?v=${encodeURIComponent(reading.redacted_at)}`}
                alt="Approved redacted photo"
              />
              <figcaption>Approved redacted photo</figcaption>
            </figure>
          )}
          <form className="review-fields" onSubmit={attach}>
            <label>
              Attach separate redacted photo
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  setPhoto(
                    file ? { file, preview: URL.createObjectURL(file) } : null,
                  );
                  setChecked(false);
                }}
              />
            </label>
            {previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="survey-preview"
                src={previewUrl}
                alt="Redacted upload preview"
              />
            )}
            <label className="survey-check">
              <input
                type="checkbox"
                checked={checked}
                disabled={!photo}
                onChange={(event) => setChecked(event.target.checked)}
              />
              I checked this copy for identifying details
            </label>
            <button type="submit" disabled={busy || !photo || !checked}>
              Save checked photo
            </button>
          </form>
          <h3>Public map publication</h3>
          <div className="review-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void save(
                  "/publish",
                  "POST",
                  { include_photo: false },
                  "Published on public map without a photo.",
                )
              }
            >
              Publish without photo
            </button>
            <button
              type="button"
              disabled={busy || !reading.redacted_at}
              onClick={() =>
                void save(
                  "/publish",
                  "POST",
                  { include_photo: true },
                  "Published on public map with the checked photo.",
                )
              }
            >
              Publish with checked photo
            </button>
          </div>
        </>
      )}
      {feedback && <p role="status">{feedback}</p>}
      {error && (
        <p className="survey-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

import { SearchBox } from "../ui";
export function ObservationQueue({
  readings,
  session,
  onSaved,
}: {
  readings: Reading[];
  session: Session;
  onSaved: (reading: Reading) => void;
}) {
  const [id, setId] = useState("");
  const [query, filter] = useState(""),
    [pending, toggle] = useState(false);
  const rows = readings.filter(
    (r) =>
      (!pending || !r.verified_at) &&
      (r.point_code + " " + r.landmark)
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const selected = rows.find((reading) => reading.id === id) ?? rows[0];
  return (
    <>
      <section className="survey-card">
        <h2>Observation queue</h2>
        <SearchBox
          value={query}
          set={filter}
          placeholder="Search point or landmark"
        />
        <label className="survey-check">
          <input
            type="checkbox"
            checked={pending}
            onChange={() => toggle(!pending)}
          />
          Awaiting verification ·{" "}
          {readings.filter((r) => !r.verified_at).length}
        </label>
        {!rows.length ? (
          <p>No observations are available.</p>
        ) : (
          <label>
            Observation
            <select
              value={selected.id}
              onChange={(event) => setId(event.target.value)}
            >
              {rows.map((reading) => (
                <option key={reading.id} value={reading.id}>
                  {reading.point_code} · {captureLabel(reading.captured_at)} ·{" "}
                  {reading.verified_at ? "Verified" : "Awaiting verification"}
                  {reading.is_demo ? " · Demo data" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
      {selected && (
        <ObservationReview
          key={selected.id}
          reading={selected}
          session={session}
          onSaved={onSaved}
        />
      )}
    </>
  );
}
