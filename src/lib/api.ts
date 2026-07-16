import { API_BASE } from "@/config";

async function j<T>(path: string, init?: RequestInit): Promise<T> {
  const token =
    typeof window !== "undefined" ? window.localStorage.getItem("hilal.access_token") : null;
  const r = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(() => "")}`);
  return r.json();
}

export type AccountRole = "PATIENT" | "PHARMACIST" | "CLINIC_ADMIN";

export interface PharmacistVerification {
  status:
    "NOT_SUBMITTED" | "PENDING_REGISTER_CHECK" | "VERIFIED" | "REJECTED" | "REVALIDATION_REQUIRED";
  jurisdiction?: string;
  regulator_name?: string;
  registration_number?: string;
  workplace_email?: string;
  method?: string | null;
  checked_at?: string | null;
  expires_at?: string | null;
  evidence_note?: string;
  prescribing_authority?: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  role: AccountRole;
  legal_name: string;
  organisation_id: string | null;
  email_verified: boolean;
  account_status: string;
  demo_account: boolean;
  pharmacist_verification: PharmacistVerification | null;
}

export interface AuthSession {
  access_token: string;
  token_type: "bearer";
  expires_at: string;
  user: AuthUser;
  notice?: string;
}

export interface PharmacistDashboard {
  pharmacist: AuthUser;
  queue: Array<{
    case_id: string;
    status: string;
    fit_status: string;
    referral_recommended: boolean;
    expires_at: string | null;
    medication_count: number;
  }>;
  counts: { review_required: number; impossible: number; tight: number };
  authority_rule: string;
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
  live_rescue: { ready: boolean; mode: string; notice: string };
  journey_twin: { ready: boolean; mode: string; notice: string };
  teach_back: { ready: boolean; mode: string; languages: string[]; notice: string };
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

export interface RescueEvent {
  kind: "TAKEN" | "MISSED" | "CLINICAL_REVIEW_REQUIRED" | string;
  profile_id: string | null;
  dose_index: number;
  delay_min: number | null;
  actual_time: string | null;
  current_offset_min: number | null;
  clinical_reason: string | null;
}

export interface RescueDraft {
  status: "AWAITING_CONFIRMATION" | "NEEDS_CLARIFICATION" | "CLINICAL_REVIEW_REQUIRED";
  event: RescueEvent;
  questions: string[];
  notice: string;
}

export interface RescueDose {
  profile_id: string;
  name_en: string;
  index: number;
  t: number;
  wall: string;
  rationale: string;
  recorded?: boolean;
}

export interface RescueResponse {
  status:
    | "RECOVERED"
    | "NO_VALID_RECOVERY"
    | "CLINICAL_REVIEW_REQUIRED"
    | "PHARMACIST_REVIEW_REQUIRED"
    | "ORIGINAL_REGIMEN_IMPOSSIBLE";
  feasible: boolean;
  date?: string;
  reason?: string;
  current_offset_min?: number;
  original_schedule?: RescueDose[] | null;
  recovered_schedule: RescueDose[] | null;
  recorded_administrations: Array<{
    profile_id: string;
    dose_index: number;
    planned_time: string;
    actual_time: string;
    shift_min: number;
  }>;
  changes?: Array<{
    profile_id: string;
    dose_index: number;
    from: string;
    to: string;
    shift_min: number;
    recorded: boolean;
  }>;
  blocking_constraints?: string[];
  proof?: string;
  referral_recommended?: boolean;
  advisory: string;
  notice: string;
}

export interface JourneyItinerary {
  origin_city: string;
  destination_city: string;
  departure_local: string;
  arrival_local: string;
  confirmed: boolean;
}

export interface JourneyDosePair {
  profile_id: string;
  last_dose_local: string;
  next_dose_local: string;
}

export interface JourneyDraft {
  status: "AWAITING_CONFIRMATION" | "NEEDS_CLARIFICATION";
  itinerary: JourneyItinerary | null;
  dose_pairs: JourneyDosePair[];
  questions: string[];
  notice: string;
}

export interface JourneyCheck {
  profile_id: string;
  medicine: string;
  status: "TOO_SOON" | "TOO_LATE" | "VALID_INTERVAL" | "NO_REVIEWED_INTERVAL";
  last_dose_local: string;
  next_dose_local: string;
  last_dose_utc: string;
  next_dose_utc: string;
  actual_elapsed_min: number;
  wall_clock_difference_min: number;
  clock_error_min: number;
  min_interval_min: number | null;
  max_interval_min: number | null;
}

export interface JourneyResponse {
  status: "CLEAR" | "REVIEW_REQUIRED" | "INFORMATION_ONLY";
  itinerary: JourneyItinerary;
  departure_utc: string;
  arrival_utc: string;
  journey_elapsed_min: number;
  timezone_shift_min: number;
  checks: JourneyCheck[];
  referral_recommended: boolean;
  advisory: string;
  notice: string;
}

export interface TeachBackTarget {
  profile_id: string;
  medicine: string;
  administrations_per_day: number;
  food_rule: string;
  administrations: Array<{ dose_index: number; time: string; anchor: string }>;
}

export interface TeachBackSession {
  session_id: string;
  status: "AWAITING_RESPONSE";
  date: string;
  targets: TeachBackTarget[];
  prompt_en: string;
  prompt_ar: string;
  advisory: string;
  notice: string;
}

export interface TeachBackEvaluation {
  status: "UNDERSTOOD" | "RETRY_REQUIRED" | "PHARMACIST_REVIEW_REQUIRED";
  score: number;
  checks: Array<{
    profile_id: string;
    medicine: string;
    understood: boolean;
    issues: string[];
    expected_administrations: Array<{ dose_index: number; time: string; anchor: string }>;
  }>;
  unsafe_phrase_detected: string | null;
  passport: {
    passport_id: string;
    status: "TEACH_BACK_COMPLETED";
    score: number;
    schedule_session_id: string;
  } | null;
  retry_prompt_en: string | null;
  retry_prompt_ar: string | null;
  advisory: string;
  notice: string;
}

export const api = {
  login: (email: string, password: string) =>
    j<AuthSession>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (body: {
    email: string;
    password: string;
    role: "PATIENT" | "PHARMACIST";
    legal_name?: string;
  }) => j<AuthSession>("/api/auth/register", { method: "POST", body: JSON.stringify(body) }),
  demoSession: (role: AccountRole) =>
    j<AuthSession>("/api/auth/demo-session", {
      method: "POST",
      body: JSON.stringify({ role }),
    }),
  authMe: () => j<AuthUser>("/api/auth/me"),
  logout: () => j<{ status: string }>("/api/auth/logout", { method: "POST" }),
  applyForPharmacistVerification: (body: {
    legal_name: string;
    jurisdiction: "GB" | "NI" | "SA";
    registration_number: string;
    workplace_email: string;
    organisation_id: string;
  }) =>
    j<{ user: AuthUser; notice: string }>("/api/pharmacist/verification/apply", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  pharmacistDashboard: () => j<PharmacistDashboard>("/api/pharmacist/dashboard"),
  cities: () => j<City[]>("/api/cities"),
  methods: () => j<string[]>("/api/methods"),
  calibrationPreview: (calibration: Calibration, start_date: string, days: number) =>
    j<CalibrationPreview>(`/api/calibration/preview?start_date=${start_date}&days=${days}`, {
      method: "POST",
      body: JSON.stringify(calibration),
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
  parseRescue: (text: string, medication_ids: string[]) =>
    j<RescueDraft>("/api/intelligence/rescue/parse", {
      method: "POST",
      body: JSON.stringify({ text, medication_ids }),
    }),
  recoverRescue: (body: {
    calibration: Calibration;
    date: string;
    medication_ids: string[];
    events: RescueEvent[];
    current_offset_min?: number | null;
    current_time?: string | null;
    confirmed: boolean;
    demo_mode: boolean;
  }) =>
    j<RescueResponse>("/api/intelligence/rescue/recover", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  parseJourney: (text: string, medication_ids: string[]) =>
    j<JourneyDraft>("/api/intelligence/journey/parse", {
      method: "POST",
      body: JSON.stringify({ text, medication_ids }),
    }),
  auditJourney: (body: {
    medication_ids: string[];
    itinerary: JourneyItinerary;
    dose_pairs: JourneyDosePair[];
    demo_mode: boolean;
  }) =>
    j<JourneyResponse>("/api/intelligence/journey/audit", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  createTeachBack: (body: {
    calibration: Calibration;
    date: string;
    medication_ids: string[];
    demo_mode: boolean;
  }) =>
    j<TeachBackSession>("/api/intelligence/teach-back/session", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  evaluateTeachBack: (sessionId: string, response: string) =>
    j<TeachBackEvaluation>(
      `/api/intelligence/teach-back/${encodeURIComponent(sessionId)}/evaluate`,
      { method: "POST", body: JSON.stringify({ response }) },
    ),
};
