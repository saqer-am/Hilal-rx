import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api, type PrescanResponse, type ReferResponse } from "@/lib/api";
import { useApp } from "@/store";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AlertTriangle, CheckCircle2, XCircle, ExternalLink } from "lucide-react";

export const Route = createFileRoute("/result")({
  head: () => ({
    meta: [
      { title: "Fast check — HILAL Rx" },
      { name: "description", content: "Prescan of your regimen against the fasting eating window." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResultPage,
});

function fmtHM(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

function ResultPage() {
  const { t } = useI18n();
  const { calibration, start_date, days, medicines } = useApp();

  const medication_ids = useMemo(
    () =>
      medicines
        .map((m) => m.solver_profile_id)
        .filter((x): x is string => !!x),
    [medicines],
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

  if (medicines.length === 0) {
    return (
      <EmptyState message={t("result_empty")} />
    );
  }

  if (medication_ids.length === 0) {
    return <EmptyState message={t("result_no_solver")} />;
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

  return (
    <div className="space-y-8">
      {p.clean ? (
        <OutcomeA p={p} />
      ) : p.resolvable ? (
        <OutcomeB p={p} />
      ) : (
        <OutcomeC p={p} />
      )}

      <Escalations items={p.escalations} />
      <SendToPharmacist body={scanBody} />
      <DemoWarning text={p.demo_warning} />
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

/* ============================================================
 * OUTCOME A — clean === true
 * ============================================================ */
function OutcomeA({ p }: { p: PrescanResponse }) {
  const { t } = useI18n();
  const { medicines } = useApp();
  return (
    <>
      <header className="hairline rounded-md border-l-4 border-l-[color:var(--verified)] bg-[color-mix(in_oklab,var(--verified)_10%,transparent)] p-6">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-6 w-6 text-[color:var(--verified)]" />
          <div className="flex-1">
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-[color:var(--verified)]">
              {t("result_a_title")}
            </h1>
            <p className="mt-2 text-sm text-foreground/80">
              {t("result_a_sub", { n: p.total_days })}
            </p>
          </div>
        </div>
      </header>

      <section className="hairline grid grid-cols-2 gap-6 rounded-md bg-card p-5">
        <Stat label={t("result_tightest")} value={`Day ${p.tightest_day}`} />
        <Stat label={t("result_window")} value={fmtHM(p.tightest_window_min)} />
      </section>

      <DraftBanner />

      <section className="space-y-3">
        <h2 className="mono text-xs uppercase tracking-widest text-muted-foreground">
          {t("result_constraints")}
        </h2>
        <ul className="space-y-2">
          {medicines.map((m) => (
            <li
              key={m.id}
              className="hairline rounded-md bg-card p-4"
            >
              <div className="font-medium text-foreground">{m.display_name}</div>
              <div className="mono mt-1 text-xs text-muted-foreground">
                {m.times_per_day}
                {t("times_per_day_short")}
                {m.instructions ? ` · ${m.instructions}` : ""}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function DraftBanner() {
  const { t } = useI18n();
  return (
    <div className="rounded-md border-2 border-[color:var(--warn)] bg-[color-mix(in_oklab,var(--warn)_12%,transparent)] p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 text-[color:var(--warn)]" />
        <p className="text-sm font-medium leading-relaxed text-foreground">
          {t("result_draft_banner")}
        </p>
      </div>
    </div>
  );
}

/* ============================================================
 * OUTCOME B — clean === false && resolvable === true
 * ============================================================ */
function OutcomeB({ p }: { p: PrescanResponse }) {
  const { t } = useI18n();
  return (
    <>
      <header className="hairline rounded-md border-l-4 border-l-[color:var(--warn)] bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] p-6">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-6 w-6 text-[color:var(--warn)]" />
          <div className="flex-1">
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-[color:var(--warn)]">
              {t("result_b_title")}
            </h1>
          </div>
        </div>
      </header>

      <section className="hairline grid grid-cols-1 gap-6 rounded-md bg-card p-5 sm:grid-cols-3">
        <Stat
          label={t("result_b_coverage")}
          value={`${p.feasible_days} / ${p.total_days}`}
        />
        <Stat
          label={t("result_b_first_fail")}
          value={
            p.first_failure_day
              ? `Day ${p.first_failure_day}`
              : "—"
          }
          sub={p.first_failure_date ?? undefined}
        />
        <Stat
          label={t("result_tightest")}
          value={`Day ${p.tightest_day}`}
          sub={fmtHM(p.tightest_window_min)}
        />
      </section>

      <DayStrip p={p} />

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
        <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
          {p.notice || t("result_b_notice")}
        </p>
      </section>
    </>
  );
}

function DayStrip({ p }: { p: PrescanResponse }) {
  const { t } = useI18n();
  // Prefer explicit per-day feasibility if the API provides it; otherwise
  // derive from first_failure_day (windows shrink monotonically across the fast).
  const perDay: boolean[] = p.per_day
    ? p.per_day.map((d) => d.feasible)
    : Array.from({ length: p.total_days }, (_, i) =>
        p.first_failure_day == null ? true : i + 1 < p.first_failure_day,
      );

  return (
    <section className="space-y-3">
      <div className="mono text-xs uppercase tracking-widest text-muted-foreground">
        {t("result_calendar")}
      </div>
      <div
        className="hairline flex flex-wrap gap-1.5 rounded-md bg-card p-4"
        role="img"
        aria-label={`${p.feasible_days} of ${p.total_days} days feasible`}
      >
        {perDay.map((ok, i) => (
          <div
            key={i}
            title={`Day ${i + 1}: ${ok ? "feasible" : "not feasible"}`}
            className={cn(
              "h-6 w-6 rounded-sm",
              ok
                ? "bg-[color:var(--verified)]"
                : "bg-[color:var(--destructive)]",
            )}
          />
        ))}
      </div>
    </section>
  );
}

/* ============================================================
 * OUTCOME C — clean === false && resolvable === false
 * ============================================================ */
function OutcomeC({ p }: { p: PrescanResponse }) {
  const { t } = useI18n();
  return (
    <>
      <header className="hairline rounded-md border-l-4 border-l-[color:var(--destructive)] bg-[color-mix(in_oklab,var(--destructive)_10%,transparent)] p-6">
        <div className="flex items-start gap-3">
          <XCircle className="mt-0.5 h-6 w-6 text-[color:var(--destructive)]" />
          <div className="flex-1">
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-[color:var(--destructive)]">
              {t("result_c_title")}
            </h1>
          </div>
        </div>
      </header>

      <section className="rounded-md border border-foreground/15 bg-card p-8 md:p-10">
        <pre
          className="mono whitespace-pre-wrap text-sm md:text-[15px] leading-relaxed text-foreground"
          dir="ltr"
        >
          {p.summary}
        </pre>
      </section>

      <p className="text-sm leading-relaxed text-foreground max-w-3xl">
        {t("result_c_body")}
      </p>

      <p className="text-xs text-muted-foreground">{t("result_c_quiet")}</p>
    </>
  );
}

/* ============================================================
 * Shared bits
 * ============================================================ */
function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div>
      <div className="mono text-[10px] uppercase tracking-widest text-muted-foreground">
        {label}
      </div>
      <div className="mono mt-1 text-2xl font-semibold text-primary">{value}</div>
      {sub && (
        <div className="mono mt-1 text-xs text-muted-foreground">{sub}</div>
      )}
    </div>
  );
}

function Escalations({ items }: { items?: string[] }) {
  const { t } = useI18n();
  if (!items || items.length === 0) return null;
  return (
    <section className="rounded-md border-2 border-[color:var(--destructive)] bg-[color-mix(in_oklab,var(--destructive)_8%,transparent)] p-5">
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

function SendToPharmacist({
  body,
}: {
  body: {
    calibration: import("@/lib/api").Calibration;
    start_date: string;
    days: number;
    medication_ids: string[];
    demo_mode: boolean;
  };
}) {
  const { t } = useI18n();
  const [refer, setRefer] = useState<ReferResponse | null>(null);

  const mut = useMutation({
    mutationFn: async () => {
      const c = await api.createCase(body);
      const r = await api.refer(c.case_id);
      return r;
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
        <div className="flex justify-end">
          <Button
            size="lg"
            className="h-12 px-8"
            onClick={() => mut.mutate()}
            disabled={mut.isPending}
          >
            {mut.isPending ? t("sending") : t("send_to_pharmacist")}
          </Button>
        </div>
      )}
      {mut.error && (
        <p className="mono text-xs text-destructive">
          {(mut.error as Error).message}
        </p>
      )}
    </section>
  );
}
