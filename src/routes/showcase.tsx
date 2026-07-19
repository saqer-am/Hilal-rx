import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Beaker,
  BookOpenCheck,
  CheckCircle2,
  Clock3,
  FlaskConical,
  HeartHandshake,
  Loader2,
  MessageSquareText,
  Pill,
  Play,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import { useAuth } from "@/auth-store";
import { Button } from "@/components/ui/button";
import { api, type DemoScenario } from "@/lib/api";
import { useApp } from "@/store";

export const Route = createFileRoute("/showcase")({
  head: () => ({ meta: [{ title: "Live demo room - HILAL Rx" }] }),
  component: ShowcasePage,
});

const scenarioPresentation: Record<
  DemoScenario["id"],
  { number: string; outcome: string; capability: string; icon: LucideIcon; accent: string }
> = {
  "patient-handoff": {
    number: "01",
    outcome: "Conversation and agreement",
    capability:
      "A private patient-to-pharmacist handoff with the plan and practical context intact.",
    icon: MessageSquareText,
    accent: "text-cyan",
  },
  "clean-agreement": {
    number: "02",
    outcome: "Reviewed plan to reminders",
    capability:
      "Approve an unchanged fit, return it to the patient and release calendar reminders.",
    icon: CheckCircle2,
    accent: "text-[color:var(--verified)]",
  },
  "bounded-authority": {
    number: "03",
    outcome: "Arithmetic that will not bend",
    capability:
      "One documented relaxation still fails; a second premise change re-solves honestly.",
    icon: FlaskConical,
    accent: "text-[color:var(--warn)]",
  },
};

