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

export interface IntelligenceStatus {
  rx_mirror: {
    typed_compiler_ready: boolean;
    photo_provider_configured: boolean;
    mode: string;
    notice: string;
  };
  resilience_twin: { ready: boolean; mode: string };
  clinic_autopilot: {
    ready: boolean;
    max_patients_per_batch: number;
    notification_provider_configured: boolean;
    notice: string;
  };
}

export interface MirrorCandidate {
  catalogue_id: string;
  display_name: string;
  catalogue_source: string;
  match_confidence: number;
  solver_profile_id: string | null;
  solver_eligible: boolean;
  profile_doses_per_day: number | null;
  verification_status: string;
}

export interface MirrorLine {
  line_index: number;
  raw_text: string;
  source_locator: string;
  fields: {
    medicine: { value: string | null; confidence: number; source_locator: string };
    strength: { value: string | null; confidence: number; source_locator: string };
    form: { value: string | null; confidence: number; source_locator: string };
    route: { value: string | null; confidence: number; source_locator: string };
    prescribed_frequency_per_day: {
      value: number | null;
      confidence: number;
      source_locator: string;
    };
    food_instruction: { value: string | null; confidence: number; source_locator: string };
  };
  candidates: MirrorCandidate[];
  proposed_match: MirrorCandidate | null;
  issues: Array<{ code: string; question: string }>;
  user_confirmed: boolean;
}

export interface MirrorManifest {
  manifest_id: string;
  status: "NEEDS_CLARIFICATION" | "AWAITING_CONFIRMATION" | "CONFIRMED";
  source_type: string;
  agent_mode: string;
  lines: MirrorLine[];
  clarifications: Array<{ code: string; question: string }>;
  medication_ids: string[];
  ready_for_solver: boolean;
  notice: string;
}

export interface RoutineDraft {
  status: "NEEDS_CLARIFICATION" | "AWAITING_CONFIRMATION";
  agent_mode: string;
  routine: RoutineInput;
  questions: string[];
  notice: string;
}

export interface RoutineInput {
  iftar_delay_min: number;
  suhoor_advance_min: number;
  variability_min: number;
  confirmed: boolean;
  source_text?: string;
  unmodelled_factors?: string[];
}

export interface ResilienceDay {
  day_index: number;
  date: string;
  theoretical_feasible: boolean;
  max_window_loss_min: number | null;
  expected_window_loss_min: number;
  worst_case_window_loss_min: number;
  survival_rate: number;
  classification: "ROBUST" | "FRAGILE" | "IMPOSSIBLE";
}

export interface ResilienceResponse {
  theoretical_feasible_days: number;
  robust_days: number;
  fragile_days: number;
  impossible_days: number;
  total_days: number;
  first_fragile_day: number | null;
  smallest_expected_buffer_min: number | null;
  scenarios_evaluated: number;
  routine: RoutineInput;
  calendar: ResilienceDay[];
  advisory: string;
  notice: string;
}

export interface ClinicQueueItem {
  case_id: string;
  label: string;
  category: "IMPOSSIBLE" | "NEEDS_PHARMACIST" | "FRAGILE" | "CLEAN";
  priority_score: number;
  reasons: string[];
  medication_ids: string[];
  feasible_days: number;
  total_days: number;
  first_failure_day: number | null;
  first_failure_date: string | null;
  resilience: ResilienceResponse | null;
  brief: {
    mode: string;
    facts: Record<string, unknown>;
    en: string;
    ar: string;
    decision_request: string;
    notice: string;
  };
}

export interface ClinicResponse {
  status: string;
  patients_evaluated: number;
  patient_days_evaluated: number;
  counts: Record<"IMPOSSIBLE" | "NEEDS_PHARMACIST" | "FRAGILE" | "CLEAN", number>;
  queue: ClinicQueueItem[];
  ranking_rule: string;
  notification_ready: string[];
  advisory: string;
  notice: string;
}

export interface ClinicNotifyResponse {
  status: "DISPATCHED" | "NOTHING_TO_DISPATCH";
  pharmacist_queue_id: string;
  dispatched_case_ids: string[];
  provider_status?: number;
  notice?: string;
}

export interface ResilienceBody extends ScanBody {
  routine: RoutineInput;
}

export interface ClinicPatientBody extends ScanBody {
  case_id: string;
  label: string;
  routine?: RoutineInput;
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
  intelligenceStatus: () => j<IntelligenceStatus>("/api/intelligence/status"),
  mirrorCompile: (text: string, source_type = "typed_text") =>
    j<MirrorManifest>("/api/intelligence/mirror/compile", {
      method: "POST",
      body: JSON.stringify({ text, source_type }),
    }),
  mirrorImageCompile: (image_data_url: string) =>
    j<MirrorManifest>("/api/intelligence/mirror/image/compile", {
      method: "POST",
      body: JSON.stringify({ image_data_url, source_type: "prescription_photo" }),
    }),
  mirrorConfirm: (
    manifestId: string,
    confirmations: Array<{
      line_index: number;
      catalogue_id: string;
      prescribed_frequency_per_day: number | null;
    }>,
  ) =>
    j<MirrorManifest>(`/api/intelligence/mirror/${encodeURIComponent(manifestId)}/confirm`, {
      method: "POST",
      body: JSON.stringify({ confirmations }),
    }),
  parseRoutine: (text: string) =>
    j<RoutineDraft>("/api/intelligence/routine/parse", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  resilienceScan: (body: ResilienceBody) =>
    j<ResilienceResponse>("/api/intelligence/resilience/scan", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  clinicScan: (patients: ClinicPatientBody[]) =>
    j<ClinicResponse>("/api/intelligence/clinic/scan", {
      method: "POST",
      body: JSON.stringify({ patients }),
    }),
  clinicNotify: (pharmacist_queue_id: string, patients: ClinicPatientBody[]) =>
    j<ClinicNotifyResponse>("/api/intelligence/clinic/notify", {
      method: "POST",
      body: JSON.stringify({ pharmacist_queue_id, patients }),
    }),
};
