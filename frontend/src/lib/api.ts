import { API_BASE } from "@/config";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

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
  if (!r.ok) {
    const raw = await r.text().catch(() => "");
    let detail = raw;
    try {
      const parsed = JSON.parse(raw) as { detail?: unknown };
      if (typeof parsed.detail === "string") detail = parsed.detail;
    } catch {
      // Non-JSON provider errors are still reported with their HTTP status.
    }
    throw new ApiError(r.status, detail || `Request failed with status ${r.status}`);
  }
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

export interface AuthCapabilities {
  demo_auth_enabled: boolean;
  patient_account_optional: boolean;
  pharmacist_verification_required: boolean;
}

export interface PharmacistDashboard {
  pharmacist: AuthUser;
  queue: Array<{
    case_id: string;
    case_label?: string | null;
    demo_story?: string | null;
    status: string;
    status_label: string;
    fit_status: string;
    referral_recommended: boolean;
    review_url: string;
    referred_at: string | null;
    opened_at: string | null;
    expires_at: string | null;
    medication_count: number;
    message_count: number;
    similar_case_count: number;
  }>;
  counts: { review_required: number; impossible: number; tight: number; case_memory: number };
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
  case_label?: string | null;
  demo_story?: string | null;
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
  proof?: string;
  provenance?: {
    clean: boolean;
    kind: "APPROVED" | "APPROVED_WITH_OVERRIDE" | "PHARMACIST_PRESCRIBED";
    banner: string;
    reviewer: string | null;
    at: string | null;
    changes: string[];
  } | null;
}

export interface ReferResponse {
  case_id: string;
  review_url: string;
  status_url: string;
  status: "WAITING";
  expires_at: string;
  expires_in_h: number;
}

export interface DemoPatientView {
  calibration: Calibration;
  start_date: string;
  days: number;
  medication_ids: string[];
}

export interface DemoScenario {
  id: "patient-handoff" | "clean-agreement" | "bounded-authority";
  case_id: string;
  case_label: string;
  demo_story: string;
  fit_status: "FITS" | "TIGHT" | "IMPOSSIBLE";
  feasible: boolean;
  medication_ids: string[];
  review_url: string;
  status_url: string;
  expires_at: string;
  patient_view: DemoPatientView;
  presenter_note: string;
}

export interface DemoShowcase {
  status: "READY";
  reset_at: string;
  patient_name: string;
  pharmacist_name: string;
  queue_id: string;
  case_memory_count?: number;
  scenarios: DemoScenario[];
  notice: string;
}

export interface ReminderRelease {
  status: "CALENDAR_REMINDERS_CREATED";
  events: Array<{ time: string; title: string }>;
}

export interface PatientReviewStatus {
  case_id: string;
  state:
    | "NOT_SENT"
    | "WAITING"
    | "OPENED"
    | "APPROVED"
    | "CHANGES_REQUESTED"
    | "NOT_AGREED"
    | "EXPIRED"
    | "WITHDRAWN";
  label: string;
  message: string;
  referred_at: string | null;
  opened_at: string | null;
  decided_at: string | null;
  reviewer: string | null;
  decision_note: string | null;
  expires_at: string | null;
  can_create_reminders: boolean;
  message_count: number;
}

export interface CaseMessage {
  id: string;
  sent_at: string;
  sender_role: "PATIENT" | "PHARMACIST";
  sender_name: string;
  text: string;
  edited_at?: string | null;
}

export interface CaseConversation {
  case_id: string;
  messages: CaseMessage[];
  status: PatientReviewStatus;
  permissions: {
    can_send: boolean;
    can_edit: boolean;
    can_delete: boolean;
    can_withdraw: boolean;
    editable_message_id: string | null;
    waiting_for_pharmacist: boolean;
  };
}

export interface PatientReviewItem {
  case_id: string;
  case_label?: string | null;
  fit_status: "FITS" | "TIGHT" | "IMPOSSIBLE";
  medicines: string[];
  referred_at: string | null;
  updated_at: string | null;
  status: PatientReviewStatus;
  conversation: CaseConversation;
}

export interface PatientReviews {
  reviews: PatientReviewItem[];
  counts: { total: number; under_review: number; completed: number };
}

