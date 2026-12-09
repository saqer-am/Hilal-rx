import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowRight,
  BadgeCheck,
  BookOpenCheck,
  BrainCircuit,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Database,
  ExternalLink,
  FileSearch,
  Inbox,
  ListChecks,
  Loader2,
  LockKeyhole,
  Pill,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";

import { api, type AutomationStatus, type MedicineSearchResult } from "@/lib/api";
import { useAuth } from "@/auth-store";
import { ClinicPanel } from "@/routes/intelligence";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/pharmacist")({
  head: () => ({ meta: [{ title: "Pharmacist operations - HILAL Rx" }] }),
  component: PharmacistPortal,
});

function PharmacistPortal() {
  const token = useAuth((state) => state.token);
  const user = useAuth((state) => state.user);
  const setUser = useAuth((state) => state.setUser);
  const me = useQuery({
    queryKey: ["auth-me", token],
    queryFn: api.authMe,
    enabled: Boolean(token),
  });

  useEffect(() => {
    if (me.data && me.data !== user) setUser(me.data);
  }, [me.data, setUser, user]);
  const activeUser = me.data ?? user;

  if (!token || !activeUser) return <PortalGate title="Sign in to the pharmacist portal" />;
  if (activeUser.role !== "PHARMACIST") {
    return (
      <PortalGate
        title="This is a pharmacist-only workspace"
        body="Your patient account cannot open clinic queues, verification tools or clinical decision controls."
      />
    );
  }
  const status = activeUser.pharmacist_verification?.status ?? "NOT_SUBMITTED";
  if (status !== "VERIFIED") return <VerificationOnboarding status={status} />;
  return <VerifiedPortal />;
}

function PortalGate({
  title,
  body = "Authentication and active professional verification are required.",
}: {
  title: string;
  body?: string;
}) {
  return (
    <section className="mx-auto max-w-xl py-16 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-md bg-primary/10 text-primary">
        <LockKeyhole className="h-5 w-5" />
      </span>
      <h1 className="mt-5 text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{body}</p>
      <Button asChild className="mt-6">
        <Link to="/login" search={{ next: undefined, intent: undefined }}>
          Sign in as a pharmacist
        </Link>
      </Button>
    </section>
  );
}

