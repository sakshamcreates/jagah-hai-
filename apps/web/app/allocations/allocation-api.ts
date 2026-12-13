import type { CaseDetail, Reading } from "../review/reviewer-api";

export type Hours = { start: string; end: string };
export type Availability = "confirmed" | "unverified" | "unavailable";
export type Outcome =
  "allotted" | "more_evidence" | "rejected" | "alternative_offered";
export type RequestStatus = "requested" | "recommended" | "submitted" | Outcome;
export type Spot = {
  code: string;
  landmark: string;
  locality: string;
  latitude: number;
  longitude: number;
  footprint_width_cm: number;
  footprint_depth_cm: number;
  permitted_hours: Hours;
  availability: Availability;
  authority_source: string;
  confirmed_on: string | null;
  is_demo: boolean;
};
export type ShortlistItem = {
  spot: Spot;
  footprint_fits: boolean;
  hours_fit: boolean;
  hours_available: boolean;
  can_recommend: boolean;
  reasons: string[];
};
export type Decision = {
  outcome: Outcome;
  decision_on: string;
  authority: string;
  official_reference: string;
  spot_code: string | null;
  landmark: string | null;
  locality: string | null;
  approved_hours: Hours | null;
  conditions: string;
  certificate_reference: string;
};
export type RequestSummary = {
  id: string;
  vendor_label: string;
  preferred_locality: string;
  status: RequestStatus;
};
export type SpotRequest = RequestSummary & {
  current_location: string;
  stall_width_cm: number;
  stall_depth_cm: number;
  requested_hours: Hours;
  report_consent: boolean;
  recommended_code: string | null;
  evidence_case_id: string | null;
  evidence: CaseDetail | null;
  submitted_on: string | null;
  submission_channel: string | null;
  submission_reference: string | null;
  decision: Decision | null;
};
export type WorkspaceData = {
  spots: Spot[];
  requests: RequestSummary[];
  readings: Reading[];
};

export const allocationApi = "/allocations";

export const statuses: Record<RequestStatus, string> = {
  requested: "Requested",
  recommended: "Recommended",
  submitted: "Submitted",
  allotted: "Officially allotted",
  more_evidence: "More evidence requested",
  rejected: "Rejected",
  alternative_offered: "Alternative spot offered",
};

export const availabilityLabels: Record<Availability, string> = {
  confirmed: "Confirmed",
  unverified: "Unverified · Availability unknown",
  unavailable: "Occupied or unavailable",
};

export function hoursLabel(hours: Hours) {
  return `${hours.start}–${hours.end} IST${hours.start > hours.end ? " (ends next day)" : ""}`;
}

export function formHours(form: FormData, prefix: string) {
  return { start: form.get(prefix + "_start"), end: form.get(prefix + "_end") };
}

// List responses omit the decision and case. Only use explicit rehearsal markers.
export function simulation(
  request: RequestSummary & Partial<SpotRequest>,
  spots: Spot[] = [],
) {
  const d = request.decision;
  const spot = spots.find(
    (s) => s.code === (d?.spot_code ?? request.recommended_code),
  );
  return (
    request.evidence?.is_demo ||
    spot?.is_demo ||
    [
      request.vendor_label,
      request.preferred_locality,
      request.submission_channel,
      request.submission_reference,
      d?.authority,
      d?.official_reference,
      spot?.authority_source,
    ].some(
      (v) =>
        v &&
        /^(?:qa|demo|test|simulation|simulated|rehearsal)(?:\b|_)/i.test(
          v.trim(),
        ),
    )
  );
}
