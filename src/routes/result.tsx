import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  api,
  type CaseRequest,
  type CaseResponse,
  type MonthCalendarDay,
  type MonthSolveResponse,
  type PrescanResponse,
  type ReferResponse,
  type ScanBody,
  type ScheduleDay,
  type ScheduleDose,
} from "@/lib/api";
import { useApp } from "@/store";
import { useAuth } from "@/auth-store";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Calculator,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Copy,
  ExternalLink,
  LogIn,
  Moon,
  Pill,
  Printer,
  Send,
  ShieldAlert,
  Sunrise,
  XCircle,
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
  const { calibration, start_date, days, medicines, demoIds } = useApp();
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);

  const medicationIds = useMemo(
    () =>
      demoIds && demoIds.length > 0
        ? demoIds
        : (medicines.map((m) => m.solver_profile_id || m.id).filter(Boolean) as string[]),
    [demoIds, medicines],
  );
  const demoMode = useMemo(
    () => medicationIds.some((id) => id.startsWith("demo_")),
    [medicationIds],
  );

  const scanBody = useMemo<ScanBody>(
    () => ({
      calibration,
      start_date,
      days,
      medication_ids: medicationIds,
      demo_mode: demoMode,
    }),
    [calibration, days, demoMode, medicationIds, start_date],
  );

  const prescan = useQuery({
    queryKey: ["prescan", scanBody],
    queryFn: () => api.prescan(scanBody),
    enabled: medicationIds.length > 0,
    retry: false,
  });

  const month = useQuery({
    queryKey: ["month-solve", scanBody],
    queryFn: () => api.monthSolve(scanBody),
    enabled: medicationIds.length > 0,
    retry: false,
  });

  const status = resolveStatus(prescan.data, month.data);
  const calendar = month.data?.calendar ?? [];
  const effectiveDayIndex = selectedDayIndex ?? calendar[0]?.day_index ?? 1;
  const selectedDay = calendar.find((day) => day.day_index === effectiveDayIndex) ?? calendar[0];
  const dayCaseBody = selectedDay
    ? caseRequest(calibration.city, selectedDay, medicationIds, demoMode)
    : null;

  const dayCase = useQuery({
    queryKey: ["day-case", dayCaseBody],
    queryFn: () => api.createCase(dayCaseBody!),
    enabled: !!dayCaseBody && selectedDay?.feasible === true,
    staleTime: Infinity,
    retry: false,
  });

  if (medicationIds.length === 0) {
    return <EmptyState message={t("result_empty")} />;
  }

  if (prescan.isPending || month.isPending) {
    return <ResultLoading />;
  }

  if (prescan.error || month.error || !prescan.data || !month.data || !status) {
    const error = (prescan.error || month.error) as Error | null;
    return (
      <div className="hairline rounded-md bg-card p-6">
        <div className="mono text-xs uppercase tracking-widest text-destructive">
          {t("result_error")}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{error?.message ?? ""}</p>
      </div>
    );
  }

  const p = prescan.data;
  const m = month.data;
  const schedule = selectedDay ? caseSchedule(dayCase.data, selectedDay) : [];
  const fallbackSchedule =
    schedule.length > 0 ? schedule : selectedDay?.day_index === 1 ? extractSchedule(p) : [];
  const referralDay =
    calendar.find((day) => day.day_index === m.first_failure?.day_index) ??
    selectedDay ??
    calendar[0];
  const referralBody = referralDay
    ? caseRequest(calibration.city, referralDay, medicationIds, demoMode)
    : null;

  return (
    <div className="result-workspace page-enter space-y-6">
      <OutcomeHeader status={status} p={p} month={m} />
      <MetricsStrip status={status} p={p} month={m} medicineCount={medicationIds.length} />

      <MonthForecast
        days={calendar}
        selectedDayIndex={selectedDay?.day_index ?? 1}
        firstFailureDay={m.first_failure?.day_index}
        tightestDay={m.tightest_day.day_index}
        onSelect={setSelectedDayIndex}
      />

      {selectedDay && (
        <DayInspector
          day={selectedDay}
          allDays={calendar}
          schedule={fallbackSchedule}
          loading={dayCase.isPending}
          error={dayCase.error}
          onSelect={setSelectedDayIndex}
        />
      )}

      {status === "TIGHT" && <RequirementsPanel p={p} />}
      {status === "IMPOSSIBLE" && <ImpossibleProof p={p} month={m} />}

      <DecisionLedger status={status} month={m} />
      <Advisory text={m.advisory || p.advisory} />
      <Escalations
        items={m.escalations?.length ? m.escalations : p.escalations}
        prominent={status !== "FITS"}
      />

      <div
        className="flex flex-col-reverse gap-3 border-t border-foreground/10 pt-5 sm:flex-row sm:items-center sm:justify-between"
        data-print-hide
      >
        <HandoffActions
          status={status}
          p={p}
          month={m}
          day={selectedDay}
          schedule={fallbackSchedule}
        />
        {m.referral_recommended && referralBody && (
          <SendToPharmacist body={referralBody} primary={status === "TIGHT"} />
        )}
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
    <div className="hairline space-y-4 rounded-md bg-card p-8 text-center">
      <p className="text-sm text-muted-foreground">{message}</p>
      <Link
        to="/medicines"
        className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        {t("nav_medicines")}
      </Link>
    </div>
  );
}

