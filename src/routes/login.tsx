import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ArrowRight, BadgeCheck, Building2, Loader2, LockKeyhole, UserRound } from "lucide-react";

import { api, type AuthSession } from "@/lib/api";
import { useAuth } from "@/auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in - HILAL Rx" }] }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuth((state) => state.setSession);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [legalName, setLegalName] = useState("");
  const [role, setRole] = useState<"PATIENT" | "PHARMACIST">("PATIENT");

  const enter = (session: AuthSession) => {
    setSession(session);
    void navigate({ to: session.user.role === "PHARMACIST" ? "/pharmacist" : "/" });
  };
  const login = useMutation({ mutationFn: () => api.login(email, password), onSuccess: enter });
  const register = useMutation({
    mutationFn: () => api.register({ email, password, role, legal_name: legalName }),
    onSuccess: enter,
  });
  const demo = useMutation({
    mutationFn: (demoRole: "PATIENT" | "PHARMACIST") => api.demoSession(demoRole),
    onSuccess: enter,
  });
  const error = login.error || register.error || demo.error;

  return (
    <div className="page-enter space-y-7">
      <header className="grid gap-6 border-b border-border pb-8 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <div className="mono flex items-center gap-2 text-[9px] uppercase text-primary">
            <span className="h-px w-7 bg-primary" /> Identity gateway
          </div>
          <h1 className="mt-4 text-3xl font-bold sm:text-4xl">One system. Separate authority.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
            Patients manage only their own fasting plan. Pharmacist tools unlock only after a
            regulator-register and workplace identity check.
          </p>
        </div>
        <div className="mono flex items-center gap-2 text-[10px] uppercase text-muted-foreground">
          <LockKeyhole className="h-4 w-4 text-primary" /> Server-enforced roles
        </div>
      </header>

      <section className="grid overflow-hidden rounded-lg border border-border bg-card md:grid-cols-2">
        <div className="border-b border-border p-6 md:border-b-0 md:border-e md:p-8">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
            <UserRound className="h-5 w-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Patient workspace</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Calibrate the fast, mirror the prescription, inspect monthly feasibility and share a
            difficult case with a pharmacist.
          </p>
          <Button className="mt-6" variant="outline" onClick={() => demo.mutate("PATIENT")}>
            Try patient demo <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="bg-ink p-6 text-white md:p-8">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-white/10 text-cyan">
            <BadgeCheck className="h-5 w-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Pharmacist portal</h2>
          <p className="mt-2 text-sm leading-6 text-white/60">
            Review queues, Clinic Autopilot and decision tools. The demo identity is visibly
            synthetic and carries no prescriber authority.
          </p>
          <Button
            className="mt-6 bg-cyan text-ink hover:bg-cyan/90"
            onClick={() => demo.mutate("PHARMACIST")}
          >
            Open verified demo <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </section>

      <section className="mx-auto w-full max-w-xl">
        <Tabs defaultValue="sign-in">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="sign-in">Sign in</TabsTrigger>
            <TabsTrigger value="create">Create account</TabsTrigger>
          </TabsList>
          <TabsContent value="sign-in" className="mt-5 space-y-4">
            <AccountFields
              email={email}
              password={password}
              onEmail={setEmail}
              onPassword={setPassword}
            />
            <Button className="w-full" disabled={login.isPending} onClick={() => login.mutate()}>
              {login.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Sign in
            </Button>
          </TabsContent>
          <TabsContent value="create" className="mt-5 space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <RoleButton active={role === "PATIENT"} onClick={() => setRole("PATIENT")}>
                <UserRound className="h-4 w-4" /> Patient
              </RoleButton>
              <RoleButton active={role === "PHARMACIST"} onClick={() => setRole("PHARMACIST")}>
                <Building2 className="h-4 w-4" /> Pharmacist
              </RoleButton>
            </div>
            {role === "PHARMACIST" && (
              <div className="space-y-1.5">
                <Label htmlFor="legal-name">Legal name</Label>
                <Input
                  id="legal-name"
                  value={legalName}
                  onChange={(event) => setLegalName(event.target.value)}
                  placeholder="As shown on the professional register"
                />
              </div>
            )}
            <AccountFields
              email={email}
              password={password}
              onEmail={setEmail}
              onPassword={setPassword}
            />
            <Button
              className="w-full"
              disabled={register.isPending}
              onClick={() => register.mutate()}
            >
              {register.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Create account
            </Button>
          </TabsContent>
        </Tabs>
        {error && (
          <p className="mt-4 border-s-2 border-destructive ps-3 text-sm text-destructive">
            {error instanceof Error ? error.message : "The request could not be completed."}
          </p>
        )}
      </section>
    </div>
  );
}

function AccountFields({
  email,
  password,
  onEmail,
  onPassword,
}: {
  email: string;
  password: string;
  onEmail: (value: string) => void;
  onPassword: (value: string) => void;
}) {
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="account-email">Email</Label>
        <Input
          id="account-email"
          type="email"
          value={email}
          onChange={(event) => onEmail(event.target.value)}
          autoComplete="email"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="account-password">Password</Label>
        <Input
          id="account-password"
          type="password"
          value={password}
          onChange={(event) => onPassword(event.target.value)}
          autoComplete="current-password"
        />
        <p className="text-xs text-muted-foreground">At least 10 characters.</p>
      </div>
    </>
  );
}

function RoleButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-11 items-center justify-center gap-2 rounded-md border text-sm font-medium ${active ? "border-primary bg-primary/8 text-primary" : "border-border text-muted-foreground"}`}
    >
      {children}
    </button>
  );
}
