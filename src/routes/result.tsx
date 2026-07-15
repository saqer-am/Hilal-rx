import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  api,
  type CaseRequest,
  type CaseResponse,
  type DayWindow,
  type PrescanResponse,
  type ReferResponse,
  type ScheduleDay,
  type ScheduleDose,
} from "@/lib/api";
import { useApp } from "@/store";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CheckCircle2, XCircle, ExternalLink } from "lucide-react";

export const Route = createFileRoute("/result")({
  head: () => ({
    meta: [
      { title: "Fast check — HILAL Rx" },
      {
        name: "description",
        content: "Prescan of your regimen against the fasting eating window.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResultPage,
});

function ResultPage() {
  const { t } = useI18n();
  const { calibration, start_date, days, medicines, demoIds } = useApp();

  const medication_ids = useMemo(
    () =>
      demoIds && demoIds.length > 0
        ? demoIds
        : (medicines.map((m) => m.solver_profile_id || m.id).filter(Boolean) as string[]),
    [demoIds, medicines],
  );

  const scanBody = {
    calibration,
    start_date,
    days,
    medication_ids,
    demo_mode: true,
  };

  const prescan = useQuery({
    queryKey: ["prescan", scanBody],
    queryFn: () => api.prescan(scanBody),
    enabled: medication_ids.length > 0,
    retry: false,
  });

  const preview = useQuery({
    queryKey: ["result-preview", calibration, start_date, days],
    queryFn: () => api.calibrationPreview(calibration, start_date, days),
    enabled: medication_ids.length > 0,
    staleTime: 30_000,
  });

  const scanStatus = prescan.data
    ? (prescan.data.fit_status ??
      (prescan.data.clean ? "FITS" : prescan.data.resolvable ? "TIGHT" : "IMPOSSIBLE"))
    : null;
  const firstWindow = preview.data?.first;
  const dayCaseBody = firstWindow
    ? caseRequest(calibration.city, firstWindow, medication_ids)
    : null;

  const dayCase = useQuery({
    queryKey: ["day-case", dayCaseBody],
    queryFn: () => api.createCase(dayCaseBody!),
    enabled: !!dayCaseBody && !!scanStatus && scanStatus !== "IMPOSSIBLE",
    staleTime: Infinity,
    retry: false,
  });

  if (medication_ids.length === 0) {
    return <EmptyState message={t("result_empty")} />;
  }

  if (prescan.isPending) {
    return <p className="mono text-sm text-muted-foreground">{t("loading")}</p>;
  }

  if (prescan.error || !prescan.data) {
    return (
      <div className="hairline rounded-md bg-card p-6">
        <div className="mono text-xs uppercase tracking-widest text-destructive">
          {t("result_error")}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {(prescan.error as Error | null)?.message ?? ""}
        </p>
      </div>
    );
  }

  const p = prescan.data;
  const status = scanStatus!;
  const daySchedule = caseSchedule(dayCase.data, firstWindow);
  const schedule = daySchedule.length > 0 ? daySchedule : extractSchedule(p);
  const referralIndex = Math.max(0, (p.first_failure_day ?? 1) - 1);
  const referralWindow = preview.data?.all_days[referralIndex] ?? firstWindow;
  const referralBody = referralWindow
    ? caseRequest(calibration.city, referralWindow, medication_ids)
    : null;

  return (
    <div className="space-y-8">
      {status === "FITS" && (
        <OutcomeFits
          schedule={schedule}
          scheduleLoading={preview.isPending || dayCase.isPending}
          scheduleError={preview.error || dayCase.error}
        />
      )}
      {status === "TIGHT" && (
        <OutcomeTight
          p={p}
          schedule={schedule}
          scheduleLoading={preview.isPending || dayCase.isPending}
          scheduleError={preview.error || dayCase.error}
        />
      )}
      {status === "IMPOSSIBLE" && <OutcomeImpossible p={p} />}

      <Advisory text={p.advisory} />
      <Escalations
        items={p.escalations ?? dayCase.data?.escalations}
        prominent={status !== "FITS"}
      />

      {p.referral_recommended && referralBody && (
        <SendToPharmacist body={referralBody} primary={status === "TIGHT"} />
      )}

      <DemoWarning text={p.demo_warning ?? dayCase.data?.demo_warning} />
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

/* ------------------------- Schedule extraction ------------------------- */

function extractSchedule(p: PrescanResponse): ScheduleDay[] {
  if (Array.isArray(p.proposed_schedule)) return p.proposed_schedule;
  const s = p.schedule;
  if (!s) return [];
  if (Array.isArray(s)) return s as ScheduleDay[];
  if (typeof s === "object" && Array.isArray((s as { days?: ScheduleDay[] }).days)) {
    return (s as { days: ScheduleDay[] }).days;
  }
  return [];
}

function caseRequest(city: string, day: DayWindow, medicationIds: string[]): CaseRequest {
  return {
    city,
    iftar: day.maghrib,
    suhoor_end: day.fajr,
    medication_ids: medicationIds,
    demo_mode: true,
  };
}

function caseSchedule(c?: CaseResponse, day?: DayWindow): ScheduleDay[] {
  if (!c?.schedule || !day) return [];
  return [
    {
      day: 1,
      date: day.date,
      eating_window_min: day.eating_window_min,
      iftar: day.maghrib,
      suhoor_end: day.fajr,
      doses: c.schedule.map((dose) => ({
        medicine_name: dose.name_en,
        time: dose.wall,
        note: dose.rationale,
      })),
    },
  ];
}

function doseTime(d: ScheduleDose) {
  return d.time || d.at || "";
}
function doseName(d: ScheduleDose) {
  return d.medicine_name || d.medicine || d.name || "";
}

function ScheduleView({
  days,
  loading,
  error,
}: {
  days: ScheduleDay[];
  loading?: boolean;
  error?: Error | null;
}) {
  const { t } = useI18n();
  if (loading && days.length === 0) {
    return <p className="mono text-xs text-muted-foreground">{t("loading")}</p>;
  }
  if (error && days.length === 0) {
    return <p className="mono text-xs text-destructive">{error.message}</p>;
  }
  if (days.length === 0) {
    return <p className="mono text-xs text-muted-foreground">{t("result_schedule_none")}</p>;
  }
  return (
    <div className="space-y-3">
      {days.map((d, i) => {
        const doses = Array.isArray(d.doses) ? d.doses : [];
        return (
          <div key={i} className="hairline rounded-md bg-card p-4">
            <div className="mono flex items-baseline gap-3 text-[11px] uppercase tracking-widest text-muted-foreground">
              <span>
                {t("result_day")} {d.day ?? i + 1}
              </span>
              {d.date && <span>{d.date}</span>}
              {d.iftar && <span>iftar {d.iftar}</span>}
              {d.suhoor_end && <span>suhoor {d.suhoor_end}</span>}
            </div>
            {doses.length > 0 ? (
              <ul className="mt-3 space-y-1.5">
                {doses.map((ds, j) => (
                  <li
                    key={j}
                    className="flex items-baseline justify-between gap-4 text-sm text-foreground"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {doseName(ds)}
                      {ds.note || ds.instructions ? (
                        <span className="mono ms-2 text-[11px] text-muted-foreground">
                          · {ds.note || ds.instructions}
                        </span>
                      ) : null}
                    </span>
                    <span className="mono text-sm font-medium text-primary" dir="ltr">
                      {doseTime(ds)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mono mt-2 text-xs text-muted-foreground">—</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------ FITS ------------------------------ */
function OutcomeFits({
  schedule,
  scheduleLoading,
  scheduleError,
}: {
  schedule: ScheduleDay[];
  scheduleLoading: boolean;
  scheduleError: Error | null;
}) {
  const { t } = useI18n();
  return (
    <>
      <header className="hairline rounded-md border-l-4 border-l-[color:var(--verified)] bg-[color-mix(in_oklab,var(--verified)_10%,transparent)] p-6">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-6 w-6 text-[color:var(--verified)]" />
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-[color:var(--verified)]">
            {t("result_fits_title")}
          </h1>
        </div>
      </header>
      <ScheduleView days={schedule} loading={scheduleLoading} error={scheduleError} />
    </>
  );
}

/* ------------------------------ TIGHT ------------------------------ */
function OutcomeTight({
  p,
  schedule,
  scheduleLoading,
  scheduleError,
}: {
  p: PrescanResponse;
  schedule: ScheduleDay[];
  scheduleLoading: boolean;
  scheduleError: Error | null;
}) {
  const { t } = useI18n();
  return (
    <>
      <header className="hairline rounded-md border-l-4 border-l-[color:var(--warn)] bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] p-6">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-6 w-6 text-[color:var(--warn)]" />
          <div>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-[color:var(--warn)]">
              {t("result_tight_title")}
            </h1>
            {(p.first_failure_day || p.first_failure_date) && (
              <p className="mono mt-2 text-sm text-foreground/80">
                {t("result_tight_breaks")}{" "}
                {p.first_failure_day ? `${t("result_day")} ${p.first_failure_day}` : ""}
                {p.first_failure_date ? ` · ${p.first_failure_date}` : ""}
              </p>
            )}
          </div>
        </div>
      </header>

      <ScheduleView days={schedule} loading={scheduleLoading} error={scheduleError} />

      {p.requirements && p.requirements.length > 0 && (
        <section className="rounded-md border-2 border-foreground/15 bg-card p-6">
          <h2 className="mono text-xs uppercase tracking-widest text-foreground">
            {t("result_b_requires")}
          </h2>
          <ul className="mt-4 space-y-3">
            {p.requirements.map((r, i) => (
              <li
                key={i}
                className="ps-3 border-s-2 border-[color:var(--warn)] text-sm leading-relaxed text-foreground"
              >
                {r.describe}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/* ---------------------------- IMPOSSIBLE ---------------------------- */
function OutcomeImpossible({ p }: { p: PrescanResponse }) {
  const { t } = useI18n();
  return (
    <>
      <header className="hairline rounded-md border-l-4 border-l-[color:var(--destructive)] bg-[color-mix(in_oklab,var(--destructive)_10%,transparent)] p-6">
        <div className="flex items-start gap-3">
          <XCircle className="mt-0.5 h-6 w-6 text-[color:var(--destructive)]" />
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-[color:var(--destructive)]">
            {t("result_impossible_title")}
          </h1>
        </div>
      </header>

      <section className="rounded-md border border-foreground/15 bg-card p-8 md:p-12">
        <pre
          className="mono whitespace-pre-wrap text-sm md:text-[15px] leading-relaxed text-foreground"
          dir="ltr"
        >
          {p.summary}
        </pre>
      </section>

      <p className="text-base leading-relaxed text-foreground max-w-3xl">
        {t("result_impossible_body")}
      </p>
    </>
  );
}

/* ------------------------------ Shared ------------------------------ */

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
          ? "rounded-md border-2 border-[color:var(--destructive)] bg-[color-mix(in_oklab,var(--destructive)_10%,transparent)] p-5"
          : "hairline rounded-md bg-card p-5"
      }
    >
      <div className="mono text-xs uppercase tracking-widest text-[color:var(--destructive)]">
        {t("result_escalations")}
      </div>
      <ul className="mt-3 space-y-2 text-sm text-foreground">
        {items.map((e, i) => (
          <li key={i} className="ps-3 border-s-2 border-[color:var(--destructive)]">
            {e}
          </li>
        ))}
      </ul>
    </section>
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
  const [refer, setRefer] = useState<ReferResponse | null>(null);

  const mut = useMutation({
    mutationFn: async () => {
      const c = await api.createCase(body);
      return await api.refer(c.case_id);
    },
    onSuccess: (r) => setRefer(r),
  });

  return (
    <section className="space-y-3 pt-2">
      {refer ? (
        <div className="hairline rounded-md bg-card p-4">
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
      ) : (
        <div className={primary ? "flex justify-start" : "flex justify-end"}>
          <Button
            size={primary ? "lg" : "default"}
            variant={primary ? "default" : "outline"}
            className={primary ? "h-12 px-8" : ""}
            onClick={() => mut.mutate()}
            disabled={mut.isPending}
          >
            {mut.isPending ? t("sending") : t("send_to_pharmacist")}
          </Button>
        </div>
      )}
      {mut.error && <p className="mono text-xs text-destructive">{(mut.error as Error).message}</p>}
    </section>
  );
}
