import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Check,
  ClipboardCopy,
  ExternalLink,
  FileCheck2,
  Loader2,
  LogIn,
  Mail,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { useAuth } from "@/auth-store";
import { api, type CaseRequest, type NearbyPharmacy } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function PharmacyHandoff({
  body,
  selectedPharmacy,
}: {
  body: CaseRequest;
  selectedPharmacy?: NearbyPharmacy | null;
}) {
  const user = useAuth((state) => state.user);
  const [pharmacyName, setPharmacyName] = useState("");
  const [pharmacyEmail, setPharmacyEmail] = useState("");
  const [callbackDetail, setCallbackDetail] = useState(user?.email ?? "");
  const [patientNote, setPatientNote] = useState("");
  const [consented, setConsented] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmedForDelivery, setConfirmedForDelivery] = useState(false);

  useEffect(() => {
    if (!selectedPharmacy) return;
    setPharmacyName(selectedPharmacy.name);
    setPharmacyEmail(selectedPharmacy.email ?? "");
  }, [selectedPharmacy]);

  const draft = useMutation({
    mutationFn: () =>
      api.pharmacyOutreachDraft({
        ...body,
        pharmacy_name: pharmacyName.trim(),
        pharmacy_email: pharmacyEmail.trim(),
        callback_detail: callbackDetail.trim(),
        patient_note: patientNote.trim(),
        consent_to_share: consented,
      }),
    onSuccess: () => {
      setCopied(false);
      setConfirmedForDelivery(false);
    },
  });

  const delivery = useMutation({
    mutationFn: () => api.pharmacyOutreachSend(draft.data!.handoff_id),
  });

  const copyDraft = async () => {
    if (!draft.data) return;
    await navigator.clipboard.writeText(
      `To: ${draft.data.recipient}\nSubject: ${draft.data.subject}\n\n${draft.data.body}`,
    );
    setCopied(true);
  };

  const mailto = draft.data
    ? `mailto:${encodeURIComponent(draft.data.recipient)}?subject=${encodeURIComponent(
        draft.data.subject,
      )}&body=${encodeURIComponent(draft.data.body)}`
    : "";

  return (
    <section
      id="pharmacy-connect"
      className="instrument-panel scroll-mt-24 overflow-hidden rounded-lg bg-card"
    >
      <div className="grid gap-5 border-b border-border bg-primary px-5 py-5 text-primary-foreground md:grid-cols-[1fr_auto] md:items-center md:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-white/12">
            <Mail className="h-5 w-5" />
          </span>
          <div>
            <div className="mono text-[9px] uppercase text-primary-foreground/65">
              Pharmacy Connect
            </div>
            <h2 className="mt-1 text-xl font-semibold">Your pharmacy does not need HILAL</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-primary-foreground/75">
              Prepare a standalone pharmacist review request from this fasting check. You stay in
              control of what is shared and when it is sent.
            </p>
          </div>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-md border border-white/20 bg-white/8 px-3 py-2 text-xs font-semibold">
          <ShieldCheck className="h-4 w-4" /> Patient-controlled
        </span>
      </div>

      {!user ? (
        <div className="grid gap-5 px-5 py-6 md:grid-cols-[1fr_auto] md:items-center md:px-6">
          <div>
            <h3 className="text-base font-semibold">Sign in only when you are ready to share</h3>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              Your fasting check remains available without an account. Sign-in identifies the sender
              and protects the handoff audit trail.
            </p>
          </div>
          <Button asChild>
            <Link to="/login" search={{ next: "/result", intent: "refer" }}>
              <LogIn /> Sign in to prepare email
            </Link>
          </Button>
        </div>
      ) : !draft.data ? (
        <form
          className="space-y-5 px-5 py-6 md:px-6"
          onSubmit={(event) => {
            event.preventDefault();
            draft.mutate();
          }}
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Pharmacy name" htmlFor="outreach-pharmacy-name">
              <Input
                id="outreach-pharmacy-name"
                value={pharmacyName}
                onChange={(event) => setPharmacyName(event.target.value)}
                placeholder="Your usual or selected pharmacy"
                required
              />
            </Field>
            <Field label="Pharmacy email" htmlFor="outreach-pharmacy-email">
              <Input
                id="outreach-pharmacy-email"
                type="email"
                value={pharmacyEmail}
                onChange={(event) => setPharmacyEmail(event.target.value)}
                placeholder="pharmacy@example.com"
                required
              />
            </Field>
          </div>
          <Field label="How should they reply? (optional)" htmlFor="outreach-callback">
            <Input
              id="outreach-callback"
              value={callbackDetail}
              onChange={(event) => setCallbackDetail(event.target.value)}
              placeholder="Your email or phone number"
            />
          </Field>
          <Field label="Anything the pharmacist should know? (optional)" htmlFor="outreach-note">
            <Textarea
              id="outreach-note"
              value={patientNote}
              onChange={(event) => setPatientNote(event.target.value)}
              placeholder="For example: I usually eat suhoor at 04:45."
              className="min-h-24"
              maxLength={500}
            />
          </Field>
          <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-muted/30 p-4 text-sm leading-6">
            <input
              type="checkbox"
              checked={consented}
              onChange={(event) => setConsented(event.target.checked)}
              className="mt-1 h-4 w-4 accent-[color:var(--primary)]"
            />
            <span>
              I agree to include my display name, medicine names, fasting window, arithmetic result,
              and anything I typed above in this email draft.
            </span>
          </label>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex max-w-xl items-start gap-2 text-xs leading-5 text-muted-foreground">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              HILAL uses a bounded template, not generative AI. It cannot invent a diagnosis,
              medicine, dose, or recommendation.
            </p>
            <Button
              type="submit"
              className="h-11 sm:shrink-0"
              disabled={draft.isPending || !consented}
            >
              <FileCheck2 /> {draft.isPending ? "Preparing draft" : "Prepare review email"}
            </Button>
          </div>
          {draft.error && (
            <p className="rounded-md border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
              {(draft.error as Error).message}
            </p>
          )}
        </form>
      ) : (
        <div className="space-y-5 px-5 py-6 md:px-6">
          <div className="grid gap-4 border-b border-border pb-5 sm:grid-cols-3">
            <SummaryFact label="Recipient" value={draft.data.recipient} />
            <SummaryFact label="Result included" value={friendlyFit(draft.data.fit_status)} />
            <SummaryFact
              label="Delivery"
              value={delivery.data ? "Sent to pharmacy" : "Not sent yet"}
            />
          </div>
          <div className="overflow-hidden rounded-md border border-border bg-background">
            <div className="border-b border-border bg-muted/35 px-4 py-3">
              <div className="mono text-[9px] uppercase text-muted-foreground">Subject</div>
              <p className="mt-1 text-sm font-semibold">{draft.data.subject}</p>
            </div>
            <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap break-words p-4 font-sans text-sm leading-6 text-foreground">
              {draft.data.body}
            </pre>
          </div>
          <div className="grid gap-3 rounded-md border border-[color:var(--verified)]/25 bg-[color:var(--verified)]/5 p-4 md:grid-cols-[auto_1fr] md:items-start">
            <ShieldCheck className="h-5 w-5 text-[color:var(--verified)]" />
            <div>
              <h3 className="text-sm font-semibold">Privacy-minimal by construction</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                No diagnosis, full medical record, password, or HILAL review token is included. The
                {delivery.data
                  ? " The reviewed email was sent through the configured n8n workflow."
                  : " The email has not been sent."}
              </p>
            </div>
          </div>
          {draft.data.automation.n8n_provider_configured && !delivery.data && (
            <div className="space-y-3 rounded-md border border-cyan/30 bg-cyan/5 p-4">
              <label className="flex cursor-pointer items-start gap-3 text-sm leading-6">
                <input
                  type="checkbox"
                  checked={confirmedForDelivery}
                  onChange={(event) => setConfirmedForDelivery(event.target.checked)}
                  className="mt-1 h-4 w-4 accent-[color:var(--cyan)]"
                />
                <span>
                  I reviewed the recipient, subject and complete message above. Send this exact
                  version to the pharmacy now.
                </span>
              </label>
              <Button
                type="button"
                disabled={!confirmedForDelivery || delivery.isPending}
                onClick={() => delivery.mutate()}
              >
                {delivery.isPending ? <Loader2 className="animate-spin" /> : <Send />}
                {delivery.isPending ? "Sending through n8n" : "Confirm and send to pharmacy"}
              </Button>
              {delivery.error && (
                <p className="text-sm text-destructive">{(delivery.error as Error).message}</p>
              )}
            </div>
          )}
          {delivery.data && (
            <div className="flex items-start gap-3 rounded-md border border-[color:var(--verified)]/30 bg-[color:var(--verified)]/8 p-4">
              <Check className="mt-0.5 h-5 w-5 text-[color:var(--verified)]" />
              <div>
                <h3 className="font-semibold">Delivered to the pharmacy</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Sent at {new Date(delivery.data.sent_at).toLocaleString()}. The delivery receipt
                  is recorded in the HILAL audit trail.
                </p>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {!delivery.data ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  draft.reset();
                  delivery.reset();
                  setCopied(false);
                  setConfirmedForDelivery(false);
                }}
              >
                Edit details
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">Sent content is locked.</span>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={() => void copyDraft()}>
                {copied ? <Check /> : <ClipboardCopy />}
                {copied ? "Copied" : "Copy email"}
              </Button>
              <Button asChild>
                <a href={mailto}>
                  <Send /> Open email app <ExternalLink />
                </a>
              </Button>
            </div>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {draft.data.automation.n8n_provider_configured
              ? "n8n can deliver this exact reviewed draft only after the confirmation above. It cannot alter the content or decide the case."
              : "Direct automation is not configured on this server. Copy the email or open it in your email app instead."}
          </p>
        </div>
      )}
    </section>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={htmlFor} className="text-sm font-semibold">
        {label}
      </label>
      {children}
    </div>
  );
}

function SummaryFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="mono text-[9px] uppercase text-muted-foreground">{label}</div>
      <div className="mt-1 break-words text-sm font-semibold">{value}</div>
    </div>
  );
}

function friendlyFit(status: "FITS" | "TIGHT" | "IMPOSSIBLE") {
  if (status === "FITS") return "Fits the window";
  if (status === "TIGHT") return "Pharmacist review flag";
  return "No valid timetable";
}