export interface WithdrawnPatientReview {
  case_id: string;
  status: "WITHDRAWN";
  deleted: true;
  withdrawn_at: string;
}

export interface SimilarCases {
  mode: "EVIDENCE_BOUNDED_CASE_RETRIEVAL";
  case_id: string;
  assistant_summary: string;
  notice: string;
  matches: Array<{
    case_id: string;
    case_label: string;
    similarity_score: number;
    shared_factors: string[];
    fit_status: string;
    recorded_outcome: string;
    decided_at: string | null;
    medicine_count: number;
  }>;
}

export interface PharmacistMedication {
  profile_id: string;
  name_en: string;
  name_ar: string;
  doses_per_day: number;
  min_interval_min: number | null;
  max_interval_min: number | null;
  min_gap_after_food_min: number;
  min_gap_before_food_min: number;
  food_state: string;
  forced_anchor: string | null;
  constraint_status: string;
  provenance_note: string;
}

export interface PharmacistReview extends CaseResponse {
  medications: PharmacistMedication[];
  pending_override_changes: string[];
  reviewer: string;
  review_status: PatientReviewStatus;
  conversation: CaseMessage[];
}

export interface PatientReviewResult extends CaseResponse {
  review_status: PatientReviewStatus;
}

export interface NearbyPharmacy {
  id: string;
  name: string;
  address: string | null;
  opening_hours: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  wheelchair: string | null;
  distance_m: number;
  lat: number;
  lon: number;
  map_url: string;
}

export interface NearbyPharmacyResponse {
  results: NearbyPharmacy[];
  origin: { lat: number; lon: number };
  radius_m: number;
  distance_type: "straight_line_approximation";
  source: string;
  source_url: string;
  notice: string;
  cached: boolean;
}

export interface ScanBody {
  calibration: Calibration;
  start_date: string;
  days: number;
  medication_ids: string[];
  prescription_rules?: PrescriptionRule[];
  demo_mode: boolean;
}

export interface PrescriptionRule {
  catalogue_id: string;
  base_profile_id?: string | null;
  display_name: string;
  route: string;
  doses_per_day: number;
  minimum_spacing_min?: number | null;
  food_timing: "none" | "with_food" | "iftar" | "suhoor";
  confirmed_from_current_prescription: true;
}

export interface SolverProfileSummary {
  id: string;
  name_en: string;
  status: string;
  solver_eligible: boolean;
  provenance_note: string;
  source_document: string;
  source_section: string;
  source_reviewed_by?: string | null;
  verified_by?: string | null;
}

export interface EvidenceEngine {
  id: string;
  label: string;
  mode: string;
  implementation: string;
  evidence_endpoint: string;
  does: string;
  does_not: string;
}

export interface EvidenceScenario extends ScanBody {
  id: "clean" | "review" | "impossible";
  label: string;
  expected: "FITS" | "TIGHT" | "IMPOSSIBLE";
  prescription_text: string;
}

export interface EvidenceManifest {
  project: { name: string; build: string; purpose: string };
  claim_boundary: Record<string, string>;
  engines: EvidenceEngine[];
  provenance: {
    profile_count: number;
    counts: Record<string, number>;
    solver_eligible_count: number;
    solver_eligible_profiles: string[];
    solver_blocked_profiles: string[];
    rule: string;
  };
  model_boundary: {
    vision_provider_configured: boolean;
    active_extraction_mode: string;
    safety_decisions_use_generative_ai: boolean;
    statement: string;
  };
  safety_gates: string[];
  demo_scenarios: EvidenceScenario[];
  advisory: string;
}

export interface CaseRequest {
  city: string;
  iftar: string;
  suhoor_end: string;
  medication_ids: string[];
  prescription_rules?: PrescriptionRule[];
  demo_mode: boolean;
}

export interface PharmacyOutreachRequest extends CaseRequest {
  pharmacy_name: string;
  pharmacy_email: string;
  callback_detail: string;
  patient_note: string;
  consent_to_share: boolean;
}

