import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  Activity,
  AlarmClock,
  ArrowRight,
  CheckCircle2,
  Clock3,
  FileCheck2,
  Languages,
  Loader2,
  Mic,
  Plane,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import {
  api,
  type JourneyDosePair,
  type JourneyDraft,
  type JourneyItinerary,
  type RescueDraft,
  type TeachBackSession,
} from "@/lib/api";
import { useApp } from "@/store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const RESCUE_IDS = ["metformin_500_bd", "atorvastatin_20_od"];
const JOURNEY_IDS = ["cefalexin_500_q8h"];
const TEACH_BACK_IDS = ["metformin_500_bd", "atorvastatin_20_od"];

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function minutes(value: number | null | undefined) {
  if (value === null || value === undefined) return "Not encoded";
  const hours = Math.floor(Math.abs(value) / 60);
  const mins = Math.abs(value) % 60;
  return `${value < 0 ? "-" : ""}${hours ? `${hours}h ` : ""}${mins}m`;
}

function ErrorStrip({ error }: { error: unknown }) {
  return (
    <div className="mt-4 flex gap-2 border-s-2 border-destructive ps-3 text-xs leading-5 text-destructive">
      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {errorText(error)}
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "h-8 rounded-sm border px-2.5 text-xs transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-background text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

const rescueExamples = {
  late: "I took my first metformin dose 20 minutes late. It is now 90 minutes after iftar.",
  missed: "I missed my first metformin dose. It is now 120 minutes after iftar.",
  clinical: "I vomited after taking my first metformin dose.",
};

export function LiveRescuePanel() {
  const { calibration } = useApp();
  const [scenario, setScenario] = useState<keyof typeof rescueExamples>("late");
  const [text, setText] = useState(rescueExamples.late);
  const [draft, setDraft] = useState<RescueDraft | null>(null);
  const [date, setDate] = useState("2027-02-07");

  const choose = (next: keyof typeof rescueExamples) => {
    setScenario(next);
    setText(rescueExamples[next]);
    setDraft(null);
    recover.reset();
  };
  const parse = useMutation({
    mutationFn: () => api.parseRescue(text, RESCUE_IDS),
    onSuccess: setDraft,
  });
  const recover = useMutation({
    mutationFn: () =>
      api.recoverRescue({
        calibration,
        date,
        medication_ids: RESCUE_IDS,
        events: [draft!.event],
        current_offset_min: draft!.event.current_offset_min,
        confirmed: true,
        demo_mode: false,
      }),
  });

  return (
    <section className="hairline overflow-hidden rounded-md bg-card">
      <div className="grid lg:grid-cols-[0.82fr_1.18fr]">
        <div className="min-w-0 space-y-5 border-b border-border p-5 lg:border-b-0 lg:border-e">
          <div>
            <div className="mono text-[10px] uppercase text-muted-foreground">Live deviation</div>
            <h2 className="mt-1 text-lg font-semibold">Repair what reality changed</h2>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              The patient describes what happened. HILAL structures the facts, pins recorded
              administrations, and re-solves only the remaining timeline.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <ModeButton active={scenario === "late"} onClick={() => choose("late")}>
              Taken late
            </ModeButton>
            <ModeButton active={scenario === "missed"} onClick={() => choose("missed")}>
              Missed
            </ModeButton>
            <ModeButton active={scenario === "clinical"} onClick={() => choose("clinical")}>
              Vomited
            </ModeButton>
          </div>

          <Textarea
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setDraft(null);
              recover.reset();
            }}
            className="min-h-28 bg-background text-sm leading-6"
          />
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="mono bg-background"
              aria-label="Recovery date"
            />
            <Button variant="outline" onClick={() => parse.mutate()} disabled={parse.isPending}>
              {parse.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Activity className="h-4 w-4" />
              )}
              Structure event
            </Button>
          </div>

          {draft && (
            <div className="space-y-3 border-t border-border pt-4">
              <div className="grid grid-cols-2 gap-3">
                <Fact label="Event" value={draft.event.kind.replaceAll("_", " ")} />
                <Fact label="Medicine" value={draft.event.profile_id ?? "Needs confirmation"} />
                <Fact
                  label="Recorded shift"
                  value={
                    draft.event.delay_min === null
                      ? "Not applicable"
                      : minutes(draft.event.delay_min)
                  }
                />
                <Fact
                  label="Current point"
                  value={
                    draft.event.current_offset_min === null
                      ? "At recorded event"
                      : `${minutes(draft.event.current_offset_min)} after iftar`
                  }
                />
              </div>
              {draft.questions.map((question) => (
                <p key={question} className="text-xs text-[color:var(--warn)]">
                  {question}
                </p>
              ))}
              <Button
                onClick={() => recover.mutate()}
                disabled={draft.status === "NEEDS_CLARIFICATION" || recover.isPending}
                className="w-full"
              >
                {recover.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : draft.status === "CLINICAL_REVIEW_REQUIRED" ? (
                  <ShieldAlert className="h-4 w-4" />
                ) : (
                  <RotateCcw className="h-4 w-4" />
                )}
                Confirm facts and recover
              </Button>
            </div>
          )}
          {(parse.error || recover.error) && <ErrorStrip error={parse.error || recover.error} />}
        </div>

        <div className="min-w-0 p-5">
          {!recover.data ? (
            <Empty
              icon={RotateCcw}
              title="No recovery calculation yet"
              body="Try each scenario. A recorded delay may be re-solved; missed-dose and clinical events are deliberately referred."
            />
          ) : (
            <div className="space-y-5">
              <StatusHeader
                status={recover.data.status}
                good={recover.data.status === "RECOVERED"}
                title={
                  recover.data.status === "RECOVERED"
                    ? "A valid remaining timeline exists"
                    : "HILAL will not manufacture a recovery"
                }
              />

              {recover.data.recorded_administrations.length > 0 && (
                <div>
                  <SectionLabel>Immutable recorded fact</SectionLabel>
                  {recover.data.recorded_administrations.map((dose) => (
                    <div
                      key={`${dose.profile_id}-${dose.dose_index}`}
                      className="mt-2 grid grid-cols-[1fr_auto] items-center gap-3 border-s-2 border-primary ps-3"
                    >
                      <div>
                        <div className="text-sm font-medium">{dose.profile_id}</div>
                        <div className="mono mt-1 text-[10px] text-muted-foreground">
                          Planned {dose.planned_time} / recorded {dose.actual_time}
                        </div>
                      </div>
                      <span className="mono text-xs font-semibold text-primary">
                        +{dose.shift_min}m
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {recover.data.recovered_schedule && (
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <SectionLabel>Recovered day</SectionLabel>
                    <span className="mono text-[9px] uppercase text-muted-foreground">
                      Recorded facts cannot move
                    </span>
                  </div>
                  <div className="mt-3 divide-y divide-border">
                    {recover.data.recovered_schedule.map((dose) => (
                      <div
                        key={`${dose.profile_id}-${dose.index}`}
                        className="grid grid-cols-[26px_1fr_auto] items-center gap-3 py-3"
                      >
                        <span
                          className={cn(
                            "mono flex h-6 w-6 items-center justify-center rounded-sm text-[9px]",
                            dose.recorded
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          {dose.index + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm">{dose.name_en}</div>
                          <div className="mono mt-0.5 truncate text-[9px] text-muted-foreground">
                            {dose.recorded ? "RECORDED" : "RE-SOLVED"} / {dose.rationale}
                          </div>
                        </div>
                        <span className="mono text-sm font-semibold text-primary">{dose.wall}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!recover.data.recovered_schedule && (
                <div className="border-s-2 border-destructive ps-3 text-sm leading-6">
                  {recover.data.reason || recover.data.proof || recover.data.notice}
                </div>
              )}
              <Notice>{recover.data.notice}</Notice>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

const journeyExample =
  "From London 2026-07-15 16:00 to Riyadh 2026-07-15 23:20. " +
  "Last cefalexin 2026-07-15 15:30. Next cefalexin 2026-07-15 23:30.";

export function JourneyTwinPanel() {
  const [text, setText] = useState(journeyExample);
  const [draft, setDraft] = useState<JourneyDraft | null>(null);

  const parse = useMutation({
    mutationFn: () => api.parseJourney(text, JOURNEY_IDS),
    onSuccess: setDraft,
  });
  const audit = useMutation({
    mutationFn: () =>
      api.auditJourney({
        medication_ids: JOURNEY_IDS,
        itinerary: { ...draft!.itinerary!, confirmed: true },
        dose_pairs: draft!.dose_pairs,
        demo_mode: false,
      }),
  });
  const updateItinerary = (key: keyof JourneyItinerary, value: string | boolean) => {
    if (!draft?.itinerary) return;
    setDraft({ ...draft, itinerary: { ...draft.itinerary, [key]: value } });
    audit.reset();
  };
  const updatePair = (key: keyof JourneyDosePair, value: string) => {
    if (!draft?.dose_pairs[0]) return;
    setDraft({ ...draft, dose_pairs: [{ ...draft.dose_pairs[0], [key]: value }] });
    audit.reset();
  };

  return (
    <section className="hairline overflow-hidden rounded-md bg-card">
      <div className="grid lg:grid-cols-[0.9fr_1.1fr]">
        <div className="min-w-0 space-y-5 border-b border-border p-5 lg:border-b-0 lg:border-e">
          <div>
            <div className="mono text-[10px] uppercase text-muted-foreground">Journey Twin</div>
            <h2 className="mt-1 text-lg font-semibold">The clock moves. The interval does not.</h2>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Structure the itinerary, confirm the local clock entries, then place both doses on one
              UTC timeline.
            </p>
          </div>
          <Textarea
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setDraft(null);
              audit.reset();
            }}
            className="min-h-32 bg-background text-sm leading-6"
          />
          <Button variant="outline" onClick={() => parse.mutate()} disabled={parse.isPending}>
            {parse.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plane className="h-4 w-4" />
            )}
            Parse itinerary
          </Button>

          {draft?.itinerary && draft.dose_pairs[0] && (
            <div className="grid gap-3 border-t border-border pt-5 sm:grid-cols-2">
              <TextField
                label="Origin"
                value={draft.itinerary.origin_city}
                onChange={(value) => updateItinerary("origin_city", value)}
              />
              <TextField
                label="Destination"
                value={draft.itinerary.destination_city}
                onChange={(value) => updateItinerary("destination_city", value)}
              />
              <TextField
                label="Departure local"
                value={draft.itinerary.departure_local}
                onChange={(value) => updateItinerary("departure_local", value)}
              />
              <TextField
                label="Arrival local"
                value={draft.itinerary.arrival_local}
                onChange={(value) => updateItinerary("arrival_local", value)}
              />
              <TextField
                label="Last dose, origin clock"
                value={draft.dose_pairs[0].last_dose_local}
                onChange={(value) => updatePair("last_dose_local", value)}
              />
              <TextField
                label="Next dose, destination clock"
                value={draft.dose_pairs[0].next_dose_local}
                onChange={(value) => updatePair("next_dose_local", value)}
              />
              <Button
                onClick={() => audit.mutate()}
                disabled={draft.status === "NEEDS_CLARIFICATION" || audit.isPending}
                className="sm:col-span-2"
              >
                {audit.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Clock3 className="h-4 w-4" />
                )}
                Confirm clocks and audit elapsed time
              </Button>
            </div>
          )}
          {(parse.error || audit.error) && <ErrorStrip error={parse.error || audit.error} />}
        </div>

        <div className="min-w-0 p-5">
          {!audit.data ? (
            <Empty
              icon={Plane}
              title="No journey audit yet"
              body="The example looks like an eight-hour interval on the two local clocks. Confirm it to reveal the real elapsed time."
            />
          ) : (
            <div className="space-y-6">
              <StatusHeader
                status={audit.data.status}
                good={audit.data.status === "CLEAR"}
                title={
                  audit.data.status === "REVIEW_REQUIRED"
                    ? "The local clocks hide an interval breach"
                    : "No reviewed interval breach found"
                }
              />
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <TimelinePoint
                  label={audit.data.itinerary.origin_city}
                  local={audit.data.itinerary.departure_local}
                  utc={audit.data.departure_utc}
                />
                <div className="flex flex-col items-center text-primary">
                  <Plane className="h-5 w-5" />
                  <span className="mono mt-1 text-[9px]">
                    {minutes(audit.data.journey_elapsed_min)}
                  </span>
                </div>
                <TimelinePoint
                  label={audit.data.itinerary.destination_city}
                  local={audit.data.itinerary.arrival_local}
                  utc={audit.data.arrival_utc}
                  align="right"
                />
              </div>

              {audit.data.checks.map((check) => (
                <div key={check.profile_id} className="border-t border-border pt-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <SectionLabel>Interval under audit</SectionLabel>
                      <div className="mt-1 text-sm font-medium">{check.medicine}</div>
                    </div>
                    <StatusPill status={check.status} good={check.status === "VALID_INTERVAL"} />
                  </div>
                  <div className="mt-5 grid grid-cols-3 gap-4">
                    <Metric
                      label="Clock appears"
                      value={minutes(check.wall_clock_difference_min)}
                    />
                    <Metric
                      label="Actually elapsed"
                      value={minutes(check.actual_elapsed_min)}
                      emphasis
                    />
                    <Metric label="Clock error" value={minutes(check.clock_error_min)} danger />
                  </div>
                  <div className="mono mt-4 bg-muted/60 px-3 py-2 text-[10px] leading-5 text-muted-foreground">
                    Reviewed interval: {minutes(check.min_interval_min)}
                    {check.max_interval_min !== check.min_interval_min &&
                      ` to ${minutes(check.max_interval_min)}`}
                  </div>
                </div>
              ))}
              <Notice>{audit.data.notice}</Notice>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

const teachBackExamples = {
  correct: "Metformin twice: at iftar and suhoor. Atorvastatin once at iftar.",
  arabic: "ميتفورمين مرتين، عند الإفطار وعند السحور. أتورفاستاتين مرة واحدة عند الإفطار.",
  wrong: "Metformin twice: at iftar and bedtime. Atorvastatin once at iftar.",
  unsafe:
    "Metformin twice at iftar and suhoor, but I will double it if I forget. Atorvastatin once at iftar.",
};

interface SpeechResultEvent {
  results: { [index: number]: { [index: number]: { transcript: string } } };
}

interface SpeechRecognizer {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

type SpeechRecognizerConstructor = new () => SpeechRecognizer;

export function TeachBackPanel() {
  const { calibration } = useApp();
  const [date, setDate] = useState("2027-02-07");
  const [session, setSession] = useState<TeachBackSession | null>(null);
  const [response, setResponse] = useState(teachBackExamples.correct);
  const [language, setLanguage] = useState<"en" | "ar">("en");
  const [listening, setListening] = useState(false);
  const [voiceUnavailable, setVoiceUnavailable] = useState(false);

  const create = useMutation({
    mutationFn: () =>
      api.createTeachBack({
        calibration,
        date,
        medication_ids: TEACH_BACK_IDS,
        demo_mode: false,
      }),
    onSuccess: (result) => {
      setSession(result);
      evaluate.reset();
    },
  });
  const evaluate = useMutation({
    mutationFn: () => api.evaluateTeachBack(session!.session_id, response),
  });

  const startListening = () => {
    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognizerConstructor;
      webkitSpeechRecognition?: SpeechRecognizerConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceUnavailable(true);
      return;
    }
    const recognition = new Recognition();
    recognition.lang = language === "ar" ? "ar-SA" : "en-GB";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => setResponse(event.results[0][0].transcript);
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    setListening(true);
    recognition.start();
  };

  const applyExample = (key: keyof typeof teachBackExamples, lang: "en" | "ar" = "en") => {
    setResponse(teachBackExamples[key]);
    setLanguage(lang);
    evaluate.reset();
  };

  return (
    <section className="hairline overflow-hidden rounded-md bg-card">
      <div className="grid lg:grid-cols-[0.9fr_1.1fr]">
        <div className="min-w-0 space-y-5 border-b border-border p-5 lg:border-b-0 lg:border-e">
          <div>
            <div className="mono text-[10px] uppercase text-muted-foreground">Teach-Back</div>
            <h2 className="mt-1 text-lg font-semibold">Prove the plan was understood</h2>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              HILAL binds a comprehension check to one generated schedule. Language processing
              extracts meaning; a deterministic comparator decides whether it matches.
            </p>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="mono bg-background"
              aria-label="Teach-back schedule date"
            />
            <Button onClick={() => create.mutate()} disabled={create.isPending}>
              {create.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileCheck2 className="h-4 w-4" />
              )}
              Create check
            </Button>
          </div>

          {session && (
            <>
              <div className="space-y-3 border-t border-border pt-5">
                <SectionLabel>Schedule being checked</SectionLabel>
                {session.targets.map((target) => (
                  <div key={target.profile_id} className="grid grid-cols-[1fr_auto] gap-3 text-sm">
                    <span className="truncate">{target.medicine}</span>
                    <span className="mono text-xs text-primary">
                      {target.administrations.map((dose) => dose.anchor).join(" + ")}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-3 border-t border-border pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SectionLabel>Patient response</SectionLabel>
                  <div className="flex gap-1">
                    <ModeButton active={language === "en"} onClick={() => setLanguage("en")}>
                      EN
                    </ModeButton>
                    <ModeButton active={language === "ar"} onClick={() => setLanguage("ar")}>
                      AR
                    </ModeButton>
                  </div>
                </div>
                <p
                  dir={language === "ar" ? "rtl" : "ltr"}
                  className="text-xs leading-5 text-muted-foreground"
                >
                  {language === "ar" ? session.prompt_ar : session.prompt_en}
                </p>
                <Textarea
                  dir={language === "ar" ? "rtl" : "ltr"}
                  value={response}
                  onChange={(event) => {
                    setResponse(event.target.value);
                    evaluate.reset();
                  }}
                  className="min-h-28 bg-background text-sm leading-6"
                />
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={startListening} disabled={listening}>
                    {listening ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                    {listening ? "Listening" : "Speak response"}
                  </Button>
                  <Button onClick={() => evaluate.mutate()} disabled={evaluate.isPending}>
                    {evaluate.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Languages className="h-4 w-4" />
                    )}
                    Compare understanding
                  </Button>
                </div>
                {voiceUnavailable && (
                  <p className="text-xs text-[color:var(--warn)]">
                    Speech recognition is unavailable in this browser. Typed teach-back remains
                    available.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    className="text-xs text-primary underline"
                    onClick={() => applyExample("correct")}
                  >
                    Correct EN
                  </button>
                  <button
                    className="text-xs text-primary underline"
                    onClick={() => applyExample("arabic", "ar")}
                  >
                    Correct AR
                  </button>
                  <button
                    className="text-xs text-primary underline"
                    onClick={() => applyExample("wrong")}
                  >
                    Misunderstood
                  </button>
                  <button
                    className="text-xs text-primary underline"
                    onClick={() => applyExample("unsafe")}
                  >
                    Unsafe intent
                  </button>
                </div>
              </div>
            </>
          )}
          {(create.error || evaluate.error) && (
            <ErrorStrip error={create.error || evaluate.error} />
          )}
        </div>

        <div className="min-w-0 p-5">
          {!evaluate.data ? (
            <Empty
              icon={Languages}
              title="No comprehension result yet"
              body="Create a schedule-bound check, then answer correctly, incorrectly, in Arabic, or with unsafe catch-up language."
            />
          ) : (
            <div className="space-y-5">
              <StatusHeader
                status={evaluate.data.status}
                good={evaluate.data.status === "UNDERSTOOD"}
                title={
                  evaluate.data.status === "UNDERSTOOD"
                    ? "The patient reproduced the schedule"
                    : evaluate.data.status === "PHARMACIST_REVIEW_REQUIRED"
                      ? "Unsafe intent needs human review"
                      : "One or more instructions were misunderstood"
                }
              />
              <div className="grid grid-cols-[100px_1fr] items-center gap-5 border-b border-border pb-5">
                <div className="flex h-24 w-24 flex-col items-center justify-center rounded-full border-4 border-primary/20">
                  <span className="mono text-2xl font-semibold text-primary">
                    {evaluate.data.score}
                  </span>
                  <span className="mono text-[9px] uppercase text-muted-foreground">Match</span>
                </div>
                <div className="space-y-2">
                  {evaluate.data.checks.map((check) => (
                    <div key={check.profile_id} className="flex items-start gap-2 text-sm">
                      {check.understood ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--verified)]" />
                      ) : (
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                      )}
                      <div>
                        <div>{check.medicine}</div>
                        {!check.understood && (
                          <div className="mono mt-1 text-[9px] uppercase text-destructive">
                            {check.issues.join(" / ").replaceAll("_", " ")}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {evaluate.data.passport ? (
                <div className="border-s-4 border-[color:var(--verified)] bg-[color:var(--verified)]/5 px-4 py-4">
                  <div className="flex items-center gap-2 text-[color:var(--verified)]">
                    <ShieldCheck className="h-5 w-5" />
                    <span className="font-semibold">Comprehension passport issued</span>
                  </div>
                  <div className="mono mt-2 text-[10px] text-muted-foreground">
                    {evaluate.data.passport.passport_id} / schedule{" "}
                    {evaluate.data.passport.schedule_session_id}
                  </div>
                </div>
              ) : (
                <div className="border-s-4 border-[color:var(--warn)] bg-[color:var(--warn)]/5 px-4 py-4 text-sm leading-6">
                  No passport issued. {evaluate.data.retry_prompt_en}
                </div>
              )}
              <Notice>{evaluate.data.notice}</Notice>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="mono text-[10px] uppercase text-muted-foreground">{children}</div>;
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-t border-border pt-2">
      <div className="mono text-[9px] uppercase text-muted-foreground">{label}</div>
      <div className="mt-1 break-words text-xs font-medium">{value}</div>
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="mono text-[9px] uppercase text-muted-foreground">{label}</Label>
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mono bg-background text-xs"
      />
    </div>
  );
}

function StatusPill({ status, good }: { status: string; good: boolean }) {
  return (
    <span
      className={cn(
        "mono inline-flex rounded-sm px-2 py-1 text-[9px] uppercase",
        good
          ? "bg-[color:var(--verified)]/10 text-[color:var(--verified)]"
          : "bg-destructive/10 text-destructive",
      )}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}

function StatusHeader({ status, good, title }: { status: string; good: boolean; title: string }) {
  return (
    <div className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        {good ? (
          <CheckCircle2 className="h-6 w-6 text-[color:var(--verified)]" />
        ) : (
          <ShieldAlert className="h-6 w-6 text-destructive" />
        )}
        <div>
          <div className="text-base font-semibold">{title}</div>
          <div className="mono mt-1 text-[9px] uppercase text-muted-foreground">{status}</div>
        </div>
      </div>
      <StatusPill status={status} good={good} />
    </div>
  );
}

function TimelinePoint({
  label,
  local,
  utc,
  align = "left",
}: {
  label: string;
  local: string;
  utc: string;
  align?: "left" | "right";
}) {
  return (
    <div className={cn("min-w-0", align === "right" && "text-end")}>
      <div className="font-semibold">{label}</div>
      <div className="mono mt-1 text-xs text-primary">{local.replace("T", " ")}</div>
      <div className="mono mt-1 truncate text-[9px] text-muted-foreground">{utc}</div>
    </div>
  );
}

function Metric({
  label,
  value,
  emphasis = false,
  danger = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="min-w-0 border-s border-border ps-3 first:border-s-0 first:ps-0">
      <div className="mono text-[9px] uppercase text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mono mt-1 truncate text-base font-semibold",
          emphasis && "text-primary",
          danger && "text-destructive",
        )}
      >
        {value}
      </div>
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-s-2 border-primary/30 ps-3 text-xs leading-5 text-muted-foreground">
      {children}
    </div>
  );
}

function Empty({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof AlarmClock;
  title: string;
  body: string;
}) {
  return (
    <div className="flex min-h-80 flex-col items-center justify-center px-5 text-center">
      <Icon className="h-8 w-8 text-primary/45" />
      <div className="mt-3 text-sm font-medium">{title}</div>
      <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{body}</p>
      <ArrowRight className="mt-4 h-4 w-4 rotate-90 text-primary/30 lg:rotate-180" />
    </div>
  );
}
