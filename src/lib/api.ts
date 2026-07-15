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
  verification_status: "VERIFIED" | "SOURCE_REVIEWED" | "PHARMACIST_VERIFY" | string;
  solver_eligible: boolean;
  solver_profile_id?: string | null;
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

export interface Requirement {
  profile_id: string;
  medicine: string;
  field_name: string;
  current_min: number;
  required_min: number;
  delta_min: number;
  binding_day: number;
  binding_date: string;
  describe: string;
}

export interface ScheduleDose {
  medicine?: string;
  medicine_name?: string;
  name?: string;
  time?: string;
  at?: string;
  note?: string;
  instructions?: string;
  [k: string]: unknown;
}

export interface ScheduleDay {
  day?: number;
  date?: string;
  eating_window_min?: number;
  iftar?: string;
  suhoor_end?: string;
  doses?: ScheduleDose[];
  [k: string]: unknown;
}

export interface PrescanResponse {
  fit_status: "FITS" | "TIGHT" | "IMPOSSIBLE";
  referral_recommended: boolean;
  advisory: string;
  clean: boolean;
  resolvable: boolean;
  feasible_days: number;
  total_days: number;
  first_failure_day: number | null;
  first_failure_date: string | null;
  tightest_day: number;
  tightest_window_min: number;
  summary: string;
  requirements: Requirement[];
  unresolvable: string[];
  notice: string;
  escalations?: string[];
  demo_warning?: string;
  per_day?: Array<{ day: number; date: string; feasible: boolean }>;
  schedule?: ScheduleDay[] | { days?: ScheduleDay[] } | Record<string, unknown>;
  proposed_schedule?: ScheduleDay[];
}

export interface MonthCalendarDay {
  day_index: number;
  date: string;
  fajr: string;
  maghrib: string;
  eating_window_min: number;
  feasible: boolean;
}

export interface MonthSolveResponse {
  city: string;
  method: string;
  days_evaluated: number;
  all_feasible: boolean;
  all_infeasible: boolean;
  feasible_days: number;
  summary: string;
  fit_status: "FITS" | "TIGHT" | "IMPOSSIBLE";
  referral_recommended: boolean;
  advisory: string;
  first_failure: {
    day_index: number;
    date: string;
    iftar: string;
    eating_window_min: number;
    fast_duration_min: number;
    blocking_constraints: Array<Record<string, unknown>>;
    proof: string;
  } | null;
  tightest_day: {
    day_index: number;
    date: string;
    eating_window_min: number;
  };
  approval_blocked: boolean;
  high_latitude_days: Array<{ day_index: number; date: string; note?: string }>;
  skipped_days: string[];
  escalations: string[];
  demo_warning?: string;
  notice: string;
  calendar: MonthCalendarDay[];
}

export interface CaseResponse {
  case_id: string;
  status: string;
  window?: {
    eating_window_min: number;
    fast_duration_min: number;
    iftar: string;
    suhoor_end: string;
  };
  feasible: boolean;
  fit_status: "FITS" | "TIGHT" | "IMPOSSIBLE";
  referral_recommended: boolean;
  advisory: string;
  escalations: string[];
  demo_warning?: string;
  blocking_constraints: Array<{ medicine?: string; describe?: string; [k: string]: unknown }>;
  schedule: Array<{
    profile_id: string;
    name_en: string;
    name_ar: string;
    index: number;
    t: number;
    wall: string;
    rationale: string;
  }> | null;
  notice?: string;
}

export interface ReferResponse {
  case_id: string;
  review_url: string;
  review_token?: string;
  status?: string;
}

export interface ScanBody {
  calibration: Calibration;
  start_date: string;
  days: number;
  medication_ids: string[];
  demo_mode: boolean;
}

export interface CaseRequest {
  city: string;
  iftar: string;
  suhoor_end: string;
  medication_ids: string[];
  demo_mode: boolean;
}

export const api = {
  cities: () => j<City[]>("/api/cities"),
  methods: () => j<string[]>("/api/methods"),
  calibrationPreview: (calibration: Calibration, start_date: string, days: number) =>
    j<CalibrationPreview>(`/api/calibration/preview?start_date=${start_date}&days=${days}`, {
      method: "POST",
      body: JSON.stringify({ calibration }),
    }),
  searchMedicines: (q: string) =>
    j<{ results: MedicineSearchResult[]; count: number }>(
      `/api/medicines/search?q=${encodeURIComponent(q)}&limit=10`,
    ),
  clinical: (id: string) => j<ClinicalDoc>(`/api/medicines/${encodeURIComponent(id)}/clinical`),
  prescan: (body: ScanBody) =>
    j<PrescanResponse>("/api/prescan", { method: "POST", body: JSON.stringify(body) }),
  monthSolve: (body: ScanBody) =>
    j<MonthSolveResponse>("/api/month/solve", { method: "POST", body: JSON.stringify(body) }),
  createCase: (body: CaseRequest) =>
    j<CaseResponse>("/api/case", { method: "POST", body: JSON.stringify(body) }),
  refer: (cid: string) =>
    j<ReferResponse>(`/api/case/${encodeURIComponent(cid)}/refer`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
};
