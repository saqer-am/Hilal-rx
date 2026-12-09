import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Loader2,
  LockKeyhole,
  Stethoscope,
  UserRound,
} from "lucide-react";

import { api, type AuthSession } from "@/lib/api";
import { useAuth } from "@/auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>) => ({
    next: search.next === "/result" ? ("/result" as const) : undefined,
    intent: search.intent === "refer" ? ("refer" as const) : undefined,
  }),
  head: () => ({ meta: [{ title: "Sign in - HILAL Rx" }] }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const setSession = useAuth((state) => state.setSession);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [legalName, setLegalName] = useState("");
  const [role, setRole] = useState<"PATIENT" | "PHARMACIST">("PATIENT");
  const capabilities = useQuery({
    queryKey: ["auth-capabilities"],
    queryFn: api.authCapabilities,
    staleTime: 60_000,
    retry: false,
  });
  const demoAvailable = capabilities.data?.demo_auth_enabled === true;
  const checkingDemo = capabilities.isPending;

  const enter = (session: AuthSession) => {
    setSession(session);
    if (session.user.role === "PHARMACIST") {
      void navigate({ to: "/pharmacist" });
      return;
    }
    void navigate({ to: search.next === "/result" ? "/result" : "/" });
  };

  const continueWithoutAccount = () =>
    void navigate({ to: search.next === "/result" ? "/result" : "/" });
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
  const scrollToAccountAccess = () =>
    document.getElementById("account-access")?.scrollIntoView({ behavior: "smooth" });

  return (
    <div className="page-enter space-y-8">
      <header className="border-b border-border pb-7">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Welcome to HILAL Rx</h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
          Continue without an account to check a fasting plan, or sign in to manage pharmacy reviews
          and saved handoffs.
        </p>
      </header>

      <section className="grid overflow-hidden rounded-lg border border-border bg-card shadow-sm md:grid-cols-2">
        <div className="border-b border-border p-6 md:border-b-0 md:border-e md:p-8">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
            <UserRound className="h-5 w-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Continue as a patient</h2>
          <div className="mt-3 inline-flex items-center gap-2 rounded-md bg-verified/10 px-2.5 py-1 text-[11px] font-semibold text-verified">
            <CheckCircle2 className="h-3.5 w-3.5" /> No account needed
          </div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Add your prescribed medicines and check the full fasting period. Sign in only when you
            want to send a case to a pharmacist or keep it for later.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button onClick={continueWithoutAccount}>
              Start my fasting plan <ArrowRight className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              disabled={checkingDemo || !demoAvailable || demo.isPending}
              onClick={() => demo.mutate("PATIENT")}
            >
              {(checkingDemo || demo.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}
              Patient demo
            </Button>
            <Button variant="ghost" onClick={scrollToAccountAccess}>
              Sign in
            </Button>
          </div>
          {!checkingDemo && !demoAvailable && (
            <p className="mt-3 text-xs text-muted-foreground">
              Demo access is currently off on this server. The patient workspace remains available
              without an account.
            </p>
          )}
        </div>
        <div className="bg-glass-deep p-6 text-foreground md:p-8">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-wash text-cyan">
            <Stethoscope className="h-5 w-5" />
          </div>
          <h2 className="mt-5 text-xl font-semibold">Open the pharmacist portal</h2>
          <div className="mt-3 inline-flex items-center gap-2 rounded-md bg-wash px-2.5 py-1 text-[11px] font-semibold text-cyan">
            <BadgeCheck className="h-3.5 w-3.5" /> Professional account
          </div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Review assigned cases, message patients and record a decision with a complete audit
            trail. Professional access requires verification.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button
              className="bg-cyan text-ink hover:bg-cyan/90"
              disabled={checkingDemo || !demoAvailable || demo.isPending}
              onClick={() => demo.mutate("PHARMACIST")}
            >
              {(checkingDemo || demo.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}
              Open pharmacist demo <ArrowRight className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              className="text-foreground hover:bg-wash hover:text-foreground"
              onClick={scrollToAccountAccess}
            >
              Sign in
            </Button>
          </div>
          {!checkingDemo && !demoAvailable && (
            <p className="mt-3 text-xs text-muted-foreground">
              The pharmacist demo is currently unavailable on this server.
            </p>
          )}
        </div>
      </section>

      <section id="account-access" className="mx-auto w-full max-w-xl scroll-mt-24">
        {search.intent === "refer" && (
          <div className="mb-5 rounded-md border border-primary/20 bg-primary/7 p-4">
            <div className="text-sm font-semibold text-primary">Sign in to share this case</div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Your fasting calculation did not require an account. Signing in now attaches a sender
              identity to the pharmacist handoff, then returns you to the result.
            </p>
          </div>
        )}
        <div className="mb-4 text-center">
          <h2 className="text-lg font-semibold">Sign in or create an account</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Patient accounts save pharmacy handoffs. Pharmacist accounts require professional
            verification.
          </p>
        </div>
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
              showPasswordHint={false}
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
              showPasswordHint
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
            {accountErrorMessage(error)}
          </p>
        )}
      </section>
    </div>
  );
}

function accountErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("demo authentication is disabled")) {
    return "Demo access is not enabled on this server. Use pharmacist sign-in instead.";
  }
  if (message.startsWith("401")) return "The email or password is incorrect.";
  if (message.startsWith("422")) {
    return "Check the account details. Passwords must contain at least 10 characters.";
  }
  return "Account access could not be completed. Check the connection and try again.";
}

function AccountFields({
  email,
  password,
  onEmail,
  onPassword,
  showPasswordHint,
}: {
  email: string;
  password: string;
  onEmail: (value: string) => void;
  onPassword: (value: string) => void;
  showPasswordHint: boolean;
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
        {showPasswordHint && (
          <p className="text-xs text-muted-foreground">Use at least 10 characters.</p>
        )}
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