function VerificationOnboarding({ status }: { status: string }) {
  const user = useAuth((state) => state.user)!;
  const setUser = useAuth((state) => state.setUser);
  const [legalName, setLegalName] = useState(user.legal_name ?? "");
  const [jurisdiction, setJurisdiction] = useState<"GB" | "NI" | "SA">("GB");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [workplaceEmail, setWorkplaceEmail] = useState("");
  const [organisationId, setOrganisationId] = useState("");
  const apply = useMutation({
    mutationFn: () =>
      api.applyForPharmacistVerification({
        legal_name: legalName,
        jurisdiction,
        registration_number: registrationNumber,
        workplace_email: workplaceEmail,
        organisation_id: organisationId,
      }),
    onSuccess: (response) => setUser(response.user),
  });

  const pending = status === "PENDING_REGISTER_CHECK";
  return (
    <div className="page-enter space-y-7">
      <header className="border-b border-border pb-7">
        <div className="mono text-[9px] uppercase text-primary">Professional access</div>
        <h1 className="mt-3 text-3xl font-bold">Verify your pharmacist identity</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          A registration number alone is not authority. HILAL checks identity, profession,
          registration status and workplace before enabling decisions.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[0.78fr_1.22fr]">
        <ol className="space-y-0 rounded-lg border border-border bg-card p-5">
          <VerificationStep number="01" title="Account and email" done={user.email_verified} />
          <VerificationStep
            number="02"
            title="Regulator register"
            done={status === "VERIFIED"}
            active={!pending}
            activeLabel="Current step"
          />
          <VerificationStep
            number="03"
            title="Workplace check"
            done={status === "VERIFIED"}
            active={pending}
            activeLabel="In review"
          />
          <VerificationStep number="04" title="Authority enabled" done={status === "VERIFIED"} />
        </ol>

        {pending ? (
          <section className="rounded-lg border border-[color:var(--warn)]/30 bg-[color:var(--warn)]/5 p-6">
            <Clock3 className="h-6 w-6 text-[color:var(--warn)]" />
            <h2 className="mt-4 text-xl font-semibold">Manual check pending</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              A clinic administrator must match your legal name and profession, confirm active
              registration, and verify your workplace email. Until then, signing and clinic data
              remain blocked by the API.
            </p>
            <div className="mono mt-5 inline-flex rounded-sm bg-card px-2 py-1 text-[9px] uppercase text-[color:var(--warn)] ring-1 ring-[color:var(--warn)]/25">
              Pending register check
            </div>
          </section>
        ) : (
          <section className="rounded-lg border border-border bg-card p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Legal name" htmlFor="pharmacist-legal-name">
                <Input
                  id="pharmacist-legal-name"
                  value={legalName}
                  onChange={(event) => setLegalName(event.target.value)}
                />
              </Field>
              <Field label="Jurisdiction">
                <Select
                  value={jurisdiction}
                  onValueChange={(value) => setJurisdiction(value as typeof jurisdiction)}
                >
                  <SelectTrigger aria-label="Jurisdiction">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="GB">Great Britain / GPhC</SelectItem>
                    <SelectItem value="NI">Northern Ireland / PSNI</SelectItem>
                    <SelectItem value="SA">Saudi Arabia / SCFHS</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Registration number" htmlFor="pharmacist-registration-number">
                <Input
                  id="pharmacist-registration-number"
                  value={registrationNumber}
                  onChange={(event) => setRegistrationNumber(event.target.value)}
                />
              </Field>
              <Field label="Workplace email" htmlFor="pharmacist-workplace-email">
                <Input
                  id="pharmacist-workplace-email"
                  type="email"
                  value={workplaceEmail}
                  onChange={(event) => setWorkplaceEmail(event.target.value)}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Clinic or pharmacy identifier" htmlFor="pharmacist-organisation">
                  <Input
                    id="pharmacist-organisation"
                    value={organisationId}
                    onChange={(event) => setOrganisationId(event.target.value)}
                    placeholder="e.g. central-pharmacy"
                  />
                </Field>
              </div>
            </div>
            <div className="mt-5 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-sm text-xs leading-5 text-muted-foreground">
                HILAL records the verification outcome, not copies of identity documents.
              </p>
              <Button onClick={() => apply.mutate()} disabled={apply.isPending}>
                {apply.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Submit for review
              </Button>
            </div>
            {apply.error && <p className="mt-4 text-sm text-destructive">{apply.error.message}</p>}
          </section>
        )}
      </div>
    </div>
  );
}

function VerificationStep({
  number,
  title,
  done,
  active = false,
  activeLabel = "Current step",
}: {
  number: string;
  title: string;
  done: boolean;
  active?: boolean;
  activeLabel?: string;
}) {
  return (
    <li className="flex gap-3 border-b border-border py-4 first:pt-0 last:border-b-0 last:pb-0">
      <span
        className={`mono flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[9px] ${done ? "border-primary bg-primary text-primary-foreground" : active ? "border-[color:var(--warn)] text-[color:var(--warn)]" : "border-border text-muted-foreground"}`}
      >
        {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : number}
      </span>
      <div>
        <div className="text-sm font-medium">{title}</div>
        <div className="mono mt-1 text-[8px] uppercase text-muted-foreground">
          {done ? "Complete" : active ? activeLabel : "Required"}
        </div>
      </div>
    </li>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function VerifiedPortal() {
  const dashboard = useQuery({
    queryKey: ["pharmacist-dashboard"],
    queryFn: api.pharmacistDashboard,
  });
  const intelligence = useQuery({
    queryKey: ["intelligence-status"],
    queryFn: api.intelligenceStatus,
  });
  const automation = useQuery({
    queryKey: ["automation-status"],
    queryFn: api.automationStatus,
    staleTime: 30_000,
  });
  const verification = dashboard.data?.pharmacist.pharmacist_verification;

  return (
    <div className="page-enter space-y-6">
      <header className="glass-console text-foreground">
        <div className="grid lg:grid-cols-[1.3fr_0.7fr]">
          <div className="border-b border-border p-6 lg:border-b-0 lg:border-e lg:p-8">
            <div className="mono flex items-center gap-2 text-[9px] uppercase text-cyan">
              <span className="h-px w-7 bg-cyan" /> Pharmacist portal
            </div>
            <div className="mt-4 flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-cyan text-ink">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <div>
                <h1 className="text-2xl font-bold sm:text-3xl">
                  {dashboard.data?.pharmacist.legal_name ?? "Verified pharmacist"}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Review patient fasting plans and record decisions
                </p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 divide-x divide-border">
            <DarkMetric
              label="Assigned reviews"
              value={String(dashboard.data?.counts.review_required ?? 0)}
            />
            <DarkMetric
              label="Timing conflicts"
              value={String(dashboard.data?.counts.impossible ?? 0)}
              danger
            />
            <DarkMetric
              label="Past cases"
              value={String(dashboard.data?.counts.case_memory ?? 0)}
            />
          </div>
        </div>
      </header>

      <section className="grid overflow-hidden rounded-lg border border-border bg-card md:grid-cols-[1fr_auto]">
        <div className="flex items-start gap-4 p-5 md:p-6">
          <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--verified)]" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">Professional identity verified</h2>
              <span className="mono rounded-sm bg-[color:var(--verified)]/10 px-2 py-1 text-[8px] uppercase text-[color:var(--verified)]">
                {verification?.regulator_name} checked
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {verification?.registration_number} · {verification?.method?.replaceAll("_", " ")}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 border-t border-border md:border-s md:border-t-0">
          <IdentityFact
            label="Valid until"
            value={verification?.expires_at?.slice(0, 10) ?? "Not recorded"}
            icon={CalendarClock}
          />
          <IdentityFact
            label="Prescriber"
            value={verification?.prescribing_authority ? "Verified" : "Not claimed"}
            icon={FileSearch}
          />
        </div>
      </section>

      {dashboard.error && (
        <div className="flex flex-col gap-3 rounded-lg border border-destructive/20 bg-destructive/6 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-foreground">
              The live review queue did not load
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your professional session is still active. Check the connection and try again.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            onClick={() => void dashboard.refetch()}
          >
            Try again
          </Button>
        </div>
      )}

      <Tabs defaultValue="queue" className="space-y-5">
        <TabsList className="sticky top-20 z-30 grid h-auto w-full grid-cols-3 rounded-lg border border-border bg-card/95 p-1 shadow-sm backdrop-blur-xl">
          <PortalTab value="overview" icon={ListChecks} label="Overview" />
          <PortalTab value="queue" icon={Inbox} label="Review queue" />
          <PortalTab value="medicines" icon={Pill} label="Medicines" />
        </TabsList>

        <TabsContent value="overview" className="space-y-5">
          <PortalOverview
            assigned={dashboard.data?.queue.length ?? 0}
            caseMemory={dashboard.data?.counts.case_memory ?? 0}
            notificationReady={
              intelligence.data?.clinic_autopilot.notification_provider_configured ?? false
            }
            automation={automation.data}
          />
          <section className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
            <PortalCapability
              icon={Users}
              title="Assigned cases"
              body="Only consented or queue-assigned patients appear here."
            />
            <PortalCapability
              icon={ShieldAlert}
              title="Secure decisions"
              body="Every decision requires an assigned case and a verified pharmacist."
            />
            <PortalCapability
              icon={Building2}
              title="Pharmacy workspace"
              body="The review queue stays limited to the pharmacist's verified workplace."
            />
          </section>
        </TabsContent>

        <TabsContent value="queue" className="space-y-6">
          <LiveReviewInbox queue={dashboard.data?.queue ?? []} loading={dashboard.isPending} />
          <section className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="text-sm font-semibold text-primary">Demo triage</div>
                <h2 className="mt-1 text-xl font-semibold">Pre-Ramadan clinic simulation</h2>
              </div>
              <div className="text-sm text-muted-foreground">No real patient data</div>
            </div>
            <ClinicPanel
              notificationReady={
                intelligence.data?.clinic_autopilot.notification_provider_configured ?? false
              }
            />
          </section>
        </TabsContent>

        <TabsContent value="medicines">
          <PharmacistMedicineDesk />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function PortalTab({
  value,
  icon: Icon,
  label,
}: {
  value: string;
  icon: typeof Inbox;
  label: string;
}) {
  return (
    <TabsTrigger
      value={value}
      className="min-h-12 gap-2 rounded-md text-xs font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:text-sm"
    >
      <Icon className="h-4 w-4" />
      <span>{label}</span>
    </TabsTrigger>
  );
}

function PortalOverview({
  assigned,
  caseMemory,
  notificationReady,
  automation,
}: {
  assigned: number;
  caseMemory: number;
  notificationReady: boolean;
  automation?: AutomationStatus;
}) {
  const items = [
    {
      icon: Inbox,
      title: "Assigned reviews",
      value: String(assigned),
      body: assigned === 0 ? "No live cases are waiting." : "Prioritised by clinical urgency.",
      tone: "primary",
    },
    {
      icon: BrainCircuit,
      title: "CaseLens memory",
      value: String(caseMemory),
      body: "Relevant completed reviews available for comparison.",
      tone: "cyan",
    },
    {
      icon: Database,
      title: "Medicine evidence",
      value: "Live",
      body: "Exact-product catalogue and SmPC sections.",
      tone: "cyan",
    },
    {
      icon: notificationReady ? CheckCircle2 : Clock3,
      title: "n8n dispatch",
      value: notificationReady ? "Ready" : "Next",
      body: notificationReady
        ? "Queue delivery is connected."
        : "Clinical workflow is ready to connect.",
      tone: notificationReady ? "good" : "warn",
    },
  ];
  const automationLanes = [
    {
      icon: Inbox,
      title: "Patient handoffs",
      body: "Routes new referrals and completed-review notices without exposing a public case link.",
      ready: automation?.lifecycle_events_configured ?? notificationReady,
    },
    {
      icon: ListChecks,
      title: "Morning queue",
      body: "Dispatches the ranked clinic worklist so difficult cases reach the pharmacist first.",
      ready: automation?.clinic_queue_configured ?? notificationReady,
    },
    {
      icon: Building2,
      title: "Community pharmacy",
      body: "Sends only the patient-confirmed outreach draft to a pharmacy outside HILAL.",
      ready: automation?.external_pharmacy_configured ?? false,
    },
  ];
  return (
    <>
      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" aria-label="Portal readiness">
        {items.map(({ icon: Icon, title, value, body, tone }) => (
          <div key={title} className="instrument-panel rounded-lg p-5">
            <div className="flex items-start justify-between gap-3">
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-md ${tone === "good" ? "bg-verified/10 text-verified" : tone === "warn" ? "bg-warn/10 text-warn" : tone === "cyan" ? "bg-cyan/10 text-cyan" : "bg-primary/10 text-primary"}`}
              >
                <Icon className="h-5 w-5" />
              </span>
              <span className="text-xl font-bold text-foreground">{value}</span>
            </div>
            <h2 className="mt-4 text-base font-semibold">{title}</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{body}</p>
          </div>
        ))}
      </section>

      <section
        className="overflow-hidden rounded-lg border border-border bg-card"
        aria-label="n8n automation operations"
      >
        <div className="flex flex-col gap-3 border-b border-border bg-glass-deep px-5 py-5 text-foreground sm:flex-row sm:items-center sm:justify-between md:px-6">
          <div>
            <div className="mono text-[9px] uppercase text-cyan">Connected workflows</div>
            <h2 className="mt-1 text-lg font-semibold">Automated notifications</h2>
          </div>
          <span className="inline-flex w-fit items-center gap-2 rounded-md bg-wash px-3 py-2 text-xs font-semibold text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-cyan" /> Notification only
          </span>
        </div>
        <div className="grid divide-y divide-border md:grid-cols-3 md:divide-x md:divide-y-0">
          {automationLanes.map(({ icon: Icon, title, body, ready }) => (
            <div key={title} className="p-5 md:p-6">
              <div className="flex items-center justify-between gap-3">
                <Icon className="h-5 w-5 text-primary" />
                <span
                  className={`mono rounded-sm px-2 py-1 text-[8px] uppercase ${ready ? "bg-verified/10 text-verified" : "bg-warn/10 text-warn"}`}
                >
                  {ready ? "Connected" : "Setup needed"}
                </span>
              </div>
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
        <p className="border-t border-border bg-secondary/35 px-5 py-4 text-sm leading-6 text-muted-foreground md:px-6">
          Automation can route notifications and retry delivery. Clinical decisions always remain
          with the verified pharmacist.
        </p>
      </section>
    </>
  );
}

function LiveReviewInbox({
  queue,
  loading,
}: {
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
  loading: boolean;
}) {
  return (
    <section className="instrument-panel overflow-hidden rounded-lg">
      <div className="flex items-center justify-between gap-4 border-b border-border bg-secondary/40 px-5 py-4 md:px-6">
        <div>
          <div className="text-sm font-semibold text-primary">Live inbox</div>
          <h2 className="mt-1 text-xl font-semibold">Assigned patient reviews</h2>
        </div>
        <span className="flex h-9 min-w-9 items-center justify-center rounded-md bg-primary px-3 text-sm font-bold text-primary-foreground">
          {queue.length}
        </span>
      </div>
      {loading ? (
        <div className="flex min-h-40 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading assigned reviews
        </div>
      ) : queue.length === 0 ? (
        <div className="flex min-h-44 flex-col items-center justify-center px-5 text-center">
          <CheckCircle2 className="h-8 w-8 text-verified" />
          <h3 className="mt-3 text-base font-semibold">No assigned reviews are waiting</h3>
          <p className="mt-1 max-w-md text-sm leading-6 text-muted-foreground">
            New referrals will appear here after the patient sends a fasting-plan review.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-border">
          {queue.map((item) => (
            <article
              key={item.case_id}
              className="grid gap-4 px-5 py-4 sm:grid-cols-[1fr_auto] sm:items-center md:px-6"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold">
                    {item.case_label || `Case ${item.case_id}`}
                  </h3>
                  <span className="rounded-full bg-warn/10 px-2 py-1 text-xs font-semibold text-warn">
                    {plainPortalStatus(item.fit_status)}
                  </span>
                  {item.similar_case_count > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-cyan/10 px-2 py-1 text-xs font-semibold text-cyan">
                      <BrainCircuit className="h-3.5 w-3.5" /> {item.similar_case_count} similar
                    </span>
                  )}
                </div>
                {item.demo_story && (
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-foreground/75">
                    {item.demo_story}
                  </p>
                )}
                <p className="mt-2 text-sm text-muted-foreground">
                  {item.medication_count} {item.medication_count === 1 ? "medicine" : "medicines"}
                  {item.opened_at ? " · opened by a pharmacist" : " · waiting to be opened"}
                  {item.message_count
                    ? ` · ${item.message_count} ${item.message_count === 1 ? "message" : "messages"}`
                    : ""}
                  {item.expires_at ? ` · expires ${item.expires_at.slice(0, 10)}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <ShieldCheck className="h-4 w-4 text-primary" /> {item.status_label}
                </span>
                <Button asChild size="sm">
                  <Link
                    to="/review/$token"
                    params={{ token: item.review_url.split("/").at(-1) ?? "" }}
                  >
                    Open review <ArrowRight />
                  </Link>
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function PharmacistMedicineDesk() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selected, setSelected] = useState<MedicineSearchResult | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const search = useQuery({
    queryKey: ["pharmacist-medicine-search", debouncedQuery],
    queryFn: () => api.searchMedicines(debouncedQuery),
    enabled: debouncedQuery.length >= 2,
    retry: false,
  });
  const clinical = useQuery({
    queryKey: ["pharmacist-clinical", selected?.id],
    queryFn: () => api.clinical(selected!.id),
    enabled: Boolean(selected),
    retry: false,
  });
  const source = clinical.data?.sections.find((section) => section.source)?.source;

  const copyReference = async () => {
    if (!selected) return;
    const text = [
      selected.display_name,
      selected.route,
      selected.form,
      selected.strengths?.join(", "),
      source ? `${source.title} (${source.section})` : null,
      source?.url,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(text);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1600);
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <section className="instrument-panel overflow-hidden rounded-lg">
      <div className="border-b border-border bg-glass-deep px-5 py-6 text-foreground md:px-6">
        <div className="flex items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-cyan text-ink">
            <BookOpenCheck className="h-5 w-5" />
          </span>
          <div>
            <div className="text-sm font-semibold text-cyan">Medicine evidence desk</div>
            <h2 className="mt-1 text-2xl font-semibold">Search an exact product</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Open source-linked product information while reviewing a patient case.
            </p>
          </div>
        </div>
      </div>

      <div className="grid min-h-[32rem] lg:grid-cols-[0.85fr_1.15fr]">
        <div className="border-b border-border p-5 lg:border-b-0 lg:border-e md:p-6">
          <Label htmlFor="pharmacist-medicine-search" className="text-sm font-semibold">
            Medicine name, strength or product
          </Label>
          <div className="relative mt-2">
            <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="pharmacist-medicine-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="e.g. metformin 500 mg"
              className="h-12 ps-10 text-base"
            />
          </div>

          <div className="mt-4 space-y-2">
            {search.isFetching && (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Searching the medicine catalogue
              </div>
            )}
            {search.error && (
              <div className="rounded-md border border-destructive/20 bg-destructive/6 p-3">
                <p className="text-sm font-semibold text-foreground">
                  Search is temporarily unavailable
                </p>
                <button
                  type="button"
                  className="mt-2 text-sm font-semibold text-primary underline-offset-4 hover:underline"
                  onClick={() => void search.refetch()}
                >
                  Try again
                </button>
              </div>
            )}
            {!search.isFetching &&
              debouncedQuery.length >= 2 &&
              search.data?.results.length === 0 && (
                <p className="py-6 text-sm text-muted-foreground">
                  No exact product matches found.
                </p>
              )}
            {search.data?.results.map((medicine) => (
              <button
                key={medicine.id}
                type="button"
                onClick={() => setSelected(medicine)}
                className={`w-full rounded-lg border p-4 text-start transition-colors ${selected?.id === medicine.id ? "border-primary bg-primary/6" : "border-border bg-card hover:border-primary/30 hover:bg-accent/30"}`}
              >
                <span className="block text-sm font-semibold leading-6">
                  {medicine.display_name}
                </span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                  {[medicine.route, medicine.form, medicine.strengths?.join(" / ")]
                    .filter(Boolean)
                    .join(" · ") || "Exact product record"}
                </span>
                <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                  Open evidence <ArrowRight className="h-3 w-3" />
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="min-w-0 p-5 md:p-6">
          {!selected ? (
            <div className="flex min-h-80 flex-col items-center justify-center text-center">
              <FileSearch className="h-8 w-8 text-primary/45" />
              <h3 className="mt-3 text-base font-semibold">Select an exact medicine product</h3>
              <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
                Its available SmPC sections and source document will appear here.
              </p>
            </div>
          ) : clinical.isFetching ? (
            <div className="flex min-h-80 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading product evidence
            </div>
          ) : clinical.error ? (
            <div className="rounded-md border border-destructive/20 bg-destructive/6 p-4">
              <p className="text-sm font-semibold text-foreground">Product evidence did not load</p>
              <p className="mt-1 text-sm text-muted-foreground">
                The selected medicine is unchanged. Try loading its source information again.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => void clinical.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : clinical.data ? (
            <div>
              <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-xl font-semibold leading-7">{clinical.data.display_name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {clinical.data.available_sections} of {clinical.data.total_sections} clinical
                    sections available
                  </p>
                </div>
                <div className="sm:text-end">
                  <Button type="button" variant="outline" onClick={() => void copyReference()}>
                    {copyState === "copied" ? <Check /> : <Copy />}
                    {copyState === "copied" ? "Copied" : "Copy reference"}
                  </Button>
                  {copyState === "failed" && (
                    <p className="mt-2 max-w-48 text-xs leading-5 text-destructive">
                      Copy was blocked. The reference remains visible below.
                    </p>
                  )}
                </div>
              </div>

              <Accordion type="multiple" className="mt-2 w-full">
                {clinical.data.sections.map((section) => (
                  <AccordionItem key={section.id} value={section.id}>
                    <AccordionTrigger className="text-start text-sm font-semibold">
                      <span>
                        {section.title}
                        {section.smpc_section ? (
                          <span className="ms-2 text-xs font-normal text-muted-foreground">
                            Section {section.smpc_section}
                          </span>
                        ) : null}
                      </span>
                    </AccordionTrigger>
                    <AccordionContent>
                      {section.available && section.items.length > 0 ? (
                        <ul className="space-y-2 text-sm leading-6">
                          {section.items.map((item, index) => (
                            <li key={index} className="border-s-2 border-cyan/40 ps-3">
                              {item}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          {section.unavailable_reason ||
                            "No source-linked text is available for this section."}
                        </p>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>

              {source && (
                <a
                  href={source.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  <ExternalLink className="h-4 w-4" /> Open official source
                </a>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function plainPortalStatus(value: string) {
  if (value === "FITS") return "Times fit";
  if (value === "TIGHT") return "Timing review";
  if (value === "IMPOSSIBLE") return "Prescriber review";
  return "Review assigned";
}

function DarkMetric({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div className="flex min-h-24 flex-col justify-center px-5 text-center">
      <div className="mono text-[8px] uppercase text-muted-foreground">{label}</div>
      <div className={`mono mt-2 text-2xl font-bold ${danger ? "text-destructive" : "text-cyan"}`}>
        {value}
      </div>
    </div>
  );
}

function IdentityFact({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: typeof Clock3;
}) {
  return (
    <div className="min-w-32 p-4">
      <Icon className="h-4 w-4 text-primary" />
      <div className="mono mt-3 text-[8px] uppercase text-muted-foreground">{label}</div>
      <div className="mt-1 text-xs font-medium">{value}</div>
    </div>
  );
}

function PortalCapability({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof Users;
  title: string;
  body: string;
}) {
  return (
    <div className="bg-card p-5">
      <Icon className="h-5 w-5 text-primary" />
      <h3 className="mt-3 text-sm font-semibold">{title}</h3>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">{body}</p>
    </div>
  );
}