export interface PharmacyOutreachResponse {
  status: "DRAFT_READY";
  handoff_id: string;
  case_id: string;
  created_at: string;
  recipient: string;
  pharmacy_name: string;
  subject: string;
  body: string;
  fit_status: "FITS" | "TIGHT" | "IMPOSSIBLE";
  compiler: {
    mode: "BOUNDED_TEMPLATE";
    generative_ai_used: false;
    notice: string;
  };
  privacy: { included: string[]; omitted: string[] };
  automation: {
    n8n_provider_configured: boolean;
    mode: "PATIENT_CONTROLLED_DRAFT";
    sent: false;
    notice: string;
  };
  notice: string;
}

export interface PharmacyOutreachSendResponse {
  status: "SENT";
  handoff_id: string;
  case_id: string;
  recipient: string;
  sent_at: string;
  provider_message_id: string | null;
  idempotent: boolean;
}

export interface IntelligenceStatus {
  rx_mirror: {
    typed_compiler_ready: boolean;
    photo_provider_configured: boolean;
    mode: string;
    notice: string;
  };
  clinic_autopilot: {
    ready: boolean;
    max_patients_per_batch: number;
    notification_provider_configured: boolean;
    notice: string;
  };
  live_rescue: { ready: boolean; mode: string; notice: string };
  journey_twin: { ready: boolean; mode: string; notice: string };
}

