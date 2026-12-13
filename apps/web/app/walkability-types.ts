import type { Observation, SurveyPoint, TimeSlot } from './public-data';
export type Reading = { state: 'absent' | 'not_measured' | 'measured'; score: number | null; band: string; color: string; observation: Observation | null };
export type Segment = { id: string; name: string; sequence: number; geometry_coordinates: [number, number][]; length_m: number; points: SurveyPoint[]; last_observation_at: string | null; slots: Record<TimeSlot, Reading>; history: Observation[] };
export type Spot = { code: string; landmark: string; latitude: number; longitude: number; footprint_width_cm: number; footprint_depth_cm: number; permitted_start: number; permitted_end: number; availability: string; is_demo: boolean; segment_id: string };
export type WalkData = { corridor: { name: string; is_demo: boolean }; survey_date: string; formula: { version: string; reference_width_cm: number; thresholds: number[] }; segments: Segment[]; spots: Spot[] };
