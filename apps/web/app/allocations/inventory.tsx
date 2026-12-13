"use client";

import { useState, type FormEvent } from "react";
import { message, reviewerWrite } from "../review/reviewer-api";
import type { Session } from "../survey/survey-api";
import { allocationApi, availabilityLabels, formHours, hoursLabel, type Hours, type Spot } from "./allocation-api";

export function HoursFields({ prefix, startLabel, endLabel, value }: {
  prefix: string; startLabel: string; endLabel: string; value?: Hours | null;
}) {
  return (
    <div className="allocation-field-pair">
      <label>{startLabel}<input type="time" name={prefix + "_start"} defaultValue={value?.start} required /></label>
      <label>{endLabel}<input type="time" name={prefix + "_end"} defaultValue={value?.end} required /></label>
    </div>
  );
}

export function Inventory({ spots, session, onSaved }: {
  spots: Spot[]; session: Session; onSaved: (spot: Spot) => void;
}) {
  const [selection, setSelection] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selected = spots.find((spot) => spot.code === selection);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const data = {
      code: selected?.code ?? String(fields.get("code")).trim().toUpperCase(),
      landmark: fields.get("landmark"),
      locality: fields.get("locality"),
      latitude: Number(fields.get("latitude")),
      longitude: Number(fields.get("longitude")),
      footprint_width_cm: Number(fields.get("footprint_width_cm")),
      footprint_depth_cm: Number(fields.get("footprint_depth_cm")),
      permitted_hours: formHours(fields, "permitted"),
      availability: fields.get("availability"),
      authority_source: fields.get("authority_source"),
      confirmed_on: fields.get("confirmed_on") || null,
      is_demo: selected?.is_demo ?? fields.has("is_demo"),
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await reviewerWrite<Spot>(
        allocationApi + "/spots" + (selected ? "/" + encodeURIComponent(selected.code) : ""),
        session, selected ? "PUT" : "POST", data,
      );
      onSaved(saved);
      setSelection(saved.code);
      setNotice("Inventory spot saved.");
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="allocation-staff-grid">
      <section className="survey-card" aria-labelledby="inventory-list">
        <h2 id="inventory-list">Spot inventory</h2>
        <button type="button" onClick={() => { setSelection(""); setError(""); setNotice(""); }}>Add a spot</button>
        {spots.length === 0 && <p>No spots have been entered.</p>}
        <ul className="staff-list">
          {spots.map((spot) => (
            <li key={spot.code}>
              <button type="button" aria-pressed={spot.code === selection} onClick={() => { setSelection(spot.code); setError(""); setNotice(""); }}>
                <strong>{spot.landmark}</strong>
                <span>{spot.code} · {spot.locality}</span>
                <span>{spot.is_demo && "Demo · "}{availabilityLabels[spot.availability]}</span>
                <span>{hoursLabel(spot.permitted_hours)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {selection !== null && (
        <form className="survey-card" onSubmit={save} key={selection} aria-label="Inventory spot">
          <h2>{selected ? "Edit inventory spot" : "Add inventory spot"}</h2>
          <p className="survey-context">Use a documented authority list or reference. Leave availability unverified until it is confirmed.</p>
          <label>Spot code<input name="code" defaultValue={selected?.code} readOnly={!!selected} maxLength={24} pattern="[A-Za-z0-9][A-Za-z0-9\-]{0,23}" required /></label>
          <label>Landmark<input name="landmark" defaultValue={selected?.landmark} maxLength={160} required /></label>
          <label>Locality<input name="locality" defaultValue={selected?.locality} maxLength={160} required /></label>
          <div className="allocation-field-pair">
            <label>Latitude<input name="latitude" type="number" min={-90} max={90} step="any" defaultValue={selected?.latitude} required /></label>
            <label>Longitude<input name="longitude" type="number" min={-180} max={180} step="any" defaultValue={selected?.longitude} required /></label>
            <label>Usable width (cm)<input name="footprint_width_cm" type="number" min={1} max={2147483647} step={1} defaultValue={selected?.footprint_width_cm} required /></label>
            <label>Usable depth (cm)<input name="footprint_depth_cm" type="number" min={1} max={2147483647} step={1} defaultValue={selected?.footprint_depth_cm} required /></label>
          </div>
          <HoursFields prefix="permitted" startLabel="Permitted start (IST)" endLabel="Permitted end (IST)" value={selected?.permitted_hours} />
          <label>Availability
            <select name="availability" defaultValue={selected?.availability ?? "unverified"}>
              {Object.entries(availabilityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label>Authority source or reference<input name="authority_source" defaultValue={selected?.authority_source} maxLength={160} required /></label>
          <label>Date last confirmed<input name="confirmed_on" type="date" defaultValue={selected?.confirmed_on ?? ""} /></label>
          <label className="survey-check"><input name="is_demo" type="checkbox" defaultChecked={selected?.is_demo} disabled={!!selected} />Demo spot</label>
          {notice && <p role="status">{notice}</p>}
          {error && <p className="survey-error" role="alert">{error}</p>}
          <button type="submit" className="survey-primary" disabled={busy}>Save inventory spot</button>
        </form>
      )}
    </div>
  );
}
