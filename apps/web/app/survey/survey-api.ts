export type Session = { email: string; csrf_token: string };
export type Receipt = { observation_id: string; status: "pending" };

const endpoint = "/api/v1/surveyor";

export class SurveyApiError extends Error {
  constructor(readonly status: number, message: string, readonly field?: string) {
    super(message);
  }
}

function apiError(status: number, body: unknown): SurveyApiError {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return new SurveyApiError(status, detail);
  if (detail && typeof detail === "object" && "message" in detail && typeof detail.message === "string") {
    return new SurveyApiError(
      status,
      detail.message,
      "field" in detail && typeof detail.field === "string" ? detail.field : undefined,
    );
  }
  return new SurveyApiError(status, "The request could not be completed. Try again.");
}

export async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...options });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw apiError(response.status, data);
  return data as T;
}

export function surveyRequest<T>(path: string, options?: RequestInit): Promise<T> {
  return apiRequest<T>(endpoint + path, options);
}

export function uploadObservation(
  payload: FormData,
  csrf: string,
  signal: AbortSignal,
  onProgress: (percentage: number) => void,
): Promise<Receipt> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", endpoint + "/observations");
    xhr.responseType = "json";
    xhr.timeout = 120_000;
    xhr.setRequestHeader("X-CSRF-Token", csrf);
    const abort = () => xhr.abort();
    signal.addEventListener("abort", abort, { once: true });
    xhr.addEventListener("loadend", () => signal.removeEventListener("abort", abort));
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(Math.floor(100 * event.loaded / event.total));
    });
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response?.observation_id) {
        resolve(xhr.response as Receipt);
      } else {
        reject(apiError(xhr.status, xhr.response));
      }
    });
    xhr.addEventListener("abort", () => reject(new Error("Upload cancelled.")));
    xhr.addEventListener("error", () => reject(new Error("The connection was interrupted. Retry this submission.")));
    xhr.addEventListener("timeout", () => reject(new Error("The upload timed out. Retry this submission.")));
    xhr.send(payload);
  });
}

export function newSubmissionId(): string {
  // getRandomValues also works over the local HTTP address used for phone testing.
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
