import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BrainCircuit,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Loader2,
  MessageSquareText,
  History,
  RotateCcw,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { useAuth } from "@/auth-store";
import {
  api,
  type PharmacistMedication,
  type PharmacistReview,
  type SimilarCases,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/review/$token")({
  head: () => ({ meta: [{ title: "Review patient timing plan - HILAL Rx" }] }),
  component: PharmacistCaseReview,
});

type Decision = "approve" | "revise" | "reject";

const templates: Record<Decision, string> = {
  approve:
    "I reviewed the recorded prescription and timing plan. The proposed times fit the recorded rules.",
  revise:
    "Please ask your prescriber to review the recorded regimen before fasting. No medicine or dose has been changed by HILAL.",
  reject:
    "I could not agree a safe fasting timetable using the recorded prescription. Please contact your prescriber before fasting.",
};

function PharmacistCaseReview() {
  const { token } = Route.useParams();
  const authToken = useAuth((state) => state.token);
  const user = useAuth((state) => state.user);
  const client = useQueryClient();
  const [note, setNote] = useState(templates.approve);
  const [caseMessage, setCaseMessage] = useState("");
  const [selectedDecision, setSelectedDecision] = useState<Decision>("approve");
  const [completed, setCompleted] = useState<PharmacistReview | null>(null);
  const allowed = Boolean(
    authToken && user?.role === "PHARMACIST" && user.pharmacist_verification?.status === "VERIFIED",
  );
  const review = useQuery({
    queryKey: ["pharmacist-review", token],
    queryFn: () => api.reviewCase(token),
    enabled: allowed,
    retry: false,
  });
  const similarCases = useQuery({
    queryKey: ["similar-reviewed-cases", token],
    queryFn: () => api.similarCases(token),
    enabled: allowed,
    retry: false,
  });
  useEffect(() => {
    if (review.data && !review.data.feasible && selectedDecision === "approve") {
      setSelectedDecision("revise");
      setNote(templates.revise);
    }
  }, [review.data, selectedDecision]);
  const decide = useMutation({
    mutationFn: () => api.reviewDecision(token, selectedDecision, note.trim()),
    onSuccess: (response) => {
      setCompleted(response);
      client.setQueryData(["pharmacist-review", token], response);
      void client.invalidateQueries({ queryKey: ["pharmacist-dashboard"] });
    },
  });
  const sendMessage = useMutation({
    mutationFn: () => api.sendPharmacistMessage(token, caseMessage.trim()),
    onSuccess: (response) => {
      setCaseMessage("");
      client.setQueryData<PharmacistReview>(["pharmacist-review", token], (current) =>
        current
          ? {
              ...current,
              conversation: response.messages,
              review_status: response.status,
            }
          : current,
      );
      void client.invalidateQueries({ queryKey: ["pharmacist-dashboard"] });
    },
  });

  if (!allowed) {
    return (
      <section className="mx-auto max-w-xl py-16 text-center">
        <ShieldCheck className="mx-auto h-10 w-10 text-primary" />
        <h1 className="mt-5 text-2xl font-bold">Pharmacist sign-in required</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          This case can only be opened by an actively verified pharmacist. Sign in, then open it
          from your assigned review queue.
        </p>
        <Button asChild className="mt-6">
          <Link to="/login" search={{ next: undefined, intent: undefined }}>
            Go to secure sign-in
          </Link>
        </Button>
      </section>
    );
  }

  if (review.isPending) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center gap-3 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" /> Opening the assigned case
      </div>
    );
  }

  if (review.error || !review.data) {
    return (
      <section className="mx-auto max-w-xl py-16 text-center">
        <XCircle className="mx-auto h-10 w-10 text-destructive" />
        <h1 className="mt-5 text-2xl font-bold">This review link is no longer available</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          It may have expired or already been completed. Check the live queue for current cases.
        </p>
        <Button asChild variant="outline" className="mt-6">
          <Link to="/pharmacist">
            <ArrowLeft /> Return to review queue
          </Link>
        </Button>
      </section>
    );
  }

  const data = completed ?? review.data;
  if (completed) return <DecisionComplete data={completed} />;

  const choose = (decision: Decision) => {
    setSelectedDecision(decision);
    setNote(templates[decision]);
  };
  const authorityUpdated = (response: PharmacistReview) => {
    client.setQueryData(["pharmacist-review", token], response);
    if (response.review_status.state === "APPROVED") setCompleted(response);
    void client.invalidateQueries({ queryKey: ["pharmacist-dashboard"] });
  };

  return (
    <div className="page-enter space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Button asChild variant="ghost" size="sm">
          <Link to="/pharmacist">
            <ArrowLeft /> Review queue
          </Link>
        </Button>
        <span className="mono text-[9px] uppercase text-muted-foreground">
          {data.case_label || `Case ${data.case_id}`}
        </span>
      </div>

      <header className="glass-console text-foreground">
        <div className="grid md:grid-cols-[1fr_auto]">
          <div className="p-6 md:p-8">
            <div className="mono flex items-center gap-2 text-[9px] uppercase text-cyan">
              <span className="h-px w-7 bg-cyan" /> Assigned clinical review
            </div>
            <h1 className="mt-4 text-2xl font-bold sm:text-3xl">
              {data.case_label ||
                (data.feasible
                  ? "A valid timing plan is available"
                  : "No valid fasting timetable was found")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              {data.demo_story ||
                "Review the prescription facts and arithmetic, then send one clear outcome back to the patient. HILAL does not change the prescribed dose or frequency."}
            </p>
          </div>
          <div className="flex min-w-48 items-center border-t border-border px-6 py-5 md:border-s md:border-t-0">
            <div>
              <div className="mono text-[8px] uppercase text-muted-foreground">Eating window</div>
              <div className="mono mt-2 text-2xl font-bold text-cyan">
                {formatMinutes(data.window?.eating_window_min ?? 0)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {data.window?.iftar} to {data.window?.suhoor_end}
              </div>
            </div>
          </div>
        </div>
      </header>

      <CaseLensPanel data={similarCases.data} loading={similarCases.isPending} />

      <div className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-5">
          <section className="instrument-panel overflow-hidden rounded-lg bg-card">
            <SectionTitle
              icon={ClipboardCheck}
              eyebrow="Prescription facts"
              title="Recorded medicines"
            />
            <div className="divide-y divide-border">
              {data.medications.map((medicine, index) => (
                <div
                  key={`${medicine.profile_id}-${index}`}
                  className="flex items-start gap-3 px-5 py-4 md:px-6"
                >
                  <span className="mono flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground">
                    {index + 1}
                  </span>
                  <div>
                    <p className="font-semibold">{medicine.name_en}</p>
                    <p className="mt-1 text-xs font-medium text-primary">
                      {medicine.constraint_status === "PRESCRIPTION_RECORDED"
                        ? "Timing copied from the current prescription"
                        : "Timing facts linked to the reviewed medicine profile"}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {medicine.provenance_note}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="instrument-panel overflow-hidden rounded-lg bg-card">
            <SectionTitle
              icon={Clock3}
              eyebrow="Arithmetic evidence"
              title={data.feasible ? "Proposed dose times" : "Why the timetable does not fit"}
            />
            {data.feasible && data.schedule?.length ? (
              <div className="divide-y divide-border">
                {data.schedule.map((dose, index) => (
                  <div
                    key={`${dose.profile_id}-${dose.index}-${index}`}
                    className="grid grid-cols-[32px_1fr_auto] items-center gap-3 px-5 py-4 md:px-6"
                  >
                    <span className="mono text-xs text-muted-foreground">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <p className="text-sm font-semibold">{dose.name_en}</p>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        {dose.rationale}
                      </p>
                    </div>
                    <time className="mono text-base font-bold text-primary">{dose.wall}</time>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-4 px-5 py-5 md:px-6">
                {(data.blocking_constraints ?? []).map((constraint, index) => (
                  <div
                    key={index}
                    className="flex gap-3 rounded-md border border-destructive/15 bg-destructive/5 p-4 text-sm leading-6"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                    {String(
                      constraint.describe ??
                        constraint.medicine ??
                        "A recorded timing rule cannot be satisfied.",
                    )}
                  </div>
                ))}
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-4 text-xs leading-5 text-foreground/75">
                  {String(
                    (data as PharmacistReview & { proof?: string }).proof ??
                      "No safe placement is available under the recorded rules.",
                  )}
                </pre>
              </div>
            )}
          </section>

          <section className="instrument-panel overflow-hidden rounded-lg bg-card">
            <SectionTitle
              icon={MessageSquareText}
              eyebrow="Patient connection"
              title="Private case conversation"
            />
            <div className="p-5 md:p-6">
              <p className="text-sm leading-6 text-muted-foreground">
                Ask for practical context without closing the review. Messages stay attached to this
                case and do not alter the prescription or arithmetic.
              </p>

              {data.conversation?.length ? (
                <div className="mt-4 max-h-72 space-y-3 overflow-y-auto pe-1" aria-live="polite">
                  {data.conversation.map((item) => {
                    const mine = item.sender_role === "PHARMACIST";
                    return (
                      <div
                        key={item.id}
                        className={`flex ${mine ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[88%] rounded-md px-3 py-2.5 text-sm leading-6 ${
                            mine
                              ? "bg-primary text-primary-foreground"
                              : "bg-secondary text-foreground"
                          }`}
                        >
                          <div
                            className={`text-[10px] font-semibold ${mine ? "text-primary-foreground/70" : "text-muted-foreground"}`}
                          >
                            {mine ? "You" : item.sender_name} · {messageTime(item.sent_at)}
                          </div>
                          <p className="mt-1 whitespace-pre-wrap">{item.text}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-4 rounded-md bg-muted/45 px-3 py-3 text-sm text-muted-foreground">
                  No messages yet. The patient has shared the prescription facts and timing check.
                </p>
              )}

              <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <label htmlFor="pharmacist-case-message" className="sr-only">
                    Message the patient
                  </label>
                  <Textarea
                    id="pharmacist-case-message"
                    value={caseMessage}
                    onChange={(event) => setCaseMessage(event.target.value)}
                    rows={2}
                    maxLength={1000}
                    placeholder="Ask one focused question before deciding."
                    className="resize-none bg-background"
                  />
                </div>
                <Button
                  type="button"
                  onClick={() => sendMessage.mutate()}
                  disabled={caseMessage.trim().length === 0 || sendMessage.isPending}
                  className="h-11"
                >
                  {sendMessage.isPending ? <Loader2 className="animate-spin" /> : <Send />}
                  Send
                </Button>
              </div>
              {sendMessage.error && (
                <p className="mt-2 text-xs text-destructive">
                  The message was not sent. Check the connection and try again.
                </p>
              )}
            </div>
          </section>
        </div>

        <section className="instrument-panel h-fit overflow-hidden rounded-lg bg-card xl:sticky xl:top-24">
          <SectionTitle
            icon={MessageSquareText}
            eyebrow="Shared decision"
            title="Complete this review"
          />
          <div className="space-y-5 p-5 md:p-6">
            <div className="grid gap-2">
              {data.feasible && (
                <DecisionButton
                  active={selectedDecision === "approve"}
                  icon={CheckCircle2}
                  title="Agree this timing plan"
                  body="The recorded regimen has a valid timetable."
                  onClick={() => choose("approve")}
                />
              )}
              <DecisionButton
                active={selectedDecision === "revise"}
                icon={RotateCcw}
                title="Request prescription review"
                body="Return the case with a clear reason for the patient or prescriber."
                onClick={() => choose("revise")}
              />
              <DecisionButton
                active={selectedDecision === "reject"}
                icon={XCircle}
                title="No fasting timetable agreed"
                body="Record that timing alone cannot resolve this plan."
                onClick={() => choose("reject")}
              />
            </div>

            <div>
              <label htmlFor="patient-note" className="text-sm font-semibold">
                Message the patient will receive
              </label>
              <Textarea
                id="patient-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={5}
                className="mt-2 resize-none bg-background leading-6"
              />
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                Keep this factual. Do not create a new dose, frequency or diagnosis.
              </p>
            </div>

            <Button
              className="h-12 w-full"
              variant={selectedDecision === "reject" ? "destructive" : "default"}
              onClick={() => decide.mutate()}
              disabled={
                decide.isPending || (selectedDecision !== "approve" && note.trim().length < 3)
              }
            >
              {decide.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
              Record decision and notify patient
            </Button>
            {decide.error && (
              <p className="rounded-md bg-destructive/8 p-3 text-xs leading-5 text-destructive">
                {(decide.error as Error).message}
              </p>
            )}
          </div>
        </section>
      </div>

      {!data.feasible && (
        <ClinicalAuthorityTools token={token} data={data} onUpdated={authorityUpdated} />
      )}
    </div>
  );
}

function CaseLensPanel({ data, loading }: { data?: SimilarCases; loading: boolean }) {
  return (
    <section className="overflow-hidden rounded-lg border border-cyan/25 bg-glass-deep text-foreground">
      <div className="grid lg:grid-cols-[0.72fr_1.28fr]">
        <div className="border-b border-border p-5 lg:border-b-0 lg:border-e lg:p-6">
          <div className="mono flex items-center gap-2 text-[9px] uppercase text-cyan">
            <BrainCircuit className="h-4 w-4" /> CaseLens assistant
          </div>
          <h2 className="mt-3 text-xl font-bold">Recall relevant reviewed cases</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Evidence-bounded retrieval compares medicines, binding rules, fit outcome and fasting
            window. It never copies a previous decision.
          </p>
          <div className="mono mt-4 inline-flex rounded-md bg-cyan/10 px-2 py-1 text-[9px] uppercase text-cyan">
            {data?.mode.replaceAll("_", " ") ?? "Loading case memory"}
          </div>
        </div>

        <div className="p-5 lg:p-6">
          {loading ? (
            <div className="flex min-h-28 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-cyan" /> Searching this pharmacy's case
              memory
            </div>
          ) : data?.matches.length ? (
            <div className="grid gap-3 xl:grid-cols-3">
              {data.matches.map((match) => (
                <article
                  key={match.case_id}
                  className="rounded-md border border-border bg-wash p-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="mono text-[9px] uppercase text-cyan">Previous review</span>
                    <span className="mono rounded-sm bg-wash px-2 py-1 text-[9px] text-muted-foreground">
                      {match.similarity_score}% match
                    </span>
                  </div>
                  <h3 className="mt-3 text-sm font-semibold">{match.case_label}</h3>
                  <p className="mt-2 text-xs font-medium leading-5 text-cyan">
                    {match.recorded_outcome}
                  </p>
                  <ul className="mt-3 space-y-2">
                    {match.shared_factors.slice(0, 3).map((factor) => (
                      <li
                        key={factor}
                        className="flex gap-2 text-xs leading-5 text-muted-foreground"
                      >
                        <History className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan" /> {factor}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          ) : (
            <div className="flex min-h-28 items-center gap-3 rounded-md border border-dashed border-border px-4 text-sm text-muted-foreground">
              <History className="h-5 w-5 text-cyan" />
              No sufficiently similar completed review is available yet. Assess this case from its
              own prescription facts and arithmetic.
            </div>
          )}
          {data && <p className="mt-4 text-xs leading-5 text-muted-foreground">{data.notice}</p>}
        </div>
      </div>
    </section>
  );
}

function DecisionComplete({ data }: { data: PharmacistReview }) {
  return (
    <section className="mx-auto max-w-2xl py-12">
      <div className="instrument-panel overflow-hidden rounded-lg bg-card text-center">
        <div className="bg-[color:var(--verified)]/10 px-6 py-8">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[color:var(--verified)]" />
          <h1 className="mt-4 text-2xl font-bold">Decision sent to the patient</h1>
          <p className="mt-2 text-sm text-muted-foreground">{data.review_status.label}</p>
        </div>
        {data.review_status.decision_note && (
          <blockquote className="mx-6 my-6 border-s-2 border-primary ps-4 text-start text-sm leading-6">
            {data.review_status.decision_note}
          </blockquote>
        )}
        <div className="border-t border-border p-5">
          <Button asChild>
            <Link to="/pharmacist">
              <ArrowLeft /> Return to live queue
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

function SectionTitle({
  icon: Icon,
  eyebrow,
  title,
}: {
  icon: typeof Clock3;
  eyebrow: string;
  title: string;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-border bg-secondary/40 px-5 py-4 md:px-6">
      <Icon className="h-5 w-5 text-primary" />
      <div>
        <div className="mono text-[8px] uppercase text-muted-foreground">{eyebrow}</div>
        <h2 className="mt-1 text-lg font-semibold">{title}</h2>
      </div>
    </div>
  );
}

function DecisionButton({
  active,
  icon: Icon,
  title,
  body,
  onClick,
}: {
  active: boolean;
  icon: typeof Check;
  title: string;
  body: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-20 w-full items-start gap-3 rounded-md border p-4 text-start transition-colors ${
        active ? "border-primary bg-primary/6" : "border-border hover:bg-muted/50"
      }`}
    >
      <Icon
        className={`mt-0.5 h-5 w-5 shrink-0 ${active ? "text-primary" : "text-muted-foreground"}`}
      />
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">{body}</span>
      </span>
    </button>
  );
}

type NumericRelaxField =
  "min_interval_min" | "max_interval_min" | "min_gap_after_food_min" | "min_gap_before_food_min";

const relaxFields: Array<{ value: NumericRelaxField; label: string }> = [
  { value: "min_interval_min", label: "Minimum time between doses" },
  { value: "max_interval_min", label: "Maximum time between doses" },
  { value: "min_gap_after_food_min", label: "Minimum gap after food" },
  { value: "min_gap_before_food_min", label: "Minimum gap before food" },
];

function ClinicalAuthorityTools({
  token,
  data,
  onUpdated,
}: {
  token: string;
  data: PharmacistReview;
  onUpdated: (response: PharmacistReview) => void;
}) {
  const initialProfile = data.medications[0];
  const [profileId, setProfileId] = useState(initialProfile?.profile_id ?? "");
  const [fieldName, setFieldName] = useState<NumericRelaxField>("min_interval_min");
  const [newValue, setNewValue] = useState("");
  const [relaxReason, setRelaxReason] = useState("");
  const [relaxOutcome, setRelaxOutcome] = useState("");
  const [manualReason, setManualReason] = useState("");
  const [manualTimes, setManualTimes] = useState<Record<string, string[]>>(() =>
    emptyManualTimes(data.medications),
  );

  const selectedProfile =
    data.medications.find((medicine) => medicine.profile_id === profileId) ?? initialProfile;
  const currentValue = selectedProfile ? numericConstraint(selectedProfile, fieldName) : null;
  const canRelaxSelected = selectedProfile?.constraint_status !== "PRESCRIPTION_RECORDED";

  useEffect(() => {
    if (newValue !== "" || currentValue == null) return;
    setNewValue(String(currentValue));
  }, [currentValue, newValue]);

  const relax = useMutation({
    mutationFn: () =>
      api.relaxReview(token, {
        profile_id: profileId,
        field_name: fieldName,
        new_value: Number.parseInt(newValue, 10),
        reason: relaxReason.trim(),
      }),
    onSuccess: (response) => {
      setRelaxOutcome(
        response.feasible
          ? "The revised premise now produces a valid timetable."
          : "The rule was recorded and the solver re-ran. Another timing rule still prevents a valid timetable.",
      );
      onUpdated(response);
    },
  });

  const manualPayload = Object.fromEntries(
    data.medications.map((medicine) => [
      medicine.profile_id,
      (manualTimes[medicine.profile_id] ?? []).map((value) =>
        wallTimeToOffset(value, data.window?.iftar ?? "00:00"),
      ),
    ]),
  );
  const allManualTimesEntered = data.medications.every(
    (medicine) =>
      (manualTimes[medicine.profile_id] ?? []).length === medicine.doses_per_day &&
      (manualTimes[medicine.profile_id] ?? []).every(Boolean),
  );
  const prescribe = useMutation({
    mutationFn: () => api.prescribeReviewTimes(token, manualReason.trim(), manualPayload),
    onSuccess: onUpdated,
  });

  const selectProfile = (value: string) => {
    setProfileId(value);
    const profile = data.medications.find((medicine) => medicine.profile_id === value);
    const valueForField = profile ? numericConstraint(profile, fieldName) : null;
    setNewValue(valueForField == null ? "" : String(valueForField));
    setRelaxOutcome("");
  };
  const selectField = (value: NumericRelaxField) => {
    setFieldName(value);
    const valueForField = selectedProfile ? numericConstraint(selectedProfile, value) : null;
    setNewValue(valueForField == null ? "" : String(valueForField));
    setRelaxOutcome("");
  };
  const updateManualTime = (profile: PharmacistMedication, doseIndex: number, value: string) => {
    setManualTimes((current) => {
      const values = [...(current[profile.profile_id] ?? [])];
      values[doseIndex] = value;
      return { ...current, [profile.profile_id]: values };
    });
  };

  return (
    <section className="instrument-panel overflow-hidden rounded-lg bg-card">
      <div className="border-b border-border bg-glass-deep px-5 py-6 text-foreground md:px-7">
        <div className="mono text-[9px] uppercase text-cyan">Bounded clinical authority</div>
        <h2 className="mt-2 text-2xl font-bold">Resolve the timing conflict</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
          The arithmetic never bends. You may change one documented patient-specific timing premise
          and re-run it, record times you own on clinical judgement, or return the regimen for
          prescriber review. Dose and frequency cannot be changed here.
        </p>
      </div>

      {data.pending_override_changes?.length ? (
        <div className="border-b border-border bg-[color:var(--warn)]/8 px-5 py-4 md:px-7">
          <div className="text-sm font-semibold">Changes already recorded in this review</div>
          <ul className="mt-2 space-y-1 text-xs leading-5 text-foreground/75">
            {data.pending_override_changes.map((change) => (
              <li key={change}>• {change}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid lg:grid-cols-2">
        <div className="border-b border-border p-5 lg:border-b-0 lg:border-e md:p-6">
          <div className="flex items-start gap-3">
            <span className="mono flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
              01
            </span>
            <div>
              <h3 className="font-semibold">Change a reviewed timing premise</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                HILAL records the original value, new value, your name and reason, then re-runs the
                solver. If another rule still binds, the case stays open.
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <AuthorityField label="Medicine">
              <select
                value={profileId}
                onChange={(event) => selectProfile(event.target.value)}
                className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
              >
                {data.medications.map((medicine) => (
                  <option key={medicine.profile_id} value={medicine.profile_id}>
                    {medicine.name_en}
                  </option>
                ))}
              </select>
            </AuthorityField>
            <AuthorityField label="Timing rule">
              <select
                value={fieldName}
                onChange={(event) => selectField(event.target.value as NumericRelaxField)}
                disabled={!canRelaxSelected}
                className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
              >
                {relaxFields.map((field) => (
                  <option key={field.value} value={field.value}>
                    {field.label}
                  </option>
                ))}
              </select>
            </AuthorityField>
            <AuthorityField label="Current value">
              <div className="flex h-10 items-center rounded-md bg-muted px-3 text-sm font-semibold">
                {currentValue == null ? "Not set" : `${currentValue} minutes`}
              </div>
            </AuthorityField>
            <AuthorityField label="Patient-specific value (minutes)">
              <Input
                type="number"
                min={0}
                max={1439}
                step={1}
                value={newValue}
                onChange={(event) => setNewValue(event.target.value)}
                disabled={!canRelaxSelected}
              />
            </AuthorityField>
          </div>
          <div className="mt-4">
            <AuthorityField label="Clinical reason">
              <Textarea
                value={relaxReason}
                onChange={(event) => setRelaxReason(event.target.value)}
                rows={3}
                maxLength={1000}
                placeholder="State why this label-derived timing rule is being treated differently for this patient."
                className="resize-none"
                disabled={!canRelaxSelected}
              />
            </AuthorityField>
          </div>
          {!canRelaxSelected && (
            <div className="mt-4 rounded-md border border-[color:var(--warn)]/35 bg-[color:var(--warn)]/8 px-4 py-3 text-sm leading-6 text-foreground/80">
              This timing rule was recorded from the prescription. It cannot be weakened with RELAX.
              Return the case for prescription review, or record pharmacist-set times with clear
              ownership below.
            </div>
          )}
          <Button
            type="button"
            className="mt-4 w-full"
            onClick={() => relax.mutate()}
            disabled={
              relax.isPending ||
              !profileId ||
              !canRelaxSelected ||
              newValue === "" ||
              !Number.isFinite(Number(newValue)) ||
              relaxReason.trim().length < 3
            }
          >
            {relax.isPending ? <Loader2 className="animate-spin" /> : <RotateCcw />}
            Record change and re-run arithmetic
          </Button>
          {(relax.error || relaxOutcome) && (
            <p
              className={`mt-3 rounded-md px-3 py-3 text-xs leading-5 ${
                relax.error ? "bg-destructive/8 text-destructive" : "bg-muted text-foreground/80"
              }`}
            >
              {relax.error ? (relax.error as Error).message : relaxOutcome}
            </p>
          )}
        </div>

        <div className="p-5 md:p-6">
          <div className="flex items-start gap-3">
            <span className="mono flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-warn/15 text-xs font-bold text-warn">
              02
            </span>
            <div>
              <h3 className="font-semibold">Record pharmacist-set times</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Use only when no constraint-satisfying timetable exists and you are taking
                responsibility for the exact times. The solver does not certify this schedule.
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            {data.medications.map((medicine) => (
              <fieldset key={medicine.profile_id} className="rounded-md border border-border p-4">
                <legend className="px-1 text-sm font-semibold">{medicine.name_en}</legend>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  {Array.from({ length: medicine.doses_per_day }, (_, index) => (
                    <AuthorityField key={index} label={`Dose ${index + 1}`}>
                      <Input
                        type="time"
                        value={manualTimes[medicine.profile_id]?.[index] ?? ""}
                        onChange={(event) => updateManualTime(medicine, index, event.target.value)}
                      />
                    </AuthorityField>
                  ))}
                </div>
              </fieldset>
            ))}
            <AuthorityField label="Clinical reason and ownership note">
              <Textarea
                value={manualReason}
                onChange={(event) => setManualReason(event.target.value)}
                rows={3}
                maxLength={1000}
                placeholder="Explain why a hand-set schedule is appropriate for this patient."
                className="resize-none"
              />
            </AuthorityField>
          </div>
          <Button
            type="button"
            variant="outline"
            className="mt-4 w-full border-[color:var(--warn)]/45 text-foreground hover:bg-[color:var(--warn)]/8"
            onClick={() => prescribe.mutate()}
            disabled={
              prescribe.isPending || !allManualTimesEntered || manualReason.trim().length < 3
            }
          >
            {prescribe.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
            Record pharmacist-owned schedule
          </Button>
          {prescribe.error && (
            <p className="mt-3 rounded-md bg-destructive/8 px-3 py-3 text-xs leading-5 text-destructive">
              {(prescribe.error as Error).message}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function AuthorityField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function numericConstraint(profile: PharmacistMedication, field: NumericRelaxField) {
  return profile[field];
}

function emptyManualTimes(medications: PharmacistMedication[]) {
  return Object.fromEntries(
    medications.map((medicine) => [
      medicine.profile_id,
      Array.from({ length: medicine.doses_per_day }, () => ""),
    ]),
  );
}

function wallTimeToOffset(value: string, iftar: string) {
  const [hour, minute] = value.split(":").map(Number);
  const [iftarHour, iftarMinute] = iftar.split(":").map(Number);
  const wall = hour * 60 + minute;
  const start = iftarHour * 60 + iftarMinute;
  return (wall - start + 1440) % 1440;
}

function formatMinutes(value: number) {
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

function messageTime(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "just now";
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}
