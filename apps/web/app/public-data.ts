export const apiBaseUrl = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000")
  .replace(/\/+$/, "");
export const demoCorridorId = "aec5b400-a4dd-4e9e-b7ba-e1f9778c02b4";
export const demoSurveyDate = "2026-06-01";
export const corridorId = process.env.NEXT_PUBLIC_CORRIDOR_ID || demoCorridorId;
export const defaultSurveyDate = process.env.NEXT_PUBLIC_DEFAULT_SURVEY_DATE || demoSurveyDate;

export type TimeSlot = "morning" | "evening";

export type SurveyPoint = {
  id: number;
  point_code: string;
  sequence: number;
  latitude: number;
  longitude: number;
  landmark: string;
};

export type CorridorPoints = {
  corridor: {
    id: string;
    name: string;
    road_side: string;
    is_demo: boolean;
    geometry_coordinates: [longitude: number, latitude: number][];
  };
  points: SurveyPoint[];
};

export type Observation = {
  survey_point_id: number;
  captured_at: string;
  time_slot: TimeSlot;
  usable_width_cm: number | null;
  public_photo_url: string | null;
  blockage_label: string | null;
  is_demo: boolean;
};

export type CorridorObservations = {
  survey_date: string;
  observations: Observation[];
};

export async function getPublicData<T>(id: string, path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${apiBaseUrl}/api/v1/corridors/${encodeURIComponent(id)}${path}`, {
    signal,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`API returned HTTP ${response.status}`);
  return response.json() as Promise<T>;
}
