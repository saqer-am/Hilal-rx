import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import {
  BadgeCheck,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock3,
  FileSearch,
  Loader2,
  LockKeyhole,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";

import { api } from "@/lib/api";
import { useAuth } from "@/auth-store";
import { ClinicPanel } from "@/routes/intelligence";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
        <Link to="/login">Sign in as a pharmacist</Link>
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
  const verification = dashboard.data?.pharmacist.pharmacist_verification;

  return (
    <div className="page-enter space-y-6">
      <header className="overflow-hidden rounded-lg bg-ink text-white">
        <div className="grid lg:grid-cols-[1.3fr_0.7fr]">
          <div className="border-b border-white/10 p-6 lg:border-b-0 lg:border-e lg:p-8">
            <div className="mono flex items-center gap-2 text-[9px] uppercase text-cyan">
              <span className="h-px w-7 bg-cyan" /> Pharmacist operations
            </div>
            <div className="mt-4 flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-cyan text-ink">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <div>
                <h1 className="text-2xl font-bold sm:text-3xl">
                  {dashboard.data?.pharmacist.legal_name ?? "Verified pharmacist"}
                </h1>
                <p className="mt-1 text-sm text-white/55">Pre-Ramadan clinical operations centre</p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 divide-x divide-white/10">
            <DarkMetric
              label="Morning queue"
              value={String(dashboard.data?.counts.review_required ?? 0)}
            />
            <DarkMetric
              label="Impossible"
              value={String(dashboard.data?.counts.impossible ?? 0)}
              danger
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
        <p className="border-s-2 border-destructive ps-3 text-sm text-destructive">
          {dashboard.error.message}
        </p>
      )}

      <section className="space-y-3">
        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="mono text-[9px] uppercase text-primary">Clinic Autopilot</div>
            <h2 className="mt-1 text-xl font-semibold">Pre-Ramadan work queue</h2>
          </div>
          <div className="mono hidden text-[9px] uppercase text-muted-foreground sm:block">
            Verified portal only
          </div>
        </div>
        <ClinicPanel
          notificationReady={
            intelligence.data?.clinic_autopilot.notification_provider_configured ?? false
          }
        />
      </section>

      <section className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
        <PortalCapability
          icon={Users}
          title="Assigned cases"
          body="Only consented or queue-assigned patients appear here."
        />
        <PortalCapability
          icon={ShieldAlert}
          title="Decision authority"
          body="Case token plus active pharmacist identity are both required."
        />
        <PortalCapability
          icon={Building2}
          title="Organisation boundary"
          body="Queues are scoped to the pharmacist's verified workplace."
        />
      </section>
    </div>
  );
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
      <div className="mono text-[8px] uppercase text-white/40">{label}</div>
      <div className={`mono mt-2 text-2xl font-bold ${danger ? "text-red-300" : "text-cyan"}`}>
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