function OutcomeHeader({
  status,
  p,
  month,
}: {
  status: FitStatus;
  p: PrescanResponse;
  month: MonthSolveResponse;
}) {
  const { t } = useI18n();
  const config = {
    FITS: {
      icon: CheckCircle2,
      title: t("result_fits_title"),
      tone: "var(--verified)",
      subtitle: `${month.feasible_days} of ${month.days_evaluated} days fit the original regimen without changing it.`,
    },
    TIGHT: {
      icon: AlertTriangle,
      title: t("result_tight_title"),
      tone: "var(--warn)",
      subtitle:
        p.first_failure_day || month.first_failure?.day_index
          ? `${month.feasible_days} of ${month.days_evaluated} days fit. The first collision is Day ${p.first_failure_day ?? month.first_failure?.day_index}.`
          : `All ${month.days_evaluated} days fit the timing window, but a medicine-specific escalation requires pharmacist review.`,
    },
    IMPOSSIBLE: {
      icon: XCircle,
      title: t("result_impossible_title"),
      tone: "var(--destructive)",
      subtitle: `Timing alone cannot make this regimen fit the fasting window.`,
    },
  }[status];
  const Icon = config.icon;

  return (
    <header
      className="instrument-panel overflow-hidden rounded-lg border-s-4 px-5 py-6 md:px-7"
      style={{ borderInlineStartColor: config.tone }}
    >
      <div className="flex items-start gap-4">
        <Icon className="mt-0.5 h-7 w-7 shrink-0" style={{ color: config.tone }} />
        <div className="min-w-0">
          <div className="mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            Full-fast feasibility result
          </div>
          <h1
            className="mt-2 text-2xl font-semibold tracking-normal md:text-3xl"
            style={{ color: config.tone }}
          >
            {config.title}
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-foreground/75">
            {config.subtitle}
          </p>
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
      label: "Coverage",
      value: `${month.feasible_days} / ${month.days_evaluated}`,
      detail: status === "FITS" ? "all days" : "days feasible",
    },
    {
      icon: Clock3,
      label: "Tightest window",
      value: formatDuration(month.tightest_day.eating_window_min),
      detail: `Day ${month.tightest_day.day_index}`,
    },
    {
      icon: status === "FITS" ? CheckCircle2 : AlertTriangle,
      label: "First failure",
      value: firstFailure ? `Day ${firstFailure}` : "None",
      detail: firstFailure
        ? (month.first_failure?.date ?? p.first_failure_date ?? "")
        : "full coverage",
    },
    {
      icon: Pill,
      label: "Regimen",
      value: `${medicineCount}`,
      detail: medicineCount === 1 ? "medicine profile" : "medicine profiles",
    },
  ];

  return (
    <section
      className="instrument-panel grid grid-cols-2 overflow-hidden rounded-lg md:grid-cols-4"
      aria-label="Result summary"
    >
      {metrics.map(({ icon: Icon, label, value, detail }, index) => (
        <div
          key={label}
          className={`min-w-0 px-3 py-4 md:px-5 ${index % 2 === 0 ? "border-e border-foreground/10" : ""} ${index === 1 ? "md:border-e" : ""}`}
        >
          <div className="flex items-center gap-2 text-muted-foreground">
            <Icon className="h-3.5 w-3.5" />
            <span className="mono text-[9px] uppercase tracking-[0.18em]">{label}</span>
          </div>
          <div className="mono mt-2 text-lg font-semibold text-foreground">{value}</div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">{detail}</div>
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
    <section className="instrument-panel rounded-lg p-5 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            Ramadan forecast
          </div>
          <h2 className="mt-1 text-lg font-semibold tracking-normal text-foreground">
            Every night, solved independently
          </h2>
        </div>
        <div
          className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
          aria-label="Forecast legend"
        >
          <Legend tone="verified" label="Fits" />
          <Legend tone="destructive" label="Does not fit" />
          <Legend tone="selected" label="Selected" />
        </div>
      </div>

      <div className="mt-5 grid grid-cols-7 gap-2 sm:grid-cols-10 lg:grid-cols-15">
        {days.map((day) => {
          const selected = day.day_index === selectedDayIndex;
          const firstFailure = day.day_index === firstFailureDay;
          const tightest = day.day_index === tightestDay;
          const tone = day.feasible
            ? "border-[color:color-mix(in_oklab,var(--verified)_35%,transparent)] bg-[color:color-mix(in_oklab,var(--verified)_10%,white)] text-[color:var(--verified)]"
            : "border-[color:color-mix(in_oklab,var(--destructive)_35%,transparent)] bg-[color:color-mix(in_oklab,var(--destructive)_8%,white)] text-destructive";
          return (
            <button
              key={day.day_index}
              type="button"
              onClick={() => onSelect(day.day_index)}
              className={`relative aspect-square min-h-10 rounded-md border text-center transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tone} ${selected ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : ""}`}
              title={`Day ${day.day_index}: ${day.feasible ? "fits" : "does not fit"}, ${formatDuration(day.eating_window_min)} eating window`}
              aria-label={`Inspect Day ${day.day_index}, ${day.feasible ? "fits" : "does not fit"}`}
              aria-pressed={selected}
            >
              <span className="mono text-xs font-semibold">{day.day_index}</span>
              {(firstFailure || tightest) && (
                <span
                  className={`absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${firstFailure ? "bg-destructive" : "bg-foreground/50"}`}
                />
              )}
            </button>
          );
        })}
      </div>
      <div className="mono mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[9px] uppercase tracking-widest text-muted-foreground">
        {firstFailureDay && <span>Day {firstFailureDay}: first failure</span>}
        <span>Day {tightestDay}: tightest window</span>
        <span>Select any day to inspect it</span>
      </div>
    </section>
  );
}

function Legend({ tone, label }: { tone: "verified" | "destructive" | "selected"; label: string }) {
  const className =
    tone === "verified"
      ? "bg-[color:var(--verified)]"
      : tone === "destructive"
        ? "bg-destructive"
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
  loading,
  error,
  onSelect,
}: {
  day: MonthCalendarDay;
  allDays: MonthCalendarDay[];
  schedule: ScheduleDay[];
  loading: boolean;
  error: Error | null;
  onSelect: (day: number) => void;
}) {
  const { lang } = useI18n();
  const index = allDays.findIndex((item) => item.day_index === day.day_index);
  const previous = allDays[index - 1];
  const next = allDays[index + 1];
  const doses = schedule[0]?.doses ?? [];

  return (
    <section className="instrument-panel overflow-hidden rounded-lg">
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
                className={`mono text-[9px] uppercase tracking-widest ${day.feasible ? "text-[color:var(--verified)]" : "text-destructive"}`}
              >
                {day.feasible ? "Fits" : "No valid schedule"}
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
          <div className="flex items-start gap-3 text-sm leading-relaxed text-foreground">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
            <div>
              <div className="font-medium">
                No constraint-satisfying placement exists on this night.
              </div>
              <div className="mt-1 text-muted-foreground">
                HILAL leaves the times blank instead of presenting an invalid schedule.
              </div>
            </div>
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
            className={`absolute inset-x-[15%] top-[103px] text-center text-xs ${feasible ? "text-muted-foreground" : "text-destructive"}`}
          >
            {feasible ? "Waiting for dose placement" : "No valid dose placement"}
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
    <ol className="divide-y divide-foreground/8">
      {doses.map((dose, index) => (
        <li
          key={`${doseName(dose)}-${doseTime(dose)}-${index}`}
          className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-start gap-3 py-3 first:pt-0 last:pb-0"
        >
          <span className="mono flex h-7 w-7 items-center justify-center rounded-md bg-primary text-[10px] font-semibold text-primary-foreground">
            {index + 1}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">{doseName(dose)}</div>
            {(dose.note || dose.instructions) && (
              <div className="mono mt-1 text-[10px] leading-relaxed text-muted-foreground">
                {dose.note || dose.instructions}
              </div>
            )}
          </div>
          <time className="mono pt-0.5 text-sm font-semibold text-primary" dir="ltr">
            {doseTime(dose)}
          </time>
        </li>
      ))}
    </ol>
  );
}

function RequirementsPanel({ p }: { p: PrescanResponse }) {
  if (!p.requirements?.length) return null;
  return (
    <section className="overflow-hidden rounded-lg border-2 border-[color:color-mix(in_oklab,var(--warn)_45%,transparent)] bg-card shadow-[0_14px_34px_color-mix(in_oklab,var(--warn)_9%,transparent)]">
      <div className="border-b border-foreground/10 px-5 py-5 md:px-6">
        <div className="mono text-[10px] uppercase tracking-[0.2em] text-[color:var(--warn)]">
          Minimum concession analysis
        </div>
        <h2 className="mt-1 text-lg font-semibold tracking-normal text-foreground">
          What the arithmetic would require for full coverage
        </h2>
      </div>
      <div className="divide-y divide-foreground/10">
        {p.requirements.map((requirement) => (
          <div
            key={`${requirement.profile_id}-${requirement.field_name}`}
            className="grid gap-3 px-5 py-5 md:grid-cols-[1fr_auto] md:px-6"
          >
            <div>
              <div className="text-sm leading-relaxed text-foreground">{requirement.describe}</div>
              <div className="mono mt-2 text-[10px] uppercase tracking-widest text-muted-foreground">
                Binding night: Day {requirement.binding_day} - {requirement.binding_date}
              </div>
            </div>
            <div className="md:text-right">
              <div className="mono text-xl font-semibold text-[color:var(--warn)]">
                +{formatDuration(requirement.delta_min)}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">minimum change</div>
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-foreground/10 bg-[color:color-mix(in_oklab,var(--warn)_7%,white)] px-5 py-4 text-sm leading-relaxed text-foreground/80 md:px-6">
        This is a measured requirement, not a recommendation. A pharmacist decides whether it is
        clinically acceptable.
      </div>
    </section>
  );
}

function ImpossibleProof({ p, month }: { p: PrescanResponse; month: MonthSolveResponse }) {
  const proof = month.first_failure?.proof || p.summary;
  return (
    <section className="overflow-hidden rounded-lg border-2 border-[color:color-mix(in_oklab,var(--destructive)_35%,transparent)] bg-card shadow-[0_14px_34px_color-mix(in_oklab,var(--destructive)_8%,transparent)]">
      <div className="grid gap-6 px-5 py-6 md:grid-cols-[0.75fr_1.25fr] md:px-6">
        <div>
          <div className="mono text-[10px] uppercase tracking-[0.2em] text-destructive">
            Timing limit reached
          </div>
          <h2 className="mt-2 text-lg font-semibold tracking-normal text-foreground">
            The solver leaves the schedule blank on purpose
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            No permitted timing adjustment covers the selected fast. A formulation, frequency, or
            treatment-plan review is required.
          </p>
        </div>
        <div className="border-t border-foreground/10 pt-5 md:border-s md:border-t-0 md:ps-6 md:pt-0">
          <div className="mono text-[9px] uppercase tracking-[0.2em] text-muted-foreground">
            Arithmetic proof
          </div>
          <pre
            className="mono mt-3 whitespace-pre-wrap text-xs leading-relaxed text-foreground"
            dir="ltr"
          >
            {proof}
          </pre>
        </div>
      </div>
      <div className="border-t border-foreground/10 bg-[color:color-mix(in_oklab,var(--destructive)_6%,white)] px-5 py-4 text-sm font-medium text-foreground md:px-6">
        HILAL proposes no clinical change. This needs a prescriber, not a different reminder time.
      </div>
    </section>
  );
}

function DecisionLedger({ status, month }: { status: FitStatus; month: MonthSolveResponse }) {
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
      body: "Dose frequency is kept exactly as entered. HILAL does not prescribe.",
    },
    {
      icon: BookOpenCheck,
      title: "Medicine timing rules",
      body: "The calculation uses only source-linked timing rules available for the exact product.",
    },
    {
      icon: Calculator,
      title: "Arithmetic stays visible",
      body: arithmetic,
    },
  ];
  return (
    <section className="border-y border-foreground/10 py-1" aria-label="Decision provenance">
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
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Advisory({ text }: { text?: string }) {
  const { t } = useI18n();
  if (!text) return null;
  return (
    <p className="hairline rounded-md bg-card px-4 py-3 text-sm leading-relaxed text-foreground/85">
      <span className="mono me-2 text-[10px] uppercase tracking-widest text-muted-foreground">
        {t("result_advisory")}
      </span>
      {text}
    </p>
  );
}

function Escalations({ items, prominent }: { items?: string[]; prominent?: boolean }) {
  const { t } = useI18n();
  if (!items || items.length === 0) return null;
  return (
    <section
      className={
        prominent
          ? "rounded-md border-2 border-destructive bg-[color:color-mix(in_oklab,var(--destructive)_8%,white)] p-5"
          : "hairline rounded-md bg-card p-5"
      }
    >
      <div className="mono text-xs uppercase tracking-widest text-destructive">
        {t("result_escalations")}
      </div>
      <ul className="mt-3 space-y-2 text-sm text-foreground">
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

function SendToPharmacist({ body, primary }: { body: CaseRequest; primary?: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const user = useAuth((state) => state.user);
  const [refer, setRefer] = useState<ReferResponse | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      const created = await api.createCase(body);
      return await api.refer(created.case_id);
    },
    onSuccess: (response) => setRefer(response),
  });

  if (refer) {
    return (
      <div className="hairline max-w-lg rounded-md bg-card p-4">
        <div className="mono text-[10px] uppercase tracking-widest text-muted-foreground">
          {t("review_url_label")}
        </div>
        <a
          href={refer.review_url}
          target="_blank"
          rel="noreferrer"
          className="mono mt-2 inline-flex items-center gap-1.5 break-all text-sm font-medium text-primary hover:underline"
        >
          {refer.review_url}
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
        </a>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-sm space-y-2">
        <Button
          size={primary ? "lg" : "default"}
          variant={primary ? "default" : "outline"}
          className={primary ? "h-11 px-6" : ""}
          onClick={() =>
            void navigate({ to: "/login", search: { next: "/result", intent: "refer" } })
          }
        >
          <LogIn /> Sign in to send to a pharmacist
        </Button>
        <p className="text-xs leading-5 text-muted-foreground">
          No account is needed to calculate or view this result. Sign-in is used only to identify
          the sender of the pharmacist handoff.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Button
        size={primary ? "lg" : "default"}
        variant={primary ? "default" : "outline"}
        className={primary ? "h-11 px-6" : ""}
        onClick={() => mutation.mutate()}
        disabled={mutation.isPending}
      >
        {primary ? <Send /> : <ArrowRight />}
        {mutation.isPending ? t("sending") : t("send_to_pharmacist")}
      </Button>
      {mutation.error && (
        <p className="mono text-xs text-destructive">{(mutation.error as Error).message}</p>
      )}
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
  demoMode: boolean,
): CaseRequest {
  return {
    city,
    iftar: day.maghrib,
    suhoor_end: day.fajr,
    medication_ids: medicationIds,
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
