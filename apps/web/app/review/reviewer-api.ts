import { apiRequest, type Session } from "../survey/survey-api";

export const reviewerApi = "/api/v1/reviewer";

export function reviewerRequest<T>(path: string, options?: RequestInit) {
  return apiRequest<T>(reviewerApi + path, options);
}

export function reviewerWrite<T>(path: string, session: Session, method: string, data?: unknown) {
  const headers: Record<string, string> = { "X-CSRF-Token": session.csrf_token };
  const multipart = data instanceof FormData;
  if (data !== undefined && !multipart) headers["Content-Type"] = "application/json";
  const body = multipart ? data : data !== undefined ? JSON.stringify(data) : undefined;
  return reviewerRequest<T>(path, { method, headers, body });
}

export const categories = {
  vending_stall: "Vending stall",
  parked_vehicle: "Parked vehicle",
  fixed_obstruction: "Fixed obstruction",
  temporary_obstruction: "Temporary obstruction",
  no_obstruction: "No obstruction observed",
  cause_unclear: "Cause unclear",
} as const;

export const readingKinds = {
  existing_stall: "Existing stall in place",
  proposed_layout: "Proposed layout measured on site",
  background: "Background conditions only",
} as const;

export const assessments = {
  needs_more_evidence: "Needs more evidence",
  supports_layout: "Supports proposed layout",
  does_not_support: "Does not support proposed layout",
} as const;

export const caseStatuses = {
  draft: "Draft",
  ready_to_submit: "Ready to submit",
  submitted: "Submitted",
  response_recorded: "Response recorded",
} as const;

export type Reading = {
  id: string;
  corridor_name: string;
  road_side: string;
  point_code: string;
  landmark: string;
  captured_at: string;
  time_slot: string;
  usable_width_cm: number | null;
  is_demo: boolean;
  publication_status: "pending" | "published";
  category: keyof typeof categories | null;
  note: string | null;
  verified_at: string | null;
  redacted_at: string | null;
  has_original: boolean;
};

export type ReadingKind = keyof typeof readingKinds;
export type Assessment = keyof typeof assessments;
export type CaseStatus = keyof typeof caseStatuses;

export type CaseFields = {
  proposed_location: string;
  spot_type: "current" | "alternative";
  stall_width_cm: number;
  stall_depth_cm: number;
  placement: string;
  vending_hours: string;
  vendor_consent: boolean;
  is_demo: boolean;
  assessment: Assessment;
  assessment_reason: string;
  evidence_gaps: string;
};

export type CaseSummary = {
  id: string;
  proposed_location: string;
  status: CaseStatus;
  is_demo: boolean;
};

export type CaseDetail = CaseFields & CaseSummary & {
  effective_assessment: Assessment;
  layout_gap: string | null;
  links: (Reading & { reading_kind: ReadingKind })[];
  submitted_on: string | null;
  submission_channel: string | null;
  submission_reference: string | null;
  response_on: string | null;
  authority_response: string | null;
  authority_reference: string | null;
};

const istDate = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
});

export function captureLabel(timestamp: string) {
  return istDate.format(new Date(timestamp)) + " IST";
}

export function widthLabel(width: number | null) {
  return width === null ? "Not measured" : width === 0 ? "0 cm · Fully blocked" : `${width} cm`;
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}
