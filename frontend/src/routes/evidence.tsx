import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  Binary,
  BookOpenCheck,
  Check,
  CheckCircle2,
  Circle,
  Clock3,
  Code2,
  Database,
  FileCheck2,
  Gauge,
  Loader2,
  LockKeyhole,
  Play,
  ScanLine,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  XCircle,
  type LucideIcon,
} from "lucide-react";

import {
  api,
  type CalibrationPreview,
  type EvidenceManifest,
  type EvidenceScenario,
  type IntelligenceStatus,
  type MirrorManifest,
  type MonthSolveResponse,
  type PrescanResponse,
  type SolverProfileSummary,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/evidence")({
  head: () => ({
    meta: [
      { title: "Live evidence - HILAL Rx" },
      {
        name: "description",
        content: "A live, traceable run through HILAL Rx's real safety engines.",
      },
    ],
  }),
  component: EvidenceRoom,
});

type StageKey = "boundary" | "mirror" | "source" | "window" | "solver";
type StageState = "idle" | "running" | "done" | "error";

interface StageEvent {
  key: StageKey;
  label: string;
  state: StageState;
  durationMs?: number;
  detail?: string;
}

interface EvidenceRun {
  intelligence: IntelligenceStatus;
  mirror: MirrorManifest;
  profiles: SolverProfileSummary[];
  preview: CalibrationPreview;
  prescan: PrescanResponse;
  month: MonthSolveResponse;
  completedAt: string;
}

const stageLabels: Array<{ key: StageKey; label: string; icon: LucideIcon }> = [
  { key: "boundary", label: "Runtime boundary", icon: ShieldCheck },
  { key: "mirror", label: "Prescription mirror", icon: ScanLine },
  { key: "source", label: "Source gate", icon: Database },
  { key: "window", label: "Moving window", icon: Clock3 },
  { key: "solver", label: "Month solver + proof", icon: Binary },
];

const tone = {
  FITS: { icon: CheckCircle2, color: "text-verified", border: "border-verified/30" },
  TIGHT: { icon: TriangleAlert, color: "text-warn", border: "border-warn/35" },
  IMPOSSIBLE: { icon: XCircle, color: "text-destructive", border: "border-destructive/35" },
} as const;

