import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  api,
  ApiError,
  type Calibration,
  type CaseRequest,
  type CaseResponse,
  type MonthCalendarDay,
  type MonthSolveResponse,
  type NearbyPharmacy,
  type PrescanResponse,
  type ScanBody,
  type ScheduleDay,
  type ScheduleDose,
} from "@/lib/api";
import { useApp, type MyMedicine } from "@/store";
import { useAuth } from "@/auth-store";
import { useI18n } from "@/lib/i18n";
import {
  medicineHasSolverRule,
  prescriptionRuleForMedicine,
  prescriptionTimingSummary,
} from "@/lib/prescription";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { NearbyPharmacies } from "@/components/NearbyPharmacies";
import { PharmacyHandoff } from "@/components/PharmacyHandoff";
import { ConstraintTimeline24h } from "@/components/ConstraintTimeline24h";
import { MusConflictDiagram } from "@/components/MusConflictDiagram";
import { LatitudeSensitivityMatrix } from "@/components/LatitudeSensitivityMatrix";
import { RecruiterSandboxBar } from "@/components/RecruiterSandboxBar";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpenCheck,
  Bell,
  BellRing,
  Calculator,
  CalendarPlus,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Copy,
  LogIn,
  MessageSquareText,
  Moon,
  Pencil,
  Pill,
  Printer,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sunrise,
} from "lucide-react";