export interface AutomationStatus {
  mode: "NOTIFICATION_ONLY";
  lifecycle_events_configured: boolean;
  clinic_queue_configured: boolean;
  external_pharmacy_configured: boolean;
  authority: {
    can_notify: boolean;
    can_approve: boolean;
    can_reject: boolean;
    can_prescribe: boolean;
    can_relax_constraints: boolean;
    can_verify_professional: boolean;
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

export interface ClinicQueueItem {
  case_id: string;
  label: string;
  category: "IMPOSSIBLE" | "NEEDS_PHARMACIST" | "CLEAN";
  priority_score: number;
  reasons: string[];
  medication_ids: string[];
  feasible_days: number;
  total_days: number;
  first_failure_day: number | null;
  first_failure_date: string | null;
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
  counts: Record<"IMPOSSIBLE" | "NEEDS_PHARMACIST" | "CLEAN", number>;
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

export interface ClinicPatientBody extends ScanBody {
  case_id: string;
  label: string;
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

export interface SensitivityDay {
  day_index: number;
  date: string;
  fajr: string | null;
  maghrib: string | null;
  eating_window_min: number;
  fast_duration_min: number;
  feasible: boolean;
  solver_status: "OPTIMAL" | "INFEASIBLE";
  fit_status: "FITS" | "TIGHT" | "IMPOSSIBLE";
  min_slack_min: number;
  high_latitude_uncertainty: boolean;
  skipped: boolean;
}

export interface SensitivityCityRow {
  city: string;
  lat: number;
  lon: number;
  tz: string;
  method: string;
  days_evaluated: number;
  feasible_days: number;
  first_failure_day: number | null;
  min_eating_window_min: number;
  max_eating_window_min: number;
  min_slack_min: number;
  high_latitude_days: number;
  phase_label: "ALL_FEASIBLE" | "TIGHT_FIT" | "PHASE_TRANSITION" | "INFEASIBLE";
  days: SensitivityDay[];
}

export interface SensitivityMatrixResponse {
  start_date: string;
  days: number;
  regimen: Array<{
    profile_id: string;
    name_en: string;
    name_ar: string;
    doses_per_day: number;
  }>;
  phase_summary: {
    all_feasible: number;
    tight_fit: number;
    phase_transition: number;
    infeasible: number;
  };
  cities: SensitivityCityRow[];
  advisory: string;
  notice: string;
}

export interface SensitivityPreset {
  id: string;
  label: string;
  label_ar: string;
  description: string;
  start_date: string;
  days: number;
  cities: string[];
  medication_ids: string[];
  demo_mode: boolean;
}

export interface SensitivityRequest {
  start_date?: string;
  days?: number;
  cities?: string[];
  medication_ids: string[];
  prescription_rules?: ScanBody["prescription_rules"];
  demo_mode?: boolean;
  method?: string | null;
}

export const api = {
  authCapabilities: () => j<AuthCapabilities>("/api/auth/capabilities"),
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
  resetDemoShowcase: () =>
    j<DemoShowcase>("/api/demo/reset", { method: "POST", body: JSON.stringify({}) }),
  evidenceManifest: () => j<EvidenceManifest>("/api/evidence/manifest"),
  profiles: () => j<SolverProfileSummary[]>("/api/profiles"),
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
  caseReviewStatus: (cid: string) =>
    j<PatientReviewStatus>(`/api/case/${encodeURIComponent(cid)}/review-status`),
  caseConversation: (cid: string) =>
    j<CaseConversation>(`/api/case/${encodeURIComponent(cid)}/conversation`),
  patientReviews: () => j<PatientReviews>("/api/patient/reviews"),
  withdrawPatientReview: (cid: string) =>
    j<WithdrawnPatientReview>(`/api/patient/reviews/${encodeURIComponent(cid)}`, {
      method: "DELETE",
    }),
  caseReviewResult: (cid: string) =>
    j<PatientReviewResult>(`/api/case/${encodeURIComponent(cid)}/review-result`),
  createCaseReminders: (cid: string) =>
    j<ReminderRelease>(`/api/case/${encodeURIComponent(cid)}/reminders`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  sendPatientMessage: (cid: string, text: string) =>
    j<CaseConversation>(`/api/case/${encodeURIComponent(cid)}/conversation`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  editPatientMessage: (cid: string, messageId: string, text: string) =>
    j<CaseConversation>(
      `/api/case/${encodeURIComponent(cid)}/conversation/${encodeURIComponent(messageId)}`,
      { method: "PUT", body: JSON.stringify({ text }) },
    ),
  deletePatientMessage: (cid: string, messageId: string) =>
    j<CaseConversation>(
      `/api/case/${encodeURIComponent(cid)}/conversation/${encodeURIComponent(messageId)}`,
      { method: "DELETE" },
    ),
  reviewCase: (token: string) => j<PharmacistReview>(`/api/review/${encodeURIComponent(token)}`),
  similarCases: (token: string) =>
    j<SimilarCases>(`/api/review/${encodeURIComponent(token)}/similar-cases`),
  sendPharmacistMessage: (token: string, text: string) =>
    j<CaseConversation>(`/api/review/${encodeURIComponent(token)}/message`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  relaxReview: (
    token: string,
    override: { profile_id: string; field_name: string; new_value: number; reason: string },
  ) =>
    j<PharmacistReview>(`/api/review/${encodeURIComponent(token)}/relax`, {
      method: "POST",
      body: JSON.stringify({ overrides: [override] }),
    }),
  prescribeReviewTimes: (token: string, reason: string, times: Record<string, number[]>) =>
    j<PharmacistReview>(`/api/review/${encodeURIComponent(token)}/prescribe`, {
      method: "POST",
      body: JSON.stringify({ reason, times }),
    }),
  reviewDecision: (token: string, decision: "approve" | "revise" | "reject", note: string) =>
    j<PharmacistReview>(
      `/api/review/${encodeURIComponent(token)}/${encodeURIComponent(decision)}`,
      { method: "POST", body: JSON.stringify({ note }) },
    ),
  nearbyPharmacies: (lat: number, lon: number, radiusM = 5000) =>
    j<NearbyPharmacyResponse>(
      `/api/pharmacies/nearby?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}` +
        `&radius_m=${encodeURIComponent(radiusM)}&limit=8`,
    ),
  pharmacyOutreachDraft: (body: PharmacyOutreachRequest) =>
    j<PharmacyOutreachResponse>("/api/pharmacy-outreach/draft", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  pharmacyOutreachSend: (handoffId: string) =>
    j<PharmacyOutreachSendResponse>(
      `/api/pharmacy-outreach/${encodeURIComponent(handoffId)}/send`,
      {
        method: "POST",
        body: JSON.stringify({ confirm_send: true }),
      },
    ),
  intelligenceStatus: () => j<IntelligenceStatus>("/api/intelligence/status"),
  automationStatus: () => j<AutomationStatus>("/api/automation/status"),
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
  sensitivityPresets: () =>
    j<{ presets: SensitivityPreset[] }>("/api/schedule/sensitivity/presets"),
  fetchSensitivityMatrix: (body: SensitivityRequest) =>
    j<SensitivityMatrixResponse>("/api/schedule/sensitivity", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};

export const fetchSensitivityMatrix = api.fetchSensitivityMatrix;