function EvidenceRoom() {
  const manifest = useQuery({ queryKey: ["evidence-manifest"], queryFn: api.evidenceManifest });
  const [scenarioId, setScenarioId] = useState<EvidenceScenario["id"]>("impossible");
  const [events, setEvents] = useState<StageEvent[]>(
    stageLabels.map(({ key, label }) => ({ key, label, state: "idle" })),
  );
  const [run, setRun] = useState<EvidenceRun | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scenario = useMemo(
    () => manifest.data?.demo_scenarios.find((item) => item.id === scenarioId),
    [manifest.data, scenarioId],
  );

  const updateStage = (key: StageKey, update: Partial<StageEvent>) =>
    setEvents((current) =>
      current.map((item) => (item.key === key ? { ...item, ...update } : item)),
    );

  const execute = async <T,>(
    key: StageKey,
    task: () => Promise<T>,
    detail: (value: T) => string,
  ) => {
    updateStage(key, { state: "running", durationMs: undefined, detail: undefined });
    const started = performance.now();
    try {
      const value = await task();
      updateStage(key, {
        state: "done",
        durationMs: Math.max(1, Math.round(performance.now() - started)),
        detail: detail(value),
      });
      return value;
    } catch (stageError) {
      updateStage(key, {
        state: "error",
        durationMs: Math.max(1, Math.round(performance.now() - started)),
        detail: stageError instanceof Error ? stageError.message : "Stage failed",
      });
      throw stageError;
    }
  };

  const runEvidence = async () => {
    if (!scenario) return;
    setRunning(true);
    setRun(null);
    setError(null);
    setEvents(stageLabels.map(({ key, label }) => ({ key, label, state: "idle" })));
    try {
      const intelligence = await execute("boundary", api.intelligenceStatus, (value) =>
        value.rx_mirror.mode.replaceAll("_", " "),
      );
      const mirror = await execute(
        "mirror",
        () => api.mirrorCompile(scenario.prescription_text, "judge_typed_regimen"),
        (value) =>
          `${value.lines.length} line(s), confirmation gate ${value.ready_for_solver ? "open" : "closed"}`,
      );
      const profiles = await execute(
        "source",
        async () => {
          const all = await api.profiles();
          return all.filter((profile) => scenario.medication_ids.includes(profile.id));
        },
        (value) =>
          `${value.filter((profile) => profile.solver_eligible).length}/${value.length} eligible`,
      );
      const preview = await execute(
        "window",
        () => api.calibrationPreview(scenario.calibration, scenario.start_date, scenario.days),
        (value) =>
          `${value.days} nights, tightest ${formatMinutes(value.shortest.eating_window_min)}`,
      );
      const { prescan, month } = await execute(
        "solver",
        async () => {
          const body = {
            calibration: scenario.calibration,
            start_date: scenario.start_date,
            days: scenario.days,
            medication_ids: scenario.medication_ids,
            demo_mode: scenario.demo_mode,
          };
          const [prescanResult, monthResult] = await Promise.all([
            api.prescan(body),
            api.monthSolve(body),
          ]);
          return { prescan: prescanResult, month: monthResult };
        },
        (value) =>
          `${value.month.feasible_days}/${value.month.days_evaluated} nights; ${value.month.fit_status}`,
      );
      setRun({
        intelligence,
        mirror,
        profiles,
        preview,
        prescan,
        month,
        completedAt: new Date().toISOString(),
      });
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "The evidence run failed.");
    } finally {
      setRunning(false);
    }
  };

  if (manifest.isLoading) {
    return <LoadingState />;
  }
  if (manifest.error || !manifest.data) {
    return <FailureState message={manifest.error?.message ?? "Evidence manifest unavailable"} />;
  }

  return (
    <div className="page-enter space-y-8">
      <EvidenceHeader manifest={manifest.data} />

      <section className="grid gap-6 lg:grid-cols-[0.72fr_1.28fr]">
        <div className="space-y-5">
          <div>
            <div className="mono text-[9px] uppercase text-muted-foreground">Run case</div>
            <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-1">
              {manifest.data.demo_scenarios.map((item) => {
                const config = tone[item.expected];
                const Icon = config.icon;
                const active = item.id === scenarioId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setScenarioId(item.id);
                      setRun(null);
                      setError(null);
                    }}
                    disabled={running}
                    className={cn(
                      "flex min-h-16 items-center gap-3 rounded-md border bg-card px-4 py-3 text-start transition-all",
                      active
                        ? `${config.border} shadow-sm`
                        : "border-border hover:border-primary/30",
                    )}
                  >
                    <Icon className={cn("h-5 w-5 shrink-0", config.color)} />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{item.label}</span>
                      <span className="mono mt-0.5 block text-[9px] text-muted-foreground">
                        {item.calibration.city} / {item.days} nights
                      </span>
                    </span>
                    {active && <Check className="ms-auto h-4 w-4 text-primary" />}
                  </button>
                );
              })}
            </div>
          </div>

          <Button
            className="h-12 w-full gap-2"
            onClick={() => void runEvidence()}
            disabled={running}
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {running ? "Engines running" : "Run live evidence"}
          </Button>

          <p className="text-xs leading-5 text-muted-foreground">
            Each line below is timed from a real API response. No result is prerecorded.
          </p>
        </div>

        <section className="instrument-panel overflow-hidden rounded-lg">
          <div className="flex items-center justify-between gap-4 border-b border-border bg-secondary/45 px-5 py-4">
            <div>
              <div className="mono text-[9px] uppercase text-muted-foreground">Execution trace</div>
              <h2 className="mt-1 text-base font-bold">Five boundaries, in order</h2>
            </div>
            <span className="mono rounded-md border border-border bg-card px-2.5 py-1 text-[9px] text-muted-foreground">
              {running ? "LIVE" : run ? "COMPLETE" : "READY"}
            </span>
          </div>
          <ol className="divide-y divide-border">
            {stageLabels.map(({ key, icon: Icon }, index) => {
              const event = events.find((item) => item.key === key)!;
              return (
                <li
                  key={key}
                  className="grid grid-cols-[2rem_1fr_auto] items-center gap-3 px-5 py-3.5"
                >
                  <span
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-md border",
                      event.state === "done" && "border-verified/25 bg-verified/10 text-verified",
                      event.state === "running" && "border-cyan/30 bg-cyan/10 text-cyan",
                      event.state === "error" &&
                        "border-destructive/30 bg-destructive/10 text-destructive",
                      event.state === "idle" && "border-border bg-muted text-muted-foreground",
                    )}
                  >
                    {event.state === "running" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : event.state === "done" ? (
                      <Check className="h-4 w-4" />
                    ) : event.state === "error" ? (
                      <XCircle className="h-4 w-4" />
                    ) : (
                      <Icon className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="mono text-[9px] text-muted-foreground">0{index + 1}</span>
                      <span className="truncate text-sm font-semibold">{event.label}</span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {event.detail ?? "Waiting for execution"}
                    </p>
                  </div>
                  <span className="mono text-[10px] text-muted-foreground">
                    {event.durationMs ? `${event.durationMs} ms` : "--"}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      </section>

      {error && <FailureState message={error} compact />}
      {run && scenario && <RunResult run={run} scenario={scenario} />}

      <ArchitectureLedger manifest={manifest.data} />

      <section className="border-y border-border py-6">
        <div className="grid gap-4 md:grid-cols-3">
          <NextLink to="/intelligence" icon={Sparkles} label="Inspect intelligence tools" />
          <NextLink to="/result" icon={Gauge} label="Open patient result" />
          <NextLink to="/pharmacist" icon={LockKeyhole} label="Open pharmacist portal" />
        </div>
      </section>
    </div>
  );
}

function EvidenceHeader({ manifest }: { manifest: EvidenceManifest }) {
  return (
    <header className="instrument-panel overflow-hidden rounded-lg bg-ink text-primary-foreground">
      <div className="grid lg:grid-cols-[1.25fr_0.75fr]">
        <div className="border-b border-white/10 px-6 py-7 lg:border-b-0 lg:border-e lg:px-8 lg:py-9">
          <div className="mono flex items-center gap-2 text-[9px] uppercase text-cyan">
            <span className="h-px w-7 bg-cyan" /> Judge view / live system
          </div>
          <h1 className="mt-4 text-3xl font-bold text-white md:text-4xl">HILAL evidence room</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-primary-foreground/68">
            A traceable run from entered regimen to month-wide feasibility, source gate and failure
            proof.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <EvidenceBadge icon={Activity} text="Live API" />
            <EvidenceBadge icon={Code2} text="CP-SAT" />
            <EvidenceBadge icon={FileCheck2} text="Source gated" />
            <EvidenceBadge icon={ShieldCheck} text="Human authority" />
          </div>
        </div>
        <div className="grid grid-cols-2 divide-x divide-y divide-white/10 lg:divide-y-0">
          <ScoreCell value="20%" label="Originality" />
          <ScoreCell value="30%" label="Technical depth" />
          <ScoreCell value="30%" label="Impact" />
          <ScoreCell value="20%" label="Presentation" />
        </div>
      </div>
      <div className="border-t border-white/10 bg-white/[0.035] px-6 py-3 lg:px-8">
        <p className="mono text-[9px] uppercase text-primary-foreground/52">
          {manifest.model_boundary.statement}
        </p>
      </div>
    </header>
  );
}

function EvidenceBadge({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-md border border-white/12 bg-white/7 px-2.5 py-1.5 text-[10px] font-semibold text-white/80">
      <Icon className="h-3.5 w-3.5 text-cyan" /> {text}
    </span>
  );
}

function ScoreCell({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex min-h-24 flex-col justify-center px-5 text-center">
      <span className="mono text-xl font-bold text-cyan">{value}</span>
      <span className="mt-1 text-xs text-primary-foreground/55">{label}</span>
    </div>
  );
}

function RunResult({ run, scenario }: { run: EvidenceRun; scenario: EvidenceScenario }) {
  const fit = run.month.fit_status;
  const config = tone[fit];
  const Icon = config.icon;
  const firstFailure = run.month.first_failure;

  return (
    <section className="space-y-5 border-y border-border py-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mono text-[9px] uppercase text-muted-foreground">Verified run output</div>
          <div className="mt-2 flex items-center gap-3">
            <Icon className={cn("h-7 w-7", config.color)} />
            <h2 className="text-2xl font-bold text-ink">{fit.replace("_", " ")}</h2>
          </div>
        </div>
        <span className="mono text-[9px] text-muted-foreground">{run.completedAt}</span>
      </div>

      <div className="grid overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Regimen lines" value={String(run.mirror.lines.length)} />
        <Metric
          label="Source eligible"
          value={`${run.profiles.filter((p) => p.solver_eligible).length}/${run.profiles.length}`}
        />
        <Metric
          label="Nights feasible"
          value={`${run.month.feasible_days}/${run.month.days_evaluated}`}
        />
        <Metric
          label="Tightest window"
          value={formatMinutes(run.preview.shortest.eating_window_min)}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="space-y-3">
          <h3 className="text-sm font-bold">Source ledger</h3>
          {run.profiles.map((profile) => (
            <div
              key={profile.id}
              className="flex items-start gap-3 border-b border-border py-3 first:pt-0"
            >
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-verified/10 text-verified">
                <BookOpenCheck className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{profile.name_en}</div>
                <div className="mono mt-1 text-[9px] uppercase text-muted-foreground">
                  {profile.status.replaceAll("_", " ")} /{" "}
                  {profile.solver_eligible ? "eligible" : "blocked"}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="overflow-hidden rounded-lg bg-ink text-primary-foreground">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <span className="mono text-[9px] uppercase text-cyan">Arithmetic record</span>
            <span className="mono text-[9px] text-primary-foreground/50">
              {scenario.calibration.city} / {scenario.calibration.method}
            </span>
          </div>
          <div className="space-y-4 px-5 py-5">
            <p className="mono whitespace-pre-wrap text-xs leading-6 text-primary-foreground/78">
              {firstFailure?.proof || run.prescan.summary || run.month.summary}
            </p>
            {run.prescan.requirements.length > 0 && (
              <div className="border-s-2 border-warn ps-4">
                <div className="mono text-[9px] uppercase text-warn">
                  Minimum arithmetic requirement
                </div>
                {run.prescan.requirements.map((requirement) => (
                  <p
                    key={`${requirement.profile_id}-${requirement.field_name}`}
                    className="mt-2 text-sm leading-6 text-white"
                  >
                    {requirement.describe}
                  </p>
                ))}
              </div>
            )}
            <p className="border-t border-white/10 pt-4 text-xs leading-5 text-primary-foreground/55">
              {run.prescan.notice}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function ArchitectureLedger({ manifest }: { manifest: EvidenceManifest }) {
  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mono text-[9px] uppercase text-muted-foreground">
            Repository-backed evidence
          </div>
          <h2 className="mt-2 text-2xl font-bold text-ink">What is actually implemented</h2>
        </div>
        <span className="mono text-[9px] text-muted-foreground">
          {manifest.engines.length} engines / {manifest.provenance.profile_count} profiles
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {manifest.engines.map((engine) => (
          <article key={engine.id} className="rounded-md border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-sm font-bold">{engine.label}</h3>
              <Circle className="mt-1 h-2.5 w-2.5 fill-verified text-verified" />
            </div>
            <p className="mt-3 text-xs leading-5 text-foreground">{engine.does}</p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">{engine.does_not}</p>
            <div
              className="mono mt-4 truncate border-t border-border pt-3 text-[9px] text-cyan"
              title={engine.implementation}
            >
              {engine.implementation}
            </div>
          </article>
        ))}
      </div>

      <div className="grid gap-5 border-y border-border py-6 lg:grid-cols-3">
        <BoundaryBlock
          icon={Database}
          label="Provenance gate"
          value={`${manifest.provenance.solver_eligible_count} eligible`}
          detail={manifest.provenance.rule}
        />
        <BoundaryBlock
          icon={ShieldCheck}
          label="Decision boundary"
          value="Deterministic"
          detail="Generative AI is never used for feasibility, approval, or clinical change."
        />
        <BoundaryBlock
          icon={LockKeyhole}
          label="Authority gate"
          value="Role verified"
          detail="Approval and override routes require an authenticated, verified pharmacist."
        />
      </div>
    </section>
  );
}

function BoundaryBlock({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="flex gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
        <Icon className="h-4 w-4" />
      </span>
      <div>
        <div className="mono text-[9px] uppercase text-muted-foreground">{label}</div>
        <div className="mt-1 text-sm font-bold">{value}</div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-b border-border px-4 py-4 last:border-b-0 sm:border-e sm:last:border-e-0 lg:border-b-0">
      <div className="mono text-[9px] uppercase text-muted-foreground">{label}</div>
      <div className="mono mt-1.5 text-lg font-bold text-primary">{value}</div>
    </div>
  );
}

function NextLink({
  to,
  icon: Icon,
  label,
}: {
  to: "/intelligence" | "/result" | "/pharmacist";
  icon: LucideIcon;
  label: string;
}) {
  return (
    <Link
      to={to}
      className="group flex items-center gap-3 rounded-md border border-border bg-card px-4 py-3 text-sm font-semibold transition-colors hover:border-primary/30 hover:bg-accent/35"
    >
      <Icon className="h-4 w-4 text-primary" />
      <span>{label}</span>
      <ArrowRight className="ms-auto h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function LoadingState() {
  return (
    <div
      className="flex min-h-72 items-center justify-center gap-3 text-sm text-muted-foreground"
      role="status"
    >
      <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading evidence manifest
    </div>
  );
}

function FailureState({ message, compact = false }: { message: string; compact?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-md border border-destructive/30 bg-destructive/8 p-5",
        !compact && "mx-auto mt-16 max-w-xl",
      )}
    >
      <div className="flex items-start gap-3">
        <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
        <div>
          <h2 className="text-sm font-bold text-destructive">Evidence run stopped</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{message}</p>
        </div>
      </div>
    </div>
  );
}

function formatMinutes(value: number) {
  return `${Math.floor(value / 60)}h ${String(value % 60).padStart(2, "0")}m`;
}