export const Route = createFileRoute("/result")({
  head: () => ({
    meta: [
      { title: "Fast check - HILAL Rx" },
      {
        name: "description",
        content: "Prescan of your regimen against the fasting eating window.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResultPage,
});

type FitStatus = "FITS" | "TIGHT" | "IMPOSSIBLE";

function ResultPage() {
  const { t } = useI18n();
  const { calibration, start_date, days, medicines, demoIds, isDemoCase } = useApp();
  const activeReferral = useApp((state) => state.activeReferral);
  const setActiveReferral = useApp((state) => state.setActiveReferral);
  const userId = useAuth((state) => state.user?.id);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);
  const [handoffPharmacy, setHandoffPharmacy] = useState<NearbyPharmacy | null>(null);

  const prescriptionRules = useMemo(
    () =>
      demoIds?.length
        ? []
        : medicines.map(prescriptionRuleForMedicine).filter((rule) => rule !== null),
    [demoIds, medicines],
  );
  const medicationIds = useMemo(() => {
    if (demoIds && demoIds.length > 0) return demoIds;
    const customCatalogueIds = new Set(prescriptionRules.map((rule) => rule.catalogue_id));
    return medicines
      .filter((medicine) => medicine.solver_eligible && !customCatalogueIds.has(medicine.id))
      .map((medicine) => medicine.solver_profile_id || medicine.id)
      .filter(Boolean) as string[];
  }, [demoIds, medicines, prescriptionRules]);
  const prescriptionOnlyMedicines = useMemo(
    () => (demoIds?.length ? [] : medicines.filter((medicine) => !medicineHasSolverRule(medicine))),
    [demoIds, medicines],
  );
  const solverInputCount = medicationIds.length + prescriptionRules.length;
  // Older persisted presets predate isDemoCase, so demoIds remains a safe fallback.
  const demoMode = isDemoCase || Boolean(demoIds?.length);

  const scanBody = useMemo<ScanBody>(
    () => ({
      calibration,
      start_date,
      days,
      medication_ids: medicationIds,
      prescription_rules: prescriptionRules,
      demo_mode: demoMode,
    }),
    [calibration, days, demoMode, medicationIds, prescriptionRules, start_date],
  );

  const prescan = useQuery({
    queryKey: ["prescan", scanBody],
    queryFn: () => api.prescan(scanBody),
    enabled: solverInputCount > 0,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const month = useQuery({
    queryKey: ["month-solve", scanBody],
    queryFn: () => api.monthSolve(scanBody),
    enabled: solverInputCount > 0,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const status = resolveStatus(prescan.data, month.data);
  const calendar = month.data?.calendar ?? [];
  const effectiveDayIndex = selectedDayIndex ?? calendar[0]?.day_index ?? 1;
  const selectedDay = calendar.find((day) => day.day_index === effectiveDayIndex) ?? calendar[0];
  const referenceDay = selectedDay?.feasible
    ? selectedDay
    : nearestFeasibleDay(calendar, effectiveDayIndex);
  const dayCaseBody = referenceDay
    ? caseRequest(calibration.city, referenceDay, medicationIds, prescriptionRules, demoMode)
    : null;

  const dayCase = useQuery({
    queryKey: ["day-case", dayCaseBody],
    queryFn: () => api.createCase(dayCaseBody!),
    enabled: !!dayCaseBody,
    staleTime: Infinity,
    retry: false,
  });

  if (!demoIds?.length && medicines.length > 0 && solverInputCount === 0) {
    return (
      <PrescriptionOnlyResult
        medicines={medicines}
        calibration={calibration}
        startDate={start_date}
        days={days}
      />
    );
  }

  if (solverInputCount === 0) {
    return <EmptyState message={t("result_empty")} />;
  }

  if (prescan.isPending || month.isPending) {
    return <ResultLoading />;
  }

  if (prescan.error || month.error || !prescan.data || !month.data || !status) {
    const error = (prescan.error || month.error) as Error | null;
    return (
      <div className="glass-panel rounded-lg p-6 md:p-8">
        <div className="flex items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-destructive/10 text-destructive">
            <ShieldAlert className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold text-foreground">{t("result_error")}</h1>
            <p className="mt-2 max-w-xl text-base leading-7 text-muted-foreground">
              Your medicines are still saved. Check your connection and try the fasting check again.
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => {
              void prescan.refetch();
              void month.refetch();
            }}
          >
            Try again
          </Button>
          <Button asChild variant="outline">
            <Link to="/medicines">Change medicines</Link>
          </Button>
        </div>
        {error?.message && (
          <details className="mt-5 text-sm text-muted-foreground">
            <summary className="cursor-pointer font-semibold text-primary">
              Technical details
            </summary>
            <p className="mt-2 break-words rounded-md bg-muted/45 p-3">{error.message}</p>
          </details>
        )}
      </div>
    );
  }

  const p = prescan.data;
  const m = month.data;
  const schedule = referenceDay ? caseSchedule(dayCase.data, referenceDay) : [];
  const fallbackSchedule =
    schedule.length > 0 ? schedule : referenceDay?.day_index === 1 ? extractSchedule(p) : [];
  const selectedSchedule = selectedDay?.feasible ? fallbackSchedule : [];
  const referenceSchedule = selectedDay?.feasible ? [] : fallbackSchedule;
  // Day cases and prescan schedules are previews. Only a reviewed case can release events.
  const approvalBlocked = m.approval_blocked !== false;
  const manualDoses = prescriptionReminderDoses(prescriptionOnlyMedicines);
  const referralDay =
    calendar.find((day) => day.day_index === m.first_failure?.day_index) ??
    selectedDay ??
    calendar[0];
  const referralBody = referralDay
    ? caseRequest(calibration.city, referralDay, medicationIds, prescriptionRules, demoMode)
    : null;

  return (
    <div className="result-workspace page-enter space-y-6">
      <OutcomeHeader
        status={status}
        p={p}
        month={m}
        prescriptionOnlyCount={prescriptionOnlyMedicines.length}
      />
      <MetricsStrip
        status={status}
        p={p}
        month={m}
        medicineCount={demoIds?.length ? medicationIds.length : medicines.length}
      />

      <RecruiterSandboxBar stayOnResult />

      <div className="result-columns grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.06fr)]">
        <div className="min-w-0 space-y-5">
          <MonthForecast
            days={calendar}
            selectedDayIndex={selectedDay?.day_index ?? 1}
            firstFailureDay={m.first_failure?.day_index}
            tightestDay={m.tightest_day.day_index}
            onSelect={setSelectedDayIndex}
          />

          {activeReferral && (
            <PatientReviewTracker
              key={`${userId}-${activeReferral.case_id}`}
              caseId={activeReferral.case_id}
              userId={userId}
              reminderDate={activeReferral.reminderDate ?? start_date}
              approvalBlocked={approvalBlocked}
              onStartAgain={() => setActiveReferral(null)}
            />
          )}

          {!demoIds?.length && medicines.length > 0 && (
            <PrescriptionSummary medicines={medicines} />
          )}
          {!approvalBlocked && selectedDay && manualDoses.length > 0 && (
            <ReminderPanel key={selectedDay.date} date={selectedDay.date} doses={manualDoses} />
          )}

          {status === "TIGHT" && <RequirementsPanel p={p} />}
          {status === "IMPOSSIBLE" && <ImpossibleProof p={p} month={m} />}
          {status !== "FITS" && (
            <MusConflictDiagram
              fitStatus={status}
              blockingConstraints={
                m.first_failure?.blocking_constraints?.length
                  ? m.first_failure.blocking_constraints
                  : dayCase.data?.blocking_constraints
              }
              proof={m.first_failure?.proof || dayCase.data?.proof}
              eatingWindowMin={m.first_failure?.eating_window_min ?? selectedDay?.eating_window_min}
              fastDurationMin={m.first_failure?.fast_duration_min}
            />
          )}
        </div>
        <div className="min-w-0 space-y-5 xl:sticky xl:top-20">
          {selectedDay && (
            <DayInspector
              day={selectedDay}
              allDays={calendar}
              schedule={selectedSchedule}
              referenceDay={selectedDay.feasible ? undefined : referenceDay}
              referenceSchedule={referenceSchedule}
              loading={!!dayCaseBody && dayCase.isPending}
              error={dayCase.error}
              onSelect={setSelectedDayIndex}
            />
          )}

          {(approvalBlocked || !activeReferral) && (
            <TimingReviewCallout blocked={approvalBlocked}>
              {approvalBlocked ? (
                <Button asChild variant="outline">
                  <Link to="/">Check fasting settings</Link>
                </Button>
              ) : referralBody && referralDay ? (
                <SendToPharmacist
                  key={JSON.stringify([userId, referralDay.date, referralBody])}
                  body={referralBody}
                  date={referralDay.date}
                />
              ) : null}
            </TimingReviewCallout>
          )}
        </div>
      </div>
      <LatitudeSensitivityMatrix
        startDate={start_date}
        days={days}
        medicationIds={medicationIds}
        prescriptionRules={prescriptionRules}
        demoMode={demoMode}
      />

      <DecisionLedger
        status={status}
        month={m}
        prescriptionOnlyCount={prescriptionOnlyMedicines.length}
      />
      <Advisory text={m.advisory || p.advisory} />
      <Escalations
        items={m.escalations?.length ? m.escalations : p.escalations}
        prominent={status !== "FITS"}
      />

      {status !== "FITS" && referralBody && (
        <>
          <NearbyPharmacies
            selectedId={handoffPharmacy?.id}
            onPrepareHandoff={(pharmacy) => {
              setHandoffPharmacy(pharmacy);
              window.setTimeout(
                () =>
                  document
                    .getElementById("pharmacy-connect")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                0,
              );
            }}
          />
          <PharmacyHandoff body={referralBody} selectedPharmacy={handoffPharmacy} />
        </>
      )}

      <div
        className="flex flex-col-reverse gap-3 border-t border-foreground/10 pt-5 sm:flex-row sm:items-center sm:justify-between"
        data-print-hide
      >
        <HandoffActions
          status={status}
          p={p}
          month={m}
          day={selectedDay}
          schedule={selectedSchedule}
        />
      </div>

      <DemoWarning text={m.demo_warning ?? p.demo_warning ?? dayCase.data?.demo_warning} />
    </div>
  );
}

function resolveStatus(p?: PrescanResponse, m?: MonthSolveResponse): FitStatus | null {
  if (!p || !m) return null;
  if (p.resolvable) return "TIGHT";
  if (!p.clean) return "IMPOSSIBLE";
  return m.referral_recommended ? "TIGHT" : "FITS";
}

function ResultLoading() {
  const { t } = useI18n();
  return (
    <div className="space-y-4" role="status">
      <div className="h-28 animate-pulse rounded-md bg-muted" />
      <div className="h-20 animate-pulse rounded-md bg-muted" />
      <p className="mono text-xs text-muted-foreground">{t("loading")}</p>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <RecruiterSandboxBar stayOnResult />
      <div className="hairline space-y-4 rounded-md bg-card p-8 text-center">
        <p className="text-sm text-muted-foreground">{message}</p>
        <Link
          to="/medicines"
          className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          {t("nav_medicines")}
        </Link>
      </div>
    </div>
  );
}

function PrescriptionOnlyResult({
  medicines,
  calibration,
  startDate,
  days,
}: {
  medicines: MyMedicine[];
  calibration: Calibration;
  startDate: string;
  days: number;
}) {
  const preview = useQuery({
    queryKey: ["prescription-calendar", calibration, startDate, days],
    queryFn: () => api.calibrationPreview(calibration, startDate, days),
    retry: false,
  });
  const reminderDoses = prescriptionReminderDoses(medicines);

  return (
    <div className="result-workspace page-enter space-y-6">
      <header className="glass-panel overflow-hidden rounded-lg border-s-4 border-s-primary px-5 py-6 md:px-7">
        <div className="flex items-start gap-4">
          <ClipboardCheck className="mt-0.5 h-7 w-7 shrink-0 text-primary" />
          <div>
            <div className="text-sm font-semibold text-primary">Prescription saved</div>
            <h1 className="mt-1 text-2xl font-semibold tracking-normal text-foreground md:text-3xl">
              Your prescription is saved
            </h1>
            <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
              HILAL has kept the medicine, frequency, instructions and exact times exactly as you
              entered them. It has not invented a new schedule.
            </p>
          </div>
        </div>
      </header>

      <PrescriptionSummary medicines={medicines} />

      {preview.data?.first && (
        <section className="glass-panel rounded-lg p-5 md:p-6">
          <h2 className="text-lg font-semibold text-foreground">Your first fasting night</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <SimpleMetric label="Iftar" value={preview.data.first.maghrib} />
            <SimpleMetric label="Suhoor cutoff" value={preview.data.first.fajr} />
            <SimpleMetric
              label="Time available"
              value={formatDuration(preview.data.first.eating_window_min)}
            />
          </div>
          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            Keep following the prescription. Ask a pharmacist before moving a prescribed time to fit
            the fast.
          </p>
        </section>
      )}

      {reminderDoses.length > 0 ? (
        <ReminderPanel date={startDate} doses={reminderDoses} />
      ) : (
        <section className="glass-panel rounded-lg p-5 md:p-6">
          <h2 className="text-lg font-semibold text-foreground">Medicine reminders</h2>
          <p className="mt-2 text-base leading-7 text-muted-foreground">
            Add the exact clock times written on your prescription to turn on notifications.
          </p>
          <Button asChild className="mt-4">
            <Link to="/medicines">
              <Pencil /> Add prescription times
            </Link>
          </Button>
        </section>
      )}

      <div className="flex flex-wrap gap-3 border-t border-border pt-5">
        <Button asChild variant="outline">
          <Link to="/medicines">
            <ArrowLeft /> Change prescription
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/login" search={{ next: "/result", intent: undefined }}>
            <LogIn /> Sign in to contact a pharmacist
          </Link>
        </Button>
      </div>
    </div>
  );
}

function PrescriptionSummary({ medicines }: { medicines: MyMedicine[] }) {
  if (medicines.length === 0) return null;
  return (
    <section className="glass-panel overflow-hidden rounded-lg" aria-label="Your prescription">
      <div className="border-b border-border bg-secondary/35 px-5 py-4 md:px-6">
        <div className="flex items-center gap-3">
          <ClipboardCheck className="h-5 w-5 text-primary" />
          <div>
            <h2 className="text-lg font-semibold text-foreground">Your prescription</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Recorded exactly as you entered it
            </p>
          </div>
        </div>
      </div>
      <ol className="divide-y divide-border">
        {medicines.map((medicine, index) => (
          <li
            key={medicine.id}
            className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3 px-5 py-4 md:px-6"
          >
            <span className="mono flex size-8 items-center justify-center rounded-lg bg-wash text-sm font-bold text-primary">
              {index + 1}
            </span>
            <div>
              <div className="text-base font-semibold leading-6 text-foreground">
                {patientMedicineName(medicine.display_name)}
              </div>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Take {medicine.times_per_day} {medicine.times_per_day === 1 ? "time" : "times"} a
                day.
                {medicine.prescribed_times?.length
                  ? ` Prescription times: ${medicine.prescribed_times.join(", ")}.`
                  : ""}
                {medicine.instructions ? ` ${medicine.instructions}` : ""}
              </p>
              {prescriptionTimingSummary(medicine).map((line) => (
                <p key={line} className="mt-1 text-sm font-medium leading-6 text-primary">
                  {line}
                </p>
              ))}
              {medicine.prescription_constraints_confirmed && (
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Copied from the current prescription or dispensing label. HILAL did not infer this
                  instruction.
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function SimpleMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-muted/25 p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-bold text-primary" dir="ltr">
        {value}
      </div>
    </div>
  );
}

function OutcomeHeader({
  status,
  p,
  month,
  prescriptionOnlyCount,
}: {
  status: FitStatus;
  p: PrescanResponse;
  month: MonthSolveResponse;
  prescriptionOnlyCount: number;
}) {
  const config = {
    FITS: {
      icon: CheckCircle2,
      title: "Your medicine times fit",
      tone: "var(--verified)",
      subtitle: `${month.feasible_days} of ${month.days_evaluated} days fit without changing the prescription.`,
    },
    TIGHT: {
      icon: AlertTriangle,
      title: "A pharmacist should check one timing issue",
      tone: "var(--warn)",
      subtitle:
        p.first_failure_day || month.first_failure?.day_index
          ? `${month.feasible_days} of ${month.days_evaluated} days fit. The first day needing review is Day ${p.first_failure_day ?? month.first_failure?.day_index}.`
          : `All ${month.days_evaluated} days fit, but one medicine still needs a pharmacist's check.`,
    },
    IMPOSSIBLE: {
      icon: AlertTriangle,
      title: "Your prescription needs a timing review",
      tone: "var(--destructive)",
      subtitle: `HILAL found a timing conflict. Your prescription is still saved, and a pharmacist can review the options.`,
    },
  }[status];
  const Icon = config.icon;

  return (
    <header
      className="glass-console border-s-4 px-5 py-7 md:px-8 md:py-8"
      style={{ borderInlineStartColor: config.tone }}
    >
      <div className="flex items-start gap-4">
        <Icon className="mt-0.5 h-7 w-7 shrink-0" style={{ color: config.tone }} />
        <div className="min-w-0">
          <div className="console-label">Fast Check</div>
          <h1 className="mt-2 text-2xl font-bold md:text-4xl" style={{ color: config.tone }}>
            {config.title}
          </h1>
          <p className="mt-2 max-w-3xl text-base leading-7 text-foreground/75">{config.subtitle}</p>
          {prescriptionOnlyCount > 0 && (
            <p className="mt-2 max-w-3xl text-base leading-7 text-foreground/75">
              {prescriptionOnlyCount} additional prescription{" "}
              {prescriptionOnlyCount === 1 ? "item is" : "items are"} kept exactly as entered and
              shown separately.
            </p>
          )}
        </div>
      </div>
    </header>
  );
}

function MetricsStrip({
  status,
  p,
  month,
  medicineCount,
}: {
  status: FitStatus;
  p: PrescanResponse;
  month: MonthSolveResponse;
  medicineCount: number;
}) {
  const firstFailure = p.first_failure_day ?? month.first_failure?.day_index;
  const metrics = [
    {
      icon: CalendarDays,
      label: "Days that work",
      value: `${month.feasible_days} / ${month.days_evaluated}`,
      detail: status === "FITS" ? "Every day works" : "Days with safe times",
    },
    {
      icon: Clock3,
      label: "Shortest night",
      value: formatDuration(month.tightest_day.eating_window_min),
      detail: `Day ${month.tightest_day.day_index}`,
    },
    {
      icon: status === "FITS" ? CheckCircle2 : AlertTriangle,
      label: "First day to review",
      value: firstFailure ? `Day ${firstFailure}` : "None",
      detail: firstFailure
        ? (month.first_failure?.date ?? p.first_failure_date ?? "")
        : "No review needed",
    },
    {
      icon: Pill,
      label: "Regimen",
      value: `${medicineCount}`,
      detail: medicineCount === 1 ? "medicine" : "medicines",
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Result summary">
      {metrics.map(({ icon: Icon, label, value, detail }) => (
        <div key={label} className="glass-kpi p-4 md:px-5">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Icon className="h-3.5 w-3.5" />
            <span className="text-sm font-medium">{label}</span>
          </div>
          <div className="mono mt-2 text-lg font-semibold text-foreground">{value}</div>
          <div className="mt-1 text-sm leading-5 text-muted-foreground">{detail}</div>
        </div>
      ))}
    </section>
  );
}

function MonthForecast({
  days,
  selectedDayIndex,
  firstFailureDay,
  tightestDay,
  onSelect,
}: {
  days: MonthCalendarDay[];
  selectedDayIndex: number;
  firstFailureDay?: number;
  tightestDay: number;
  onSelect: (day: number) => void;
}) {
  return (
    <section className="glass-panel rounded-lg p-5 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-sm font-semibold text-muted-foreground">Your fasting calendar</div>
          <h2 className="mt-1 text-lg font-semibold tracking-normal text-foreground">
            Check your medicine times for each night
          </h2>
        </div>
        <div
          className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
          aria-label="Forecast legend"
        >
          <Legend tone="verified" label="Fits" />
          <Legend tone="warn" label="Needs review" />
          <Legend tone="selected" label="Selected" />
        </div>
      </div>

      <div className="mt-5 grid grid-cols-7 gap-1.5 sm:grid-cols-10 sm:gap-2">
        {days.map((day) => {
          const selected = day.day_index === selectedDayIndex;
          const firstFailure = day.day_index === firstFailureDay;
          const tightest = day.day_index === tightestDay;
          const tone = day.feasible
            ? "border-[color:color-mix(in_oklab,var(--verified)_35%,transparent)] bg-[color:color-mix(in_oklab,var(--verified)_10%,transparent)] text-[color:var(--verified)]"
            : "border-[color:color-mix(in_oklab,var(--warn)_40%,transparent)] bg-[color:color-mix(in_oklab,var(--warn)_9%,transparent)] text-[color:var(--warn)]";
          return (
            <button
              key={day.day_index}
              type="button"
              onClick={() => onSelect(day.day_index)}
              className={`relative min-h-10 sm:aspect-square rounded-md border text-center transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tone} ${selected ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`}
              title={`Day ${day.day_index}: ${day.feasible ? "times available" : "needs pharmacist review"}, ${formatDuration(day.eating_window_min)} eating window`}
              aria-label={`Inspect Day ${day.day_index}, ${day.feasible ? "times available" : "needs pharmacist review"}`}
              aria-pressed={selected}
            >
              <span className="mono text-xs font-semibold">{day.day_index}</span>
              {(firstFailure || tightest) && (
                <span
                  className={`absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${firstFailure ? "bg-[color:var(--warn)]" : "bg-foreground/50"}`}
                />
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
        {firstFailureDay && <span>Day {firstFailureDay}: first day to review</span>}
        <span>Day {tightestDay}: shortest night</span>
        <span>Select a day to see its medicine times</span>
      </div>
    </section>
  );
}

function Legend({ tone, label }: { tone: "verified" | "warn" | "selected"; label: string }) {
  const className =
    tone === "verified"
      ? "bg-[color:var(--verified)]"
      : tone === "warn"
        ? "bg-[color:var(--warn)]"
        : "border-2 border-foreground bg-background";
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 rounded-full ${className}`} />
      {label}
    </span>
  );
}

function DayInspector({
  day,
  allDays,
  schedule,
  referenceDay,
  referenceSchedule,
  loading,
  error,
  onSelect,
}: {
  day: MonthCalendarDay;
  allDays: MonthCalendarDay[];
  schedule: ScheduleDay[];
  referenceDay?: MonthCalendarDay;
  referenceSchedule: ScheduleDay[];
  loading: boolean;
  error: Error | null;
  onSelect: (day: number) => void;
}) {
  const { lang } = useI18n();
  const index = allDays.findIndex((item) => item.day_index === day.day_index);
  const previous = allDays[index - 1];
  const next = allDays[index + 1];
  const doses = schedule[0]?.doses ?? [];
  const referenceDoses = referenceSchedule[0]?.doses ?? [];

  return (
    <section className="glass-panel overflow-hidden rounded-lg">
      <div className="flex flex-col gap-4 border-b border-foreground/10 px-5 py-5 sm:flex-row sm:items-center sm:justify-between md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="mono flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-foreground text-sm font-semibold text-background">
            {day.day_index}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-normal text-foreground">
                {formatDate(day.date, lang)}
              </h2>
              <span
                className={`rounded-full px-2 py-1 text-xs font-semibold ${day.feasible ? "bg-[color:color-mix(in_oklab,var(--verified)_10%,transparent)] text-[color:var(--verified)]" : "bg-[color:color-mix(in_oklab,var(--warn)_10%,transparent)] text-[color:var(--warn)]"}`}
              >
                {day.feasible ? "Times available" : "Needs pharmacist review"}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatDuration(day.eating_window_min)} between iftar and suhoor cutoff
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1" data-print-hide>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => previous && onSelect(previous.day_index)}
            disabled={!previous}
            title="Previous day"
            aria-label="Previous day"
          >
            <ChevronLeft />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => next && onSelect(next.day_index)}
            disabled={!next}
            title="Next day"
            aria-label="Next day"
          >
            <ChevronRight />
          </Button>
        </div>
      </div>

      <NightTimeline day={day} doses={doses} feasible={day.feasible} />
      <ConstraintTimeline24h
        iftar={day.maghrib}
        suhoor={day.fajr}
        eatingWindowMin={day.eating_window_min}
        doses={doses}
        feasible={day.feasible}
      />

      <div className="border-t border-foreground/10 px-5 py-5 md:px-6">
        {loading && <p className="mono text-xs text-muted-foreground">Solving this night...</p>}
        {error && <p className="mono text-xs text-destructive">{error.message}</p>}
        {!loading && !error && day.feasible && doses.length > 0 && <DoseList doses={doses} />}
        {!loading && !error && day.feasible && doses.length === 0 && (
          <p className="mono text-xs text-muted-foreground">
            No per-dose schedule was returned for this night.
          </p>
        )}
        {!day.feasible && (
          <div className="space-y-5">
            <div className="flex items-start gap-3 rounded-lg bg-[color:color-mix(in_oklab,var(--warn)_8%,transparent)] p-4 text-base leading-7 text-foreground">
              <ShieldAlert className="mt-1 h-5 w-5 shrink-0 text-[color:var(--warn)]" />
              <div>
                <div className="font-semibold">Your prescription has not been changed.</div>
                <div className="mt-1 text-muted-foreground">
                  HILAL could not place every dose safely inside this night's eating window. A
                  pharmacist needs to decide whether an earlier or later time is suitable for you.
                </div>
              </div>
            </div>

            {referenceDay && referenceDoses.length > 0 && (
              <div>
                <div className="mb-3">
                  <h3 className="text-base font-semibold text-foreground">
                    Closest day that still fits: Day {referenceDay.day_index}
                  </h3>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    These times are shown to help the pharmacist compare the change. Do not use them
                    for Day {day.day_index} unless the pharmacist approves them.
                  </p>
                </div>
                <DoseList doses={referenceDoses} />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function NightTimeline({
  day,
  doses,
  feasible,
}: {
  day: MonthCalendarDay;
  doses: ScheduleDose[];
  feasible: boolean;
}) {
  const markers = timelineMarkers(doses, day.maghrib, day.fajr);
  const markerGroups = groupTimelineMarkers(markers);
  return (
    <div className="px-5 py-5 md:px-6">
      <div className="relative h-28" dir="ltr">
        <div className="absolute left-[4%] top-0 flex items-center gap-2 text-primary">
          <Moon className="h-4 w-4" />
          <div>
            <div className="mono text-[9px] uppercase tracking-widest text-muted-foreground">
              Iftar
            </div>
            <div className="mono text-sm font-semibold">{day.maghrib}</div>
          </div>
        </div>
        <div className="absolute right-[4%] top-0 flex items-center gap-2 text-primary">
          <div className="text-right">
            <div className="mono text-[9px] uppercase tracking-widest text-muted-foreground">
              Suhoor cutoff
            </div>
            <div className="mono text-sm font-semibold">{day.fajr}</div>
          </div>
          <Sunrise className="h-4 w-4" />
        </div>
        <div className="absolute left-1/2 top-1 hidden -translate-x-1/2 text-center sm:block">
          <div className="mono text-[9px] uppercase tracking-widest text-muted-foreground">
            Eating window
          </div>
          <div className="mono mt-1 text-xs font-medium text-foreground">
            {formatDuration(day.eating_window_min)}
          </div>
        </div>

        <div className="absolute left-[4%] right-[4%] top-[76px] h-2 rounded-full bg-[color:color-mix(in_oklab,var(--primary)_15%,var(--sand))]">
          <div
            className="absolute inset-y-0 left-0 w-8 rounded-full bg-[color:var(--sand-deep)]"
            title="Iftar meal zone"
          />
          <div
            className="absolute inset-y-0 right-0 w-8 rounded-full bg-[color:var(--sand-deep)]"
            title="Suhoor meal zone"
          />
        </div>

        {markerGroups.map((group) => (
          <div
            key={group.markers.map((marker) => `${marker.index}-${marker.time}`).join("-")}
            className={`absolute top-[58px] flex items-center gap-1 rounded-full bg-card/95 p-1 shadow-sm ring-1 ring-primary/20 ${group.anchor}`}
            style={{ left: `${4 + group.position * 0.92}%` }}
          >
            {group.markers.map((marker) => (
              <div
                key={`${marker.index}-${marker.time}`}
                className="mono flex h-7 w-7 items-center justify-center rounded-full border border-primary bg-card text-[10px] font-semibold text-primary"
                title={`${doseName(marker.dose)} at ${marker.time}`}
              >
                {marker.index + 1}
              </div>
            ))}
          </div>
        ))}

        {markers.length === 0 && (
          <div
            className={`absolute inset-x-[8%] top-[100px] text-center text-sm ${feasible ? "text-muted-foreground" : "font-medium text-[color:var(--warn)]"}`}
          >
            {feasible
              ? "Preparing your medicine times"
              : "A pharmacist needs to choose the dose times"}
          </div>
        )}
      </div>
    </div>
  );
}

function timelineMarkers(doses: ScheduleDose[], iftar: string, suhoor: string) {
  const start = clockMinutes(iftar);
  let end = clockMinutes(suhoor);
  if (end <= start) end += 24 * 60;
  const span = Math.max(1, end - start);

  return doses
    .map((dose, index) => {
      const time = doseTime(dose);
      let value = clockMinutes(time);
      if (value < start) value += 24 * 60;
      const position = Math.max(0, Math.min(100, ((value - start) / span) * 100));
      return { dose, index, time, position };
    })
    .sort((a, b) => a.position - b.position);
}

function groupTimelineMarkers(markers: ReturnType<typeof timelineMarkers>) {
  const groups: Array<typeof markers> = [];

  markers.forEach((marker) => {
    const current = groups[groups.length - 1];
    const previous = current?.[current.length - 1];
    if (current && previous && marker.position - previous.position < 7) {
      current.push(marker);
    } else {
      groups.push([marker]);
    }
  });

  return groups.map((group) => {
    const position = group.reduce((total, marker) => total + marker.position, 0) / group.length;
    const renderedPosition = 4 + position * 0.92;
    const anchor =
      renderedPosition < 12
        ? "translate-x-0"
        : renderedPosition > 88
          ? "-translate-x-full"
          : "-translate-x-1/2";

    return { markers: group, position, anchor };
  });
}

function DoseList({ doses }: { doses: ScheduleDose[] }) {
  return (
    <ol className="space-y-2">
      {doses.map((dose, index) => (
        <li
          key={`${doseName(dose)}-${doseTime(dose)}-${index}`}
          className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-glass-top p-3"
        >
          <span className="mono flex size-8 items-center justify-center rounded-lg bg-wash text-sm font-bold text-primary">
            {index + 1}
          </span>
          <div className="min-w-0">
            <div className="text-base font-semibold leading-6 text-foreground">
              {patientMedicineName(doseName(dose))}
            </div>
            {(dose.note || dose.instructions) && (
              <div className="mt-1 text-sm leading-6 text-muted-foreground">
                {plainDoseInstruction(dose.note || dose.instructions)}
              </div>
            )}
          </div>
          <time className="mono text-xl font-bold text-primary" dir="ltr">
            {doseTime(dose)}
          </time>
        </li>
      ))}
    </ol>
  );
}

type ReminderDose = { medicine: string; time: string; note?: string; date?: string };

function ReminderPanel({
  date,
  doses,
  reviewedCaseId,
}: {
  date: string;
  doses: ReminderDose[];
  reviewedCaseId?: string;
}) {
  const storageKey = reviewedCaseId
    ? `hilal.reminders.${reviewedCaseId}.${date}`
    : `hilal.reminders.${date}`;
  const [browserEnabled, setBrowserEnabled] = useState(false);
  const [message, setMessage] = useState("");
  const notificationSupported = typeof window !== "undefined" && "Notification" in window;

  useEffect(() => {
    if (typeof window === "undefined") return;
    setBrowserEnabled(window.localStorage.getItem(storageKey) === "enabled");
  }, [storageKey]);

  useEffect(() => {
    if (!browserEnabled || !notificationSupported || Notification.permission !== "granted") {
      return;
    }
    const timers = scheduleBrowserNotifications(date, doses);
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [browserEnabled, date, doses, notificationSupported]);

  const enableBrowserNotifications = async () => {
    if (!notificationSupported) {
      setMessage(
        "This browser does not support medicine notifications. Use the calendar button instead.",
      );
      return;
    }
    if (!hasSchedulableBrowserNotification(date, doses)) {
      setMessage(
        "Browser reminders cannot be scheduled this far ahead, or today's times have passed. Add them to your phone calendar instead.",
      );
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setMessage(
        "Notifications were not allowed. You can still add reminders to your phone calendar.",
      );
      return;
    }
    window.localStorage.setItem(storageKey, "enabled");
    setBrowserEnabled(true);
    setMessage("Browser reminders are on for this day.");
    new Notification("HILAL Rx reminders are on", {
      body: `${doses.length} medicine ${doses.length === 1 ? "time" : "times"} saved for ${formatDate(date, "en")}.`,
      tag: `hilal-confirmation-${date}`,
    });
  };

  const turnOffBrowserNotifications = () => {
    window.localStorage.removeItem(storageKey);
    setBrowserEnabled(false);
    setMessage("Browser reminders are off for this day.");
  };

  return (
    <section className="glass-panel overflow-hidden rounded-lg" data-print-hide>
      <div className="border-b border-border bg-[color:color-mix(in_oklab,var(--brass)_10%,transparent)] px-5 py-5 md:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <BellRing className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-xl font-semibold text-foreground">
              {reviewedCaseId ? "Reviewed medicine reminders" : "Reminders for times you entered"}
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {reviewedCaseId ? "Reviewed night starting" : "Prescription times only for"}{" "}
              {formatDate(date, "en")}.
            </p>
          </div>
        </div>
      </div>

      <ul className="divide-y divide-border px-5 md:px-6">
        {doses.map((dose, index) => (
          <li
            key={`${dose.medicine}-${dose.time}-${index}`}
            className="flex items-center gap-3 py-3"
          >
            <Bell className="h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0 flex-1 text-sm font-medium text-foreground">
              {patientMedicineName(dose.medicine)}
            </div>
            <time className="text-lg font-bold text-primary" dir="ltr">
              {dose.time}
              {dose.date && dose.date !== date && <span className="text-xs"> next day</span>}
            </time>
          </li>
        ))}
      </ul>

      <div className="grid gap-3 border-t border-border bg-muted/20 p-5 sm:grid-cols-2 md:px-6">
        <Button
          type="button"
          size="lg"
          onClick={browserEnabled ? turnOffBrowserNotifications : enableBrowserNotifications}
          variant={browserEnabled ? "outline" : "default"}
          className="min-h-12 whitespace-normal"
        >
          {browserEnabled ? <Check /> : <BellRing />}
          {browserEnabled ? "Browser reminders are on" : "Turn on browser reminders"}
        </Button>
        <Button
          type="button"
          size="lg"
          variant="outline"
          className="min-h-12 whitespace-normal"
          onClick={() => downloadReminderCalendar(date, doses)}
        >
          <CalendarPlus /> {reviewedCaseId ? "Add all to calendar" : "Add to phone calendar"}
        </Button>
        <p className="text-xs leading-5 text-muted-foreground sm:col-span-2">
          Phone-calendar reminders continue after HILAL is closed. Browser reminders work while
          HILAL remains open on this device.
        </p>
        {message && (
          <p className="text-sm font-medium text-primary sm:col-span-2" role="status">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}

function TimingReviewCallout({ blocked, children }: { blocked: boolean; children: ReactNode }) {
  return (
    <section className="rounded-lg border-2 border-[color:color-mix(in_oklab,var(--warn)_35%,transparent)] bg-[color:color-mix(in_oklab,var(--warn)_6%,transparent)] p-5 md:p-6">
      <div className="grid gap-5 md:grid-cols-[1fr_auto] md:items-center">
        <div>
          <h2 className="text-xl font-semibold text-foreground">
            {blocked ? "Check the fasting window" : "Request a pharmacist review"}
          </h2>
          <p className="mt-2 max-w-2xl text-base leading-7 text-muted-foreground">
            {blocked
              ? "Some fasting windows are uncertain or missing. Reminders and calendar export are unavailable. Check your dates and location with a pharmacist."
              : "This calculation is a preview. A pharmacist must approve the calculated times before you can set reminders or add them to your calendar."}
          </p>
        </div>
        <div>{children}</div>
      </div>
    </section>
  );
}

function RequirementsPanel({ p }: { p: PrescanResponse }) {
  if (!p.requirements?.length) return null;
  return (
    <section className="glass-panel overflow-hidden border-warn/35">
      <div className="border-b border-foreground/10 px-5 py-5 md:px-6">
        <div className="text-sm font-semibold text-[color:var(--warn)]">Pharmacist check</div>
        <h2 className="mt-1 text-xl font-semibold tracking-normal text-foreground">
          One timing rule needs to be reviewed
        </h2>
      </div>
      <div className="divide-y divide-foreground/10">
        {p.requirements.map((requirement) => (
          <div
            key={`${requirement.profile_id}-${requirement.field_name}`}
            className="grid gap-3 px-5 py-5 md:grid-cols-[1fr_auto] md:px-6"
          >
            <div className="text-base leading-7 text-foreground">
              {plainRequirement(requirement)}
              <div className="mt-2 text-sm text-muted-foreground">
                This first matters on Day {requirement.binding_day} (
                {formatDate(requirement.binding_date, "en")}).
              </div>
            </div>
            <div className="md:text-right">
              <div className="text-2xl font-bold text-[color:var(--warn)]">
                {requirement.delta_min} minutes
              </div>
              <div className="mt-1 text-sm text-muted-foreground">smallest timing difference</div>
            </div>
            <details className="md:col-span-2">
              <summary className="cursor-pointer text-sm font-semibold text-primary">
                See the calculation
              </summary>
              <p className="mt-2 rounded-md bg-muted/45 p-3 text-sm leading-6 text-muted-foreground">
                {requirement.describe}
              </p>
            </details>
          </div>
        ))}
      </div>
      <div className="border-t border-foreground/10 bg-[color:color-mix(in_oklab,var(--warn)_7%,transparent)] px-5 py-4 text-base leading-7 text-foreground/80 md:px-6">
        HILAL has measured the problem. It has not changed your prescription. A pharmacist decides
        whether a different time is suitable for you.
      </div>
    </section>
  );
}

function ImpossibleProof({ p, month }: { p: PrescanResponse; month: MonthSolveResponse }) {
  const proof = month.first_failure?.proof || p.summary;
  return (
    <section className="glass-panel overflow-hidden border-warn/35">
      <div className="px-5 py-6 md:px-6">
        <div className="text-sm font-semibold text-[color:var(--warn)]">Timing review needed</div>
        <h2 className="mt-2 text-xl font-semibold tracking-normal text-foreground">
          A pharmacist needs to choose the next step
        </h2>
        <p className="mt-3 max-w-3xl text-base leading-7 text-muted-foreground">
          The current prescription cannot be placed fully between iftar and suhoor on every day.
          Your medicines and prescribed frequency are still saved. HILAL will not guess a new dose
          or tell you to double up.
        </p>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-primary">
            Show why the times collide
          </summary>
          <pre
            className="mt-3 whitespace-pre-wrap rounded-md bg-muted/45 p-4 text-sm leading-6 text-foreground"
            dir="ltr"
          >
            {proof}
          </pre>
        </details>
      </div>
      <div className="border-t border-foreground/10 bg-[color:color-mix(in_oklab,var(--warn)_7%,transparent)] px-5 py-4 text-base font-medium leading-7 text-foreground md:px-6">
        Send the result to a pharmacist before changing when you take anything.
      </div>
    </section>
  );
}

function DecisionLedger({
  status,
  month,
  prescriptionOnlyCount,
}: {
  status: FitStatus;
  month: MonthSolveResponse;
  prescriptionOnlyCount: number;
}) {
  const arithmetic =
    status === "FITS"
      ? "All original constraints were satisfied."
      : status === "TIGHT"
        ? month.first_failure
          ? `The first collision occurs on Day ${month.first_failure.day_index}.`
          : "The timing fits, but a mandatory clinical escalation remains."
        : "No timing-only solution was presented.";
  const items = [
    {
      icon: ClipboardCheck,
      title: "Prescription preserved",
      body: "The medicine, frequency and exact times you entered remain unchanged.",
    },
    {
      icon: BookOpenCheck,
      title: "What HILAL checked",
      body:
        prescriptionOnlyCount > 0
          ? `${prescriptionOnlyCount} prescription ${prescriptionOnlyCount === 1 ? "item was" : "items were"} saved without adding any timing rule that was not present.`
          : "The fasting check used the timing rules linked to these medicines.",
    },
    {
      icon: Calculator,
      title: "Why this result appeared",
      body: arithmetic,
    },
  ];
  return (
    <section className="glass-panel overflow-hidden py-1" aria-label="Decision provenance">
      <div className="grid md:grid-cols-3">
        {items.map(({ icon: Icon, title, body }, index) => (
          <div
            key={title}
            className={`px-4 py-5 md:px-5 ${index < 2 ? "md:border-e md:border-foreground/10" : ""}`}
          >
            <div className="flex items-center gap-2 text-primary">
              <Icon className="h-4 w-4" />
              <h2 className="text-sm font-semibold tracking-normal">{title}</h2>
            </div>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Advisory({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className="hairline flex items-start gap-3 rounded-md bg-card px-5 py-4 text-base leading-7 text-foreground/85">
      <ShieldAlert className="mt-1 h-5 w-5 shrink-0 text-primary" />
      <span>{text}</span>
    </p>
  );
}

function Escalations({ items, prominent }: { items?: string[]; prominent?: boolean }) {
  if (!items || items.length === 0) return null;
  return (
    <section
      className={
        prominent
          ? "rounded-md border-2 border-destructive bg-[color:color-mix(in_oklab,var(--destructive)_8%,transparent)] p-5"
          : "hairline rounded-md bg-card p-5"
      }
    >
      <div className="text-base font-semibold text-destructive">Important medicine note</div>
      <ul className="mt-3 space-y-3 text-base leading-7 text-foreground">
        {items.map((item, index) => (
          <li key={index} className="border-s-2 border-destructive ps-3">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

function HandoffActions({
  status,
  p,
  month,
  day,
  schedule,
}: {
  status: FitStatus;
  p: PrescanResponse;
  month: MonthSolveResponse;
  day?: MonthCalendarDay;
  schedule: ScheduleDay[];
}) {
  const [copied, setCopied] = useState(false);
  const text = handoffText(status, p, month, day, schedule);

  const copy = async () => {
    await copyToClipboard(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={copy} title="Copy result summary">
        {copied ? <Check /> : <Copy />}
        {copied ? "Copied" : "Copy summary"}
      </Button>
      <Button type="button" variant="outline" onClick={() => window.print()} title="Print result">
        <Printer />
        Print
      </Button>
      <Button asChild variant="ghost">
        <Link to="/medicines">
          <ArrowLeft />
          Change medicines
        </Link>
      </Button>
    </div>
  );
}

function DemoWarning({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <div className="mono mt-8 rounded-sm bg-muted/60 px-4 py-2 text-[11px] uppercase tracking-widest text-muted-foreground">
      {text}
    </div>
  );
}

function SendToPharmacist({ body, date }: { body: CaseRequest; date: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const user = useAuth((state) => state.user);
  const setActiveReferral = useApp((state) => state.setActiveReferral);

  const mutation = useMutation({
    mutationFn: async () => {
      const created = await api.createCase(body);
      return await api.refer(created.case_id);
    },
  });

  if (!user) {
    return (
      <div className="max-w-xs space-y-2">
        <Button
          size="lg"
          className="h-11 w-full px-6 sm:w-auto"
          onClick={() =>
            void navigate({ to: "/login", search: { next: "/result", intent: "refer" } })
          }
        >
          <LogIn /> Ask a pharmacist
        </Button>
        <p className="text-xs leading-5 text-muted-foreground">
          Sign in securely to send this result. No account is needed to calculate or view it.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Button
        size="lg"
        className="h-11 px-6"
        onClick={() =>
          mutation.mutate(undefined, {
            onSuccess: (response) => setActiveReferral({ ...response, reminderDate: date }),
          })
        }
        disabled={mutation.isPending}
      >
        <Send />
        {mutation.isPending ? t("sending") : t("send_to_pharmacist")}
      </Button>
      {mutation.error && (
        <p className="mono text-xs text-destructive">{(mutation.error as Error).message}</p>
      )}
    </div>
  );
}

function PatientReviewTracker({
  caseId,
  userId,
  reminderDate,
  approvalBlocked,
  onStartAgain,
}: {
  caseId: string;
  userId?: string;
  reminderDate: string;
  approvalBlocked: boolean;
  onStartAgain: () => void;
}) {
  const client = useQueryClient();
  const [message, setMessage] = useState("");
  const review = useQuery({
    queryKey: ["patient-review-status", caseId],
    queryFn: () => api.caseReviewStatus(caseId),
    refetchInterval: 8_000,
    retry: 1,
  });
  const conversation = useQuery({
    queryKey: ["patient-case-conversation", caseId, userId],
    queryFn: () => api.caseConversation(caseId),
    refetchInterval: 8_000,
    retry: 1,
  });
  const sendMessage = useMutation({
    mutationFn: () => api.sendPatientMessage(caseId, message.trim()),
    onSuccess: (response) => {
      setMessage("");
      client.setQueryData(["patient-case-conversation", caseId, userId], response);
      client.setQueryData(["patient-review-status", caseId], response.status);
    },
  });
  const state = review.data?.state ?? "WAITING";
  const opened = ["OPENED", "APPROVED", "CHANGES_REQUESTED", "NOT_AGREED"].includes(state);
  const completed = ["APPROVED", "CHANGES_REQUESTED", "NOT_AGREED"].includes(state);
  const messagePermissions = conversation.data?.permissions;
  const reviewedResult = useQuery({
    queryKey: ["patient-reviewed-result", caseId, userId],
    queryFn: () => api.caseReviewResult(caseId),
    enabled: state === "APPROVED",
    retry: 1,
  });
  const releaseReminders = useMutation({
    mutationFn: () => api.createCaseReminders(caseId),
    onSuccess: () => {
      void review.refetch();
      void reviewedResult.refetch();
    },
  });
  const reviewedWindow =
    !approvalBlocked &&
    state === "APPROVED" &&
    review.isSuccess &&
    review.data.case_id === caseId &&
    review.data.can_create_reminders &&
    reviewedResult.isSuccess &&
    reviewedResult.data.case_id === caseId &&
    reviewedResult.data.review_status.state === "APPROVED" &&
    reviewedResult.data.review_status.can_create_reminders
      ? reviewedResult.data.window
      : undefined;

  const missingReview = [review.error, conversation.error].some(
    (error) => error instanceof ApiError && error.status === 404,
  );
  if (missingReview) {
    return (
      <section className="glass-panel max-w-2xl overflow-hidden rounded-lg bg-card">
        <div className="px-5 py-5 md:px-6">
          <div className="flex items-start gap-3">
            <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--warn)]" />
            <div>
              <h3 className="text-lg font-semibold">This saved handoff has ended</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                The pharmacy case is no longer available on this server. Your current medicines and
                fasting result have not been changed.
              </p>
            </div>
          </div>
          <Button type="button" className="mt-4" onClick={onStartAgain}>
            Start a new pharmacy review
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="glass-panel max-w-2xl overflow-hidden rounded-lg bg-card">
      <div className="border-b border-border bg-secondary/40 px-5 py-4">
        <div className="mono text-[9px] uppercase text-primary">Pharmacy handoff</div>
        <h3 className="mt-1 text-lg font-semibold">{review.data?.label ?? "Sent to pharmacy"}</h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          {review.data?.message ?? "Your timing plan is waiting in the pharmacy review queue."}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-px bg-border">
        <ReviewStep done icon={Send} label="Sent" />
        <ReviewStep done={opened} active={!opened} icon={ShieldCheck} label="Reviewed" />
        <ReviewStep done={completed} active={opened && !completed} icon={Check} label="Decision" />
      </div>
      {review.data?.decision_note && (
        <div className="border-t border-border px-5 py-4">
          <div className="mono text-[9px] uppercase text-muted-foreground">
            Message from pharmacy
          </div>
          <p className="mt-2 text-sm leading-6">{review.data.decision_note}</p>
          {review.data.reviewer && (
            <p className="mt-2 text-xs text-muted-foreground">Reviewed by {review.data.reviewer}</p>
          )}
        </div>
      )}
      {!approvalBlocked && !reviewedWindow && (
        <p role="status" className="border-t border-border bg-secondary/40 px-5 py-3 text-sm">
          {review.isError || reviewedResult.isError
            ? "We could not confirm the reviewed schedule. Sign in as the patient and refresh before setting reminders or exporting times."
            : "Reminders and calendar export require a pharmacist-approved schedule."}
        </p>
      )}
      {state === "APPROVED" && reviewedResult.data?.schedule?.length ? (
        <div className="border-t border-border px-5 py-5">
          <div className="flex items-center gap-2 text-[color:var(--verified)]">
            <CheckCircle2 className="h-4 w-4" />
            <h4 className="text-sm font-semibold">Pharmacist-reviewed times</h4>
          </div>
          <ol className="mt-3 divide-y divide-border rounded-md border border-border bg-background px-3">
            {reviewedResult.data.schedule.map((dose, index) => (
              <li
                key={`${dose.profile_id}-${dose.index}-${index}`}
                className="grid grid-cols-[2rem_1fr_auto] items-center gap-3 py-3"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
                  {index + 1}
                </span>
                <span className="text-sm font-semibold">{patientMedicineName(dose.name_en)}</span>
                <time className="text-base font-bold text-primary" dir="ltr">
                  {dose.wall}
                </time>
              </li>
            ))}
          </ol>
          {reviewedResult.data.provenance && !reviewedResult.data.provenance.clean && (
            <p className="mt-3 rounded-md bg-[color:var(--warn)]/8 px-3 py-3 text-xs leading-5 text-foreground/80">
              {reviewedResult.data.provenance.banner}
            </p>
          )}
          {reviewedWindow && (
            <ReviewedReminderRelease
              caseId={caseId}
              date={reminderDate}
              iftar={reviewedWindow.iftar}
              events={
                releaseReminders.data?.status === "CALENDAR_REMINDERS_CREATED"
                  ? releaseReminders.data.events
                  : []
              }
              pending={releaseReminders.isPending}
              onRelease={() => releaseReminders.mutate()}
            />
          )}
          {releaseReminders.error && (
            <p className="mt-3 text-xs text-destructive">
              Reviewed reminders could not be released. Refresh the case and try again.
            </p>
          )}
        </div>
      ) : null}
      <div className="border-t border-border px-5 py-5">
        <div className="flex items-center gap-2">
          <MessageSquareText className="h-4 w-4 text-primary" />
          <h4 className="text-sm font-semibold">Private case messages</h4>
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Ask a question or add practical context. Only you and the assigned pharmacist can read
          this thread.
        </p>

        {conversation.data?.messages.length ? (
          <div className="mt-4 max-h-64 space-y-3 overflow-y-auto pe-1" aria-live="polite">
            {conversation.data.messages.map((item) => {
              const mine = item.sender_role === "PATIENT";
              return (
                <div key={item.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[88%] rounded-md px-3 py-2.5 text-sm leading-6 ${
                      mine ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground"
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
            No messages yet. Your timing plan and prescription facts have already been shared.
          </p>
        )}

        {!completed && state !== "EXPIRED" && messagePermissions?.can_send && (
          <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label htmlFor={`patient-case-message-${caseId}`} className="sr-only">
                Message your pharmacist
              </label>
              <Textarea
                id={`patient-case-message-${caseId}`}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                rows={2}
                maxLength={1000}
                placeholder="For example: I work nights and usually finish at 3:30 am."
                className="resize-none bg-background"
              />
            </div>
            <Button
              type="button"
              onClick={() => sendMessage.mutate()}
              disabled={message.trim().length === 0 || sendMessage.isPending}
              className="h-11"
            >
              {sendMessage.isPending ? <Clock3 className="animate-spin" /> : <Send />}
              Send
            </Button>
          </div>
        )}
        {!completed && messagePermissions?.waiting_for_pharmacist && (
          <div className="mt-4 flex flex-col gap-3 rounded-md bg-secondary/55 px-3 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="leading-6 text-muted-foreground">
              Your message is waiting. You can edit or delete it until the pharmacist replies.
            </p>
            <Button asChild variant="outline" size="sm">
              <Link to="/intelligence">Manage case</Link>
            </Button>
          </div>
        )}
        {sendMessage.error && (
          <p className="mt-2 text-xs text-destructive">
            Your message was not sent. Check the connection and try again.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
        <span className="mono text-[9px] text-muted-foreground">Case {caseId}</span>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => void review.refetch()}>
            <Clock3 className="h-4 w-4" /> Refresh
          </Button>
          {(state === "EXPIRED" || completed) && (
            <Button type="button" variant="outline" size="sm" onClick={onStartAgain}>
              Start a new review
            </Button>
          )}
        </div>
      </div>
      {review.error && (
        <p className="border-t border-border px-5 py-3 text-xs text-destructive">
          The review status could not be refreshed. Your submitted case is still saved.
        </p>
      )}
    </section>
  );
}

function ReviewedReminderRelease({
  caseId,
  date,
  iftar,
  events,
  pending,
  onRelease,
}: {
  caseId: string;
  date: string;
  iftar: string;
  events: Array<{ time: string; title: string }>;
  pending: boolean;
  onRelease: () => void;
}) {
  const [alertMessage, setAlertMessage] = useState("");
  const released = events.length > 0;
  // A reviewed night starts at iftar and ends on the following calendar date.
  const tomorrow = new Date(`${date}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const doses = events.map((event) => ({
    medicine: event.title,
    time: event.time,
    date:
      clockMinutes(event.time) < clockMinutes(iftar) ? tomorrow.toISOString().slice(0, 10) : date,
  }));

  const sendTestAlert = async () => {
    if (!("Notification" in window)) {
      setAlertMessage(
        "This browser does not support notifications. The calendar file still works.",
      );
      return;
    }
    const permission =
      Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") {
      setAlertMessage("Notification permission was not granted. The calendar file still works.");
      return;
    }
    const first = events[0];
    new Notification("HILAL Rx reminder preview", {
      body: first
        ? `${patientMedicineName(first.title)} at ${first.time}`
        : "Your pharmacist-reviewed medicine plan is ready.",
      tag: `hilal-reviewed-${date}`,
    });
    setAlertMessage("Test reminder sent to this device.");
  };

  return (
    <div className="mt-4 border-t border-border pt-4" data-print-hide>
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <BellRing className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h5 className="text-sm font-semibold">
            {released ? "Reviewed reminders released" : "Release only the reviewed times"}
          </h5>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {released
              ? "The calendar and notification preview now use the pharmacist-reviewed schedule."
              : "Release the times approved by your pharmacist to set reminders or add them to your calendar."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!released ? (
              <Button type="button" size="sm" onClick={onRelease} disabled={pending}>
                {pending ? <Clock3 className="animate-spin" /> : <BellRing />}
                Release reviewed reminders
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void sendTestAlert()}
              >
                <Bell /> Send a test alert
              </Button>
            )}
          </div>
          {alertMessage && (
            <p className="mt-2 text-xs font-medium text-primary" role="status">
              {alertMessage}
            </p>
          )}
        </div>
      </div>
      {released && <ReminderPanel date={date} doses={doses} reviewedCaseId={caseId} />}
    </div>
  );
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

function ReviewStep({
  done,
  active = false,
  icon: Icon,
  label,
}: {
  done: boolean;
  active?: boolean;
  icon: typeof Send;
  label: string;
}) {
  return (
    <div className="flex min-h-20 flex-col items-center justify-center bg-card px-2 text-center">
      <Icon
        className={`h-4 w-4 ${done ? "text-[color:var(--verified)]" : active ? "text-[color:var(--warn)]" : "text-muted-foreground/40"}`}
      />
      <span className="mt-2 text-xs font-semibold">{label}</span>
    </div>
  );
}

function extractSchedule(p: PrescanResponse): ScheduleDay[] {
  if (Array.isArray(p.proposed_schedule)) return p.proposed_schedule;
  const schedule = p.schedule;
  if (!schedule) return [];
  if (Array.isArray(schedule)) return schedule as ScheduleDay[];
  if (typeof schedule === "object" && Array.isArray((schedule as { days?: ScheduleDay[] }).days)) {
    return (schedule as { days: ScheduleDay[] }).days;
  }
  return [];
}

function caseRequest(
  city: string,
  day: MonthCalendarDay,
  medicationIds: string[],
  prescriptionRules: ScanBody["prescription_rules"],
  demoMode: boolean,
): CaseRequest {
  return {
    city,
    iftar: day.maghrib,
    suhoor_end: day.fajr,
    medication_ids: medicationIds,
    prescription_rules: prescriptionRules,
    demo_mode: demoMode,
  };
}

function caseSchedule(response?: CaseResponse, day?: MonthCalendarDay): ScheduleDay[] {
  if (!response?.schedule || !day) return [];
  return [
    {
      day: day.day_index,
      date: day.date,
      eating_window_min: day.eating_window_min,
      iftar: day.maghrib,
      suhoor_end: day.fajr,
      doses: response.schedule.map((dose) => ({
        medicine_name: dose.name_en,
        time: dose.wall,
        note: dose.rationale,
      })),
    },
  ];
}

function nearestFeasibleDay(days: MonthCalendarDay[], targetDay: number) {
  return days
    .filter((day) => day.feasible)
    .sort((a, b) => Math.abs(a.day_index - targetDay) - Math.abs(b.day_index - targetDay))[0];
}

function prescriptionReminderDoses(medicines: MyMedicine[]): ReminderDose[] {
  return medicines.flatMap((medicine) =>
    (medicine.prescribed_times ?? []).filter(Boolean).map((time) => ({
      medicine: medicine.display_name,
      time,
      note: medicine.instructions,
    })),
  );
}

function patientMedicineName(value: string) {
  const lower = value.toLowerCase();
  if (lower.includes("three-times-daily oral medicine") && lower.includes("illustrative")) {
    return "Example medicine, three times a day";
  }
  return value.replace(/\s*\(illustrative(?: profile)?\)/gi, "");
}

function plainDoseInstruction(value?: string) {
  if (!value) return "";
  const lower = value.toLowerCase();
  if (lower.includes("with food") && lower.includes("iftar")) return "Take with your iftar meal.";
  if (lower.includes("with food") && lower.includes("suhoor")) return "Take with your suhoor meal.";
  if (lower.includes("no timing constraint")) return "No special meal time is needed.";
  if (lower.includes("min interval") || lower.includes("max interval")) {
    return "Keep the planned gap between this medicine's doses.";
  }
  return value.replace(/\s*->\s*/g, ". ");
}

function plainRequirement(requirement: PrescanResponse["requirements"][number]) {
  const medicine = patientMedicineName(requirement.medicine);
  if (requirement.field_name === "max_interval_min") {
    return `On the tightest fasting night, the gap between doses of ${medicine} would be ${requirement.delta_min} minutes longer than the current timing rule allows.`;
  }
  if (requirement.field_name === "min_interval_min") {
    return `On the tightest fasting night, doses of ${medicine} would need to be ${requirement.delta_min} minutes closer together than the current timing rule allows.`;
  }
  return `${medicine} needs a ${requirement.delta_min}-minute timing adjustment to cover every fasting day.`;
}

function scheduleBrowserNotifications(date: string, doses: ReminderDose[]) {
  const maximumDelay = 2_147_000_000;
  return doses.flatMap((dose) => {
    const when = new Date(`${dose.date ?? date}T${dose.time}:00`).getTime();
    const delay = when - Date.now();
    if (!Number.isFinite(delay) || delay <= 0 || delay > maximumDelay) return [];
    const timer = window.setTimeout(() => {
      new Notification("Time to take your medicine", {
        body: `${patientMedicineName(dose.medicine)} at ${dose.time}${dose.note ? `. ${dose.note}` : ""}`,
        tag: `hilal-${date}-${dose.time}-${dose.medicine}`,
      });
    }, delay);
    return [timer];
  });
}

function hasSchedulableBrowserNotification(date: string, doses: ReminderDose[]) {
  const maximumDelay = 2_147_000_000;
  return doses.some((dose) => {
    const delay = new Date(`${dose.date ?? date}T${dose.time}:00`).getTime() - Date.now();
    return Number.isFinite(delay) && delay > 0 && delay <= maximumDelay;
  });
}

function downloadReminderCalendar(date: string, doses: ReminderDose[]) {
  const events = doses
    .map((dose, index) => {
      const time = dose.time.replace(":", "");
      const start = calendarDateTime(dose.date ?? date, dose.time);
      const end = calendarDateTime(dose.date ?? date, dose.time, 10);
      return [
        "BEGIN:VEVENT",
        `UID:hilal-${date.replaceAll("-", "")}-${time}-${index}@hilal-rx`,
        `DTSTART:${start}`,
        `DTEND:${end}`,
        `SUMMARY:${escapeCalendarText(`Take ${patientMedicineName(dose.medicine)}`)}`,
        `DESCRIPTION:${escapeCalendarText(dose.note || "Follow the prescription exactly.")}`,
        "BEGIN:VALARM",
        "TRIGGER:-PT5M",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeCalendarText(`Time to take ${patientMedicineName(dose.medicine)}`)}`,
        "END:VALARM",
        "END:VEVENT",
      ].join("\r\n");
    })
    .join("\r\n");
  const calendar = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HILAL Rx//Medicine reminders//EN",
    "CALSCALE:GREGORIAN",
    events,
    "END:VCALENDAR",
  ].join("\r\n");
  const blob = new Blob([calendar], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `hilal-medicine-reminders-${date}.ics`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function calendarDateTime(date: string, time: string, offsetMinutes = 0) {
  const value = new Date(`${date}T${time}:00`);
  value.setMinutes(value.getMinutes() + offsetMinutes);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  const hours = String(value.getHours()).padStart(2, "0");
  const minutes = String(value.getMinutes()).padStart(2, "0");
  return `${year}${month}${day}T${hours}${minutes}00`;
}

function escapeCalendarText(value: string) {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replaceAll("\n", "\\n");
}

function doseTime(dose: ScheduleDose) {
  return dose.time || dose.at || "";
}

function doseName(dose: ScheduleDose) {
  return dose.medicine_name || dose.medicine || dose.name || "Medicine";
}

function clockMinutes(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 60 + minute : 0;
}

function formatDuration(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return "-";
  const hours = Math.floor(value / 60);
  const minutes = Math.round(value % 60);
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

function formatDate(value: string, lang: "en" | "ar") {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-SA" : "en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function handoffText(
  status: FitStatus,
  p: PrescanResponse,
  month: MonthSolveResponse,
  day?: MonthCalendarDay,
  schedule: ScheduleDay[] = [],
) {
  const lines = [
    "HILAL Rx fasting feasibility summary",
    `Outcome: ${status}`,
    `Coverage: ${month.feasible_days} of ${month.days_evaluated} days`,
    `Tightest window: Day ${month.tightest_day.day_index}, ${formatDuration(month.tightest_day.eating_window_min)}`,
  ];
  if (p.first_failure_day)
    lines.push(`First failure: Day ${p.first_failure_day} (${p.first_failure_date ?? ""})`);
  if (day)
    lines.push(
      `Selected day: Day ${day.day_index}, ${day.date}, iftar ${day.maghrib}, suhoor ${day.fajr}`,
    );
  const doses = schedule[0]?.doses ?? [];
  if (doses.length) {
    lines.push("Selected-day schedule:");
    doses.forEach((dose) =>
      lines.push(`- ${doseTime(dose)} ${doseName(dose)}${dose.note ? `: ${dose.note}` : ""}`),
    );
  }
  if (p.requirements?.length) {
    lines.push("Arithmetic requirements:");
    p.requirements.forEach((requirement) => lines.push(`- ${requirement.describe}`));
  }
  lines.push(month.advisory || p.advisory);
  lines.push("HILAL has not generated or changed a dose.");
  return lines.filter(Boolean).join("\n");
}

async function copyToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const input = document.createElement("textarea");
  input.value = text;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();
  document.execCommand("copy");
  input.remove();
}