function ShowcasePage() {
  const navigate = useNavigate();
  const setSession = useAuth((state) => state.setSession);
  const currentUser = useAuth((state) => state.user);
  const showcase = useApp((state) => state.demoShowcase);
  const setShowcase = useApp((state) => state.setDemoShowcase);
  const setCalibration = useApp((state) => state.setCalibration);
  const setStartDate = useApp((state) => state.setStartDate);
  const setDays = useApp((state) => state.setDays);
  const setDemoIds = useApp((state) => state.setDemoIds);
  const setActiveReferral = useApp((state) => state.setActiveReferral);
  const [opening, setOpening] = useState<string | null>(null);

  const capabilities = useQuery({
    queryKey: ["auth-capabilities"],
    queryFn: api.authCapabilities,
    retry: false,
  });
  const prepare = useMutation({
    mutationFn: async () => {
      const session = await api.demoSession("PATIENT");
      setSession(session);
      return api.resetDemoShowcase();
    },
    onSuccess: setShowcase,
  });

  const patientView = async (scenario: DemoScenario) => {
    setOpening(`${scenario.id}-patient`);
    try {
      const session = await api.demoSession("PATIENT");
      setSession(session);
      setCalibration(scenario.patient_view.calibration);
      setStartDate(scenario.patient_view.start_date);
      setDays(scenario.patient_view.days);
      setDemoIds(scenario.patient_view.medication_ids);
      setActiveReferral({
        case_id: scenario.case_id,
        review_url: scenario.review_url,
        status_url: scenario.status_url,
        status: "WAITING",
        expires_at: scenario.expires_at,
        expires_in_h: 72,
      });
      await navigate({ to: "/result" });
    } finally {
      setOpening(null);
    }
  };

  const pharmacistReview = async (scenario: DemoScenario) => {
    setOpening(`${scenario.id}-pharmacist`);
    try {
      const session = await api.demoSession("PHARMACIST");
      setSession(session);
      const token = scenario.review_url.split("/").filter(Boolean).at(-1) ?? "";
      await navigate({ to: "/review/$token", params: { token } });
    } finally {
      setOpening(null);
    }
  };

  const pharmacistQueue = async () => {
    setOpening("queue");
    try {
      const session = await api.demoSession("PHARMACIST");
      setSession(session);
      await navigate({ to: "/pharmacist" });
    } finally {
      setOpening(null);
    }
  };

  const demoAvailable = capabilities.data?.demo_auth_enabled === true;

  return (
    <div className="page-enter space-y-6">
      <header className="overflow-hidden rounded-lg bg-ink text-white">
        <div className="grid lg:grid-cols-[1.25fr_0.75fr]">
          <div className="border-b border-white/10 p-6 sm:p-8 lg:border-b-0 lg:border-e">
            <div className="mono flex items-center gap-2 text-[9px] uppercase text-cyan">
              <span className="h-px w-8 bg-cyan" /> Presenter control
            </div>
            <h1 className="mt-4 text-3xl font-bold sm:text-4xl">HILAL Rx live demo room</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/65">
              One repeatable journey across patient, pharmacist and evidence views. Every case below
              is solved and handed off by the live API; no clinical result is scripted in React.
            </p>
          </div>
          <div className="grid grid-cols-3 divide-x divide-white/10">
            <DarkFact value={showcase ? "3" : "-"} label="Live cases" />
            <DarkFact value="2" label="Roles" />
            <DarkFact value="0" label="Real patients" />
          </div>
        </div>
      </header>

      <section className="grid overflow-hidden rounded-lg border border-border bg-card lg:grid-cols-[1fr_auto] lg:items-center">
        <div className="p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              {showcase ? <BadgeCheck /> : <Play />}
            </span>
            <div>
              <h2 className="text-lg font-semibold">
                {showcase ? "Demonstration workspace ready" : "Prepare the live workspace"}
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {showcase
                  ? `Synthetic cases prepared for ${showcase.patient_name} and ${showcase.pharmacist_name}.`
                  : "Creates three named synthetic referrals, resets stale tokens and fills the assigned pharmacist queue."}
              </p>
            </div>
          </div>
          {showcase && (
            <div className="mono mt-4 text-[9px] uppercase text-muted-foreground">
              Reset {formatPrepared(showcase.reset_at)} · current role{" "}
              {currentUser?.role ?? "guest"}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-border p-5 lg:border-s lg:border-t-0">
          <Button
            size="lg"
            onClick={() => prepare.mutate()}
            disabled={!demoAvailable || prepare.isPending || capabilities.isPending}
          >
            {prepare.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {showcase ? "Reset all demo cases" : "Prepare live demo"}
          </Button>
          {showcase && (
            <Button size="lg" variant="outline" onClick={() => void pharmacistQueue()}>
              {opening === "queue" ? <Loader2 className="animate-spin" /> : <UsersRound />}
              Open pharmacist queue
            </Button>
          )}
        </div>
      </section>

      {!capabilities.isPending && !demoAvailable && (
        <div className="rounded-lg border border-[color:var(--warn)]/30 bg-[color:var(--warn)]/6 p-5 text-sm leading-6">
          Demo authentication is disabled on this server. Enable{" "}
          <code>HILAL_ENABLE_DEMO_AUTH=1</code>
          before presenting; normal patient and pharmacist authentication remains unchanged.
        </div>
      )}
      {(prepare.error || capabilities.error) && (
        <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">
          The live demo workspace could not be prepared. Confirm the backend is running and try
          again.
        </div>
      )}

      <section className="grid gap-px overflow-hidden rounded-lg border border-border bg-border md:grid-cols-4">
        <FlowStep icon={UserRound} number="01" label="Patient sends context" />
        <FlowStep icon={ShieldCheck} number="02" label="Pharmacist reviews" />
        <FlowStep icon={Beaker} number="03" label="Solver re-runs" />
        <FlowStep icon={HeartHandshake} number="04" label="Plan returns" />
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="mono text-[9px] uppercase text-primary">Three proof stories</div>
            <h2 className="mt-2 text-2xl font-bold">Choose what the judges see</h2>
          </div>
          <span className="hidden text-xs text-muted-foreground sm:block">
            Recommended order: 01 → 02 → 03
          </span>
        </div>

        {showcase ? (
          <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {showcase.scenarios.map((scenario) => (
              <ScenarioRow
                key={scenario.id}
                scenario={scenario}
                opening={opening}
                onPatient={() => void patientView(scenario)}
                onPharmacist={() => void pharmacistReview(scenario)}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-border bg-card/55 px-6 py-12 text-center">
            <Sparkles className="mx-auto h-7 w-7 text-primary" />
            <h3 className="mt-4 font-semibold">The stories appear after one live reset</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              This prevents stale tokens or old queue state from interrupting the presentation.
            </p>
          </div>
        )}
      </section>

      <section className="border-t border-border pt-6">
        <div className="mono text-[9px] uppercase text-primary">Innovation bench</div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <FeatureLink
            to="/intelligence"
            icon={ScanLine}
            title="Rx Mirror + Live Rescue"
            body="Compile a prescription, then recover after a late recorded dose without moving facts."
          />
          <FeatureLink
            to="/evidence"
            icon={BookOpenCheck}
            title="Evidence room"
            body="Show source manifests, calculation provenance and the boundary between data and judgement."
          />
          <FeatureLink
            to="/medicines"
            icon={Pill}
            title="Medicine explorer"
            body="Search the NHS catalogue and open source-linked medicine information."
          />
        </div>
      </section>
    </div>
  );
}

function ScenarioRow({
  scenario,
  opening,
  onPatient,
  onPharmacist,
}: {
  scenario: DemoScenario;
  opening: string | null;
  onPatient: () => void;
  onPharmacist: () => void;
}) {
  const meta = scenarioPresentation[scenario.id];
  const Icon = meta.icon;
  const busy = opening?.startsWith(scenario.id);
  return (
    <article className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[3rem_minmax(0,1fr)_auto] lg:items-center">
      <div className={`mono text-2xl font-bold ${meta.accent}`}>{meta.number}</div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Icon className={`h-4 w-4 ${meta.accent}`} />
          <h3 className="font-semibold">{scenario.case_label}</h3>
          <span className="mono rounded-sm bg-muted px-2 py-1 text-[8px] uppercase text-muted-foreground">
            {meta.outcome}
          </span>
        </div>
        <p className="mt-2 text-sm leading-6 text-foreground/80">{meta.capability}</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Presenter cue: {scenario.presenter_note}
        </p>
      </div>
      <div className="grid min-w-52 gap-2 sm:grid-cols-2 lg:grid-cols-1">
        <Button variant="outline" onClick={onPatient} disabled={busy}>
          {opening === `${scenario.id}-patient` ? (
            <Loader2 className="animate-spin" />
          ) : (
            <UserRound />
          )}
          Patient view
        </Button>
        <Button onClick={onPharmacist} disabled={busy}>
          {opening === `${scenario.id}-pharmacist` ? (
            <Loader2 className="animate-spin" />
          ) : (
            <ShieldCheck />
          )}
          Pharmacist review
        </Button>
      </div>
    </article>
  );
}

function DarkFact({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex min-h-28 flex-col justify-center px-4 text-center">
      <div className="mono text-2xl font-bold text-cyan">{value}</div>
      <div className="mt-1 text-[10px] text-white/45">{label}</div>
    </div>
  );
}

function FlowStep({
  icon: Icon,
  number,
  label,
}: {
  icon: LucideIcon;
  number: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-3 bg-card p-4">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Icon className="h-4 w-4" />
      </span>
      <div>
        <div className="mono text-[8px] text-muted-foreground">{number}</div>
        <div className="mt-1 text-sm font-semibold">{label}</div>
      </div>
    </div>
  );
}

function FeatureLink({
  to,
  icon: Icon,
  title,
  body,
}: {
  to: "/intelligence" | "/evidence" | "/medicines";
  icon: LucideIcon;
  title: string;
  body: string;
}) {
  return (
    <Link
      to={to}
      className="group rounded-lg border border-border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent/30"
    >
      <Icon className="h-5 w-5 text-primary" />
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{body}</p>
      <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-primary">
        Open workflow{" "}
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

function formatPrepared(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "just now";
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date);
}
