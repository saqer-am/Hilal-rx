import { API_BASE } from "@/config";

async function j<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers || {}) },
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(() => "")}`);
  return r.json();
}

export interface City {
  city: string;
  lat: number;
  lon: number;
  tz: string;
  default_method: string;
}

export interface Calibration {
  city: string;
  method: string;
  fajr_offset_min: number;
  maghrib_offset_min: number;
}

export interface DayWindow {
  date: string;
  fajr: string;
  maghrib: string;
  eating_window_min: number;
  fast_duration_min: number;
}

export interface CalibrationPreview {
  city: string;
  method: string;
  days: number;
  first: DayWindow;
  last: DayWindow;
  shortest: DayWindow;
  longest: DayWindow;
  window_shrinks_by_min: number;
  all_days: DayWindow[];
  skipped_days: string[];
  high_latitude_days: string[];
}

export interface MedicineSearchResult {
  id: string;
  generic_name?: string;
  display_name: string;
  route?: string;
  form?: string;
  strengths?: string[];
  food_guidance?: string;
  verification_status: "VERIFIED" | "PHARMACIST_VERIFY" | string;
  solver_eligible: boolean;
  catalogue_source?: string;
  clinical_information_url?: string;
}

export interface ClinicalSection {
  id: string;
  title: string;
  smpc_section?: string;
  status: string;
  available: boolean;
  items: string[];
  source?: {
    title: string;
    organisation: string;
    document_type: string;
    section: string;
    document_last_updated: string;
    url: string;
  };
  unavailable_reason?: string | null;
}

export interface ClinicalDoc {
  medicine_id: string;
  display_name: string;
  available_sections: number;
  total_sections: number;
  sections: ClinicalSection[];
}

export const api = {
  cities: () => j<City[]>("/api/cities"),
  methods: () => j<string[]>("/api/methods"),
  calibrationPreview: (
    calibration: Calibration,
    start_date: string,
    days: number,
  ) =>
    j<CalibrationPreview>(
      `/api/calibration/preview?start_date=${start_date}&days=${days}`,
      { method: "POST", body: JSON.stringify({ calibration }) },
    ),
  searchMedicines: (q: string) =>
    j<{ results: MedicineSearchResult[]; count: number }>(
      `/api/medicines/search?q=${encodeURIComponent(q)}&limit=10`,
    ),
  clinical: (id: string) =>
    j<ClinicalDoc>(`/api/medicines/${encodeURIComponent(id)}/clinical`),
};
