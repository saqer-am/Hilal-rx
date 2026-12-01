import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  LifeBuoy,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Clock3,
  Loader2,
  MessageSquareText,
  Pencil,
  Plane,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";

import { api, type ClinicPatientBody, type ClinicQueueItem, type MirrorManifest } from "@/lib/api";
import { useAuth } from "@/auth-store";
import { useApp } from "@/store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { JourneyTwinPanel, LiveRescuePanel } from "@/components/intelligence/advanced-panels";
import { NearbyPharmacies } from "@/components/NearbyPharmacies";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/intelligence")({
  head: () => ({
    meta: [
      { title: "Help now - HILAL Rx" },
      {
        name: "description",
        content: "Read a prescription, check a changed dose time, or audit a travel interval.",
      },
    ],
  }),
  component: IntelligenceWorkspace,
});

const demoPrescription = `Metformin 500 mg twice daily with food
Atorvastatin 20 mg once daily
Cefalexin 500 mg three times daily`;

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function Stat({ label, value, tone = "default" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0 border-s border-border ps-3 first:border-s-0 first:ps-0">
      <div className="mono text-[9px] uppercase text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-1 truncate text-sm font-semibold sm:text-base",
          tone === "good" && "text-[color:var(--verified)]",
          tone === "warn" && "text-[color:var(--warn)]",
          tone === "bad" && "text-destructive",
        )}
      >
        {value}
      </div>
    </div>
  );
}

function IntelligenceWorkspace() {
  const status = useQuery({ queryKey: ["intelligence-status"], queryFn: api.intelligenceStatus });

  return (
    <div className="intelligence-workspace page-enter min-w-0 space-y-6 overflow-hidden">
      <header className="instrument-panel overflow-hidden rounded-lg !bg-ink text-primary-foreground">
        <div className="relative overflow-hidden px-6 py-7 md:px-8 md:py-8">
          <div className="absolute end-6 top-6 grid grid-cols-3 gap-1 opacity-25" aria-hidden>
            {Array.from({ length: 9 }).map((_, index) => (
              <span key={index} className="h-1.5 w-1.5 rounded-full bg-cyan" />
            ))}
          </div>
          <div className="mono flex items-center gap-2 text-[9px] uppercase text-cyan">
            <span className="h-px w-7 bg-cyan" /> Patient support
          </div>
          <div className="mt-4 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/10 text-cyan">
              <LifeBuoy className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-white md:text-3xl">Help when plans change</h1>
              <p className="mt-1 text-sm text-primary-foreground/60">
                Read a prescription, check a delayed dose, or prepare for travel
              </p>
            </div>
          </div>
        </div>
      </header>

      <PatientCaseCentre />

      <Tabs defaultValue="mirror" className="space-y-5">
        <TabsList className="instrument-panel grid h-auto w-full min-w-0 grid-cols-3 overflow-hidden rounded-lg bg-card p-1.5">
          <TabsTrigger value="mirror" className="min-h-12 min-w-0 gap-1 px-1 sm:gap-2">
            <ScanLine className="h-4 w-4" />
            <span className="hidden sm:inline">Read prescription</span>
            <span className="sm:hidden">Read</span>
          </TabsTrigger>
          <TabsTrigger value="rescue" className="min-h-12 min-w-0 gap-1 px-1 sm:gap-2">
            <RotateCcw className="h-4 w-4" />
            <span className="hidden lg:inline">Something changed</span>
            <span className="lg:hidden">Changed</span>
          </TabsTrigger>
          <TabsTrigger value="journey" className="min-h-12 min-w-0 gap-1 px-1 sm:gap-2">
            <Plane className="h-4 w-4" />
            <span className="hidden lg:inline">Travel check</span>
            <span className="lg:hidden">Travel</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="mirror" className="mt-0">
          <MirrorPanel photoReady={status.data?.rx_mirror.photo_provider_configured ?? false} />
        </TabsContent>
        <TabsContent value="rescue" className="mt-0">
          <LiveRescuePanel />
        </TabsContent>
        <TabsContent value="journey" className="mt-0">
          <JourneyTwinPanel />
        </TabsContent>
      </Tabs>
      <NearbyPharmacies />
    </div>
  );
}

function PatientCaseCentre() {
  const user = useAuth((state) => state.user);
  const client = useQueryClient();
  const patient = user?.role === "PATIENT";
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const reviews = useQuery({
    queryKey: ["patient-reviews", user?.id],
    queryFn: api.patientReviews,
    enabled: patient,
    refetchInterval: 10_000,
    retry: false,
  });
  const messageAction = useMutation({
    mutationFn: async (action: {
      caseId: string;
      kind: "send" | "edit" | "delete" | "withdraw";
      messageId?: string;
      text?: string;
    }) => {
      if (action.kind === "send") {
        return api.sendPatientMessage(action.caseId, action.text?.trim() ?? "");
      }
      if (action.kind === "edit") {
        return api.editPatientMessage(
          action.caseId,
          action.messageId ?? "",
          action.text?.trim() ?? "",
        );
      }
      if (action.kind === "withdraw") {
        return api.withdrawPatientReview(action.caseId);
      }
      return api.deletePatientMessage(action.caseId, action.messageId ?? "");
    },
    onSuccess: (_, action) => {
      setDrafts((current) => ({ ...current, [action.caseId]: "" }));
      setEditing(null);
      void client.invalidateQueries({ queryKey: ["patient-reviews"] });
      void client.invalidateQueries({ queryKey: ["patient-case-conversation", action.caseId] });
    },
  });

  return (
    <section aria-labelledby="case-centre-title" className="space-y-4">
      <div className="border-b border-border pb-4">
        <div>
          <div className="mono flex items-center gap-2 text-[9px] uppercase text-primary">
            <span className="h-px w-7 bg-primary" /> Pharmacy connection
          </div>
          <h2 id="case-centre-title" className="mt-2 text-xl font-bold sm:text-2xl">
            Your pharmacy review
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Only reviews linked to your signed-in patient account appear here.
          </p>
        </div>
      </div>

      {!patient ? (
        <div className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-sm sm:grid-cols-[auto_1fr_auto] sm:items-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-md bg-primary/10 text-primary">
            <MessageSquareText className="h-5 w-5" />
          </span>
          <div>
            <h3 className="font-semibold">Sign in only when you want to contact a pharmacy</h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Fasting checks do not need an account. A patient account keeps submitted cases and
              private replies together.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link to="/login" search={{ next: undefined, intent: undefined }}>
              Patient sign in <ArrowRight />
            </Link>
          </Button>
        </div>
      ) : reviews.isPending ? (
        <div className="flex min-h-32 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your cases
        </div>
      ) : reviews.error ? (
        <div className="rounded-md border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">
          Your cases could not be loaded. Check the connection and try again.
        </div>
      ) : reviews.data?.reviews.length ? (
        <div className="mx-auto max-w-4xl space-y-4">
          {reviews.data.reviews.map((item) => {
            const permissions = item.conversation.permissions;
            const pending = item.conversation.messages.find(
              (message) => message.id === permissions.editable_message_id,
            );
            const latestPharmacist = [...item.conversation.messages]
              .reverse()
              .find((message) => message.sender_role === "PHARMACIST");
            const isEditing = editing === item.case_id;
            const draft = drafts[item.case_id] ?? (isEditing ? (pending?.text ?? "") : "");
            const active = ["WAITING", "OPENED"].includes(item.status.state);
            return (
              <article
                key={item.case_id}
                className="overflow-hidden rounded-lg border border-border bg-card shadow-sm"
              >
                <div className="flex flex-col gap-3 border-b border-border bg-secondary/35 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                  <div className="min-w-0">
                    <div className="mono text-[9px] uppercase text-muted-foreground">
                      Case {item.case_id}
                    </div>
                    <h3 className="mt-1 font-semibold">Your timing review</h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {item.medicines.join(" · ")}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "w-fit shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold",
                      item.status.state === "APPROVED"
                        ? "bg-[color:var(--verified)]/12 text-[color:var(--verified)]"
                        : active
                          ? "bg-[color:var(--warn)]/12 text-[color:var(--warn)]"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {item.status.label}
                  </span>
                </div>

                <div className="space-y-4 p-4 sm:p-5">
                  <div className="flex gap-3 text-sm leading-6">
                    <Clock3 className="mt-1 h-4 w-4 shrink-0 text-primary" />
                    <div>
                      <p className="font-medium">{item.status.message}</p>
                      {item.status.reviewer && (
                        <p className="text-xs text-muted-foreground">
                          Reviewed by {item.status.reviewer}
                        </p>
                      )}
                    </div>
                  </div>

                  {latestPharmacist && (
                    <div className="rounded-md border-s-2 border-primary bg-primary/5 px-3 py-3">
                      <div className="text-[10px] font-semibold uppercase text-primary">
                        Latest pharmacy reply
                      </div>
                      <p className="mt-1 text-sm leading-6">{latestPharmacist.text}</p>
                    </div>
                  )}

                  {pending && !isEditing && (
                    <div className="rounded-md bg-secondary/55 p-3">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                          Your request - waiting for reply
                        </span>
                        {permissions.can_edit && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditing(item.case_id);
                              setDrafts((current) => ({
                                ...current,
                                [item.case_id]: pending.text,
                              }));
                            }}
                          >
                            <Pencil /> Edit request
                          </Button>
                        )}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-6">{pending.text}</p>
                      {pending.edited_at && (
                        <span className="text-[10px] text-muted-foreground">Edited</span>
                      )}
                    </div>
                  )}

                  {(permissions.can_send || isEditing) && (
                    <div className="space-y-2">
                      <Label htmlFor={`patient-request-${item.case_id}`}>
                        {isEditing ? "Edit your request" : "Message your pharmacist"}
                      </Label>
                      <Textarea
                        id={`patient-request-${item.case_id}`}
                        value={draft}
                        onChange={(event) =>
                          setDrafts((current) => ({
                            ...current,
                            [item.case_id]: event.target.value,
                          }))
                        }
                        rows={3}
                        maxLength={1000}
                        className="resize-none bg-background text-base"
                        placeholder={
                          isEditing
                            ? "Update your request before the pharmacist replies."
                            : "Add one clear question or practical detail."
                        }
                      />
                      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs leading-5 text-muted-foreground">
                          One message at a time. You can edit it until the pharmacist replies.
                        </p>
                        <div className="flex gap-2">
                          {isEditing && (
                            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                              Cancel
                            </Button>
                          )}
                          <Button
                            type="button"
                            disabled={!draft.trim() || messageAction.isPending}
                            onClick={() =>
                              messageAction.mutate({
                                caseId: item.case_id,
                                kind: isEditing ? "edit" : "send",
                                messageId: pending?.id,
                                text: draft,
                              })
                            }
                          >
                            {messageAction.isPending ? (
                              <Loader2 className="animate-spin" />
                            ) : (
                              <MessageSquareText />
                            )}
                            {isEditing ? "Save request" : "Send message"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}

                  {permissions.can_withdraw && (
                    <div className="flex justify-end border-t border-border pt-3">
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button type="button" variant="ghost" className="text-destructive">
                            <Trash2 /> Withdraw request
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="max-w-md">
                          <AlertDialogHeader>
                            <AlertDialogTitle>Withdraw this pharmacy request?</AlertDialogTitle>
                            <AlertDialogDescription>
                              It will leave the pharmacist queue. Your timing calculation remains in
                              HILAL, and the withdrawal remains in the private audit record.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Keep request</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              onClick={() =>
                                messageAction.mutate({
                                  caseId: item.case_id,
                                  kind: "withdraw",
                                })
                              }
                            >
                              Withdraw request
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  )}

                  {messageAction.error && (
                    <p className="text-sm text-destructive" role="alert">
                      {errorText(messageAction.error)}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-border bg-card/45 px-5 py-8 text-center">
          <CheckCircle2 className="mx-auto h-7 w-7 text-primary" />
          <h3 className="mt-3 font-semibold">No pharmacy cases yet</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Run a fasting check and choose Send to pharmacy when you need professional review.
          </p>
        </div>
      )}
    </section>
  );
}

function MirrorPanel({ photoReady }: { photoReady: boolean }) {
  const nav = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const setDemoIds = useApp((state) => state.setDemoIds);
  const [text, setText] = useState(demoPrescription);
  const [manifest, setManifest] = useState<MirrorManifest | null>(null);
  const [products, setProducts] = useState<Record<number, string>>({});
  const [frequencies, setFrequencies] = useState<Record<number, number>>({});

  const installManifest = (result: MirrorManifest) => {
    setManifest(result);
    setProducts(
      Object.fromEntries(
        result.lines.map((line) => [line.line_index, line.proposed_match?.catalogue_id ?? ""]),
      ),
    );
    setFrequencies(
      Object.fromEntries(
        result.lines.map((line) => [
          line.line_index,
          line.fields.prescribed_frequency_per_day.value ?? 1,
        ]),
      ),
    );
  };

  const compile = useMutation({
    mutationFn: (value: string) => api.mirrorCompile(value),
    onSuccess: installManifest,
  });
  const imageCompile = useMutation({
    mutationFn: api.mirrorImageCompile,
    onSuccess: installManifest,
  });
  const confirm = useMutation({
    mutationFn: () =>
      api.mirrorConfirm(
        manifest!.manifest_id,
        manifest!.lines.map((line) => ({
          line_index: line.line_index,
          catalogue_id: products[line.line_index],
          prescribed_frequency_per_day: frequencies[line.line_index] ?? null,
        })),
      ),
    onSuccess: (result) => {
      setManifest(result);
      setDemoIds(result.medication_ids);
    },
  });

  const canConfirm =
    !!manifest &&
    manifest.status !== "CONFIRMED" &&
    manifest.lines.every((line) => {
      const candidate = line.candidates.find(
        (item) => item.catalogue_id === products[line.line_index],
      );
      return candidate?.solver_eligible && frequencies[line.line_index] > 0;
    });

  const handleFile = (file?: File) => {
    if (!file || !photoReady) return;
    const reader = new FileReader();
    reader.onload = () => imageCompile.mutate(String(reader.result));
    reader.readAsDataURL(file);
  };

  const error = compile.error || imageCompile.error || confirm.error;

  return (
    <section className="hairline min-w-0 overflow-hidden rounded-md bg-card">
      <div className="grid min-w-0 md:grid-cols-[0.95fr_1.35fr]">
        <div className="min-w-0 space-y-5 border-b border-border p-5 md:border-b-0 md:border-e">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="mono text-[10px] uppercase text-muted-foreground">
                Prescription text
              </div>
              <h2 className="mt-1 text-lg font-semibold">Read my prescription</h2>
            </div>
            <FileText className="h-5 w-5 text-primary" />
          </div>

          <Textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="min-h-48 min-w-0 max-w-full resize-y bg-background font-mono text-sm leading-6"
            aria-label="Prescription text"
          />
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            <Button
              onClick={() => compile.mutate(text)}
              disabled={compile.isPending || !text.trim()}
              className="w-full sm:w-auto"
            >
              {compile.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ScanLine className="h-4 w-4" />
              )}
              Read prescription
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => handleFile(event.target.files?.[0])}
            />
            <Button
              variant="outline"
              disabled={!photoReady || imageCompile.isPending}
              onClick={() => fileRef.current?.click()}
              title={photoReady ? "Photograph a prescription" : "Connect the vision provider first"}
              className="w-full sm:w-auto"
            >
              <Camera className="h-4 w-4" />
              {photoReady ? "Use photo" : "Vision not connected"}
            </Button>
          </div>

          <div className="border-s-2 border-primary/30 ps-3 text-xs leading-5 text-muted-foreground">
            The compiler may identify products. It cannot create a dose, change a frequency, or
            enter the solver before confirmation.
          </div>
        </div>

        <div className="min-w-0 p-5">
          {!manifest ? (
            <EmptyState
              icon={ClipboardCheck}
              title="No prescription checked yet"
              body="Enter the label exactly as written. You will confirm every medicine before it can enter your plan."
            />
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                <div>
                  <div className="mono text-[10px] uppercase text-muted-foreground">
                    Manifest status
                  </div>
                  <div className="mt-1 font-semibold">{manifest.status.replaceAll("_", " ")}</div>
                </div>
                <span className="mono rounded-md bg-muted px-2 py-1 text-[10px] uppercase text-muted-foreground">
                  {manifest.agent_mode.replaceAll("_", " ")}
                </span>
              </div>

              <div className="divide-y divide-border">
                {manifest.lines.map((line) => {
                  const frequency = line.fields.prescribed_frequency_per_day;
                  return (
                    <div
                      key={line.line_index}
                      className="grid gap-3 py-4 first:pt-0 lg:grid-cols-[1fr_180px_92px]"
                    >
                      <div className="min-w-0">
                        <div className="mono text-[10px] uppercase text-muted-foreground">
                          {line.source_locator} · medicine{" "}
                          {Math.round(line.fields.medicine.confidence * 100)}%
                        </div>
                        <div className="mt-1 truncate text-sm font-medium">{line.raw_text}</div>
                        {line.issues.map((issue) => (
                          <div
                            key={issue.code}
                            className="mt-2 flex gap-2 text-xs text-[color:var(--warn)]"
                          >
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            {issue.question}
                          </div>
                        ))}
                      </div>
                      <Select
                        value={products[line.line_index] || undefined}
                        onValueChange={(value) =>
                          setProducts((current) => ({ ...current, [line.line_index]: value }))
                        }
                        disabled={manifest.status === "CONFIRMED"}
                      >
                        <SelectTrigger className="h-10 bg-background text-xs">
                          <SelectValue placeholder="Select product" />
                        </SelectTrigger>
                        <SelectContent>
                          {line.candidates.map((candidate) => (
                            <SelectItem key={candidate.catalogue_id} value={candidate.catalogue_id}>
                              {candidate.display_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <div>
                        <Label className="sr-only">Times daily</Label>
                        <Input
                          type="number"
                          min={1}
                          max={24}
                          value={frequencies[line.line_index] ?? frequency.value ?? 1}
                          onChange={(event) =>
                            setFrequencies((current) => ({
                              ...current,
                              [line.line_index]: Number(event.target.value),
                            }))
                          }
                          disabled={manifest.status === "CONFIRMED"}
                          className="mono h-10 bg-background"
                          title="Prescribed times per day"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {manifest.status === "CONFIRMED" ? (
                <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2 text-sm text-[color:var(--verified)]">
                    <CheckCircle2 className="h-4 w-4" />
                    {manifest.medication_ids.length} solver profile(s) released
                  </div>
                  <Button onClick={() => nav({ to: "/result" })}>
                    Run Ramadan forecast <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <div className="flex justify-end border-t border-border pt-4">
                  <Button
                    onClick={() => confirm.mutate()}
                    disabled={!canConfirm || confirm.isPending}
                  >
                    {confirm.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4" />
                    )}
                    Confirm exact regimen
                  </Button>
                </div>
              )}
            </div>
          )}
          {error && <ErrorStrip error={error} />}
        </div>
      </div>
    </section>
  );
}

export function ClinicPanel({ notificationReady }: { notificationReady: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const patients = useMemo(() => clinicDemoPatients(), []);
  const scan = useMutation({ mutationFn: () => api.clinicScan(patients) });
  const notify = useMutation({
    mutationFn: () => api.clinicNotify("demo-pharmacy", patients),
  });
  const selectedItem =
    scan.data?.queue.find((item) => item.case_id === selected) ?? scan.data?.queue[0];

  return (
    <section className="hairline rounded-md bg-card">
      <div className="flex flex-col gap-4 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mono text-[10px] uppercase text-muted-foreground">
            Demonstration clinic
          </div>
          <h2 className="mt-1 text-lg font-semibold">Ranked morning queue</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => scan.mutate()} disabled={scan.isPending}>
            {scan.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Users className="h-4 w-4" />
            )}
            Run demo triage
          </Button>
          <Button
            variant="outline"
            onClick={() => notify.mutate()}
            disabled={!scan.data || !notificationReady || notify.isPending}
            title={notificationReady ? "Dispatch review queue" : "Connect the n8n webhook first"}
          >
            {notify.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            {notificationReady ? "Dispatch queue" : "n8n not connected"}
          </Button>
        </div>
      </div>

      {!scan.data ? (
        <div className="p-5">
          <EmptyState
            icon={Users}
            title="Demo queue not generated"
            body="Run four demonstration cases to see how HILAL brings the most urgent timing reviews to the top."
          />
          {(scan.error || notify.error) && <ErrorStrip error={scan.error || notify.error} />}
        </div>
      ) : (
        <div>
          <div className="grid grid-cols-2 gap-4 border-b border-border p-5 sm:grid-cols-4">
            <Stat label="Patients" value={String(scan.data.patients_evaluated)} />
            <Stat
              label="Prescription review"
              value={String(scan.data.counts.IMPOSSIBLE)}
              tone="bad"
            />
            <Stat
              label="Pharmacist check"
              value={String(scan.data.counts.NEEDS_PHARMACIST)}
              tone="warn"
            />
            <Stat label="No timing conflict" value={String(scan.data.counts.CLEAN)} tone="good" />
          </div>

          <div className="grid lg:grid-cols-[1.05fr_0.95fr]">
            <div className="divide-y divide-border border-b border-border lg:border-b-0 lg:border-e">
              {scan.data.queue.map((item, index) => (
                <button
                  key={item.case_id}
                  onClick={() => setSelected(item.case_id)}
                  className={cn(
                    "grid w-full grid-cols-[32px_1fr_auto] items-center gap-3 px-5 py-4 text-start transition-colors hover:bg-muted/50",
                    selectedItem?.case_id === item.case_id && "bg-muted/60",
                  )}
                >
                  <span className="mono text-xs text-muted-foreground">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{item.label}</span>
                    <span className="mono mt-1 block text-[10px] text-muted-foreground">
                      {item.feasible_days}/{item.total_days} days fit
                      {item.first_failure_day
                        ? ` · first conflict on day ${item.first_failure_day}`
                        : ""}
                    </span>
                  </span>
                  <Category category={item.category} />
                </button>
              ))}
            </div>

            <div className="min-w-0 p-5">{selectedItem && <ClinicBrief item={selectedItem} />}</div>
          </div>
          <div className="border-t border-border bg-muted/30 px-5 py-3 text-xs text-muted-foreground">
            {scan.data.ranking_rule} {scan.data.notice}
            {notify.data && ` ${notify.data.dispatched_case_ids.length} case(s) dispatched.`}
          </div>
        </div>
      )}
    </section>
  );
}

function ClinicBrief({ item }: { item: ClinicQueueItem }) {
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="mono text-[10px] uppercase text-muted-foreground">Pharmacist brief</div>
          <h3 className="mt-1 font-semibold">{item.label}</h3>
        </div>
        <Category category={item.category} />
      </div>
      <div className="space-y-2">
        {item.reasons.map((reason) => (
          <div key={reason} className="flex gap-2 text-sm leading-5">
            <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            {reason}
          </div>
        ))}
      </div>
      <div className="border-s-2 border-primary/30 ps-3 text-sm leading-6">{item.brief.en}</div>
      <div dir="rtl" className="font-arabic border-e-2 border-primary/30 pe-3 text-sm leading-7">
        {item.brief.ar}
      </div>
      <div className="flex items-center gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
        <ShieldCheck className="h-4 w-4 text-primary" />
        {item.brief.notice}
      </div>
    </div>
  );
}

function Category({ category }: { category: ClinicQueueItem["category"] }) {
  const Icon =
    category === "CLEAN" ? CheckCircle2 : category === "IMPOSSIBLE" ? XCircle : AlertTriangle;
  const label =
    category === "CLEAN"
      ? "No timing conflict"
      : category === "IMPOSSIBLE"
        ? "Prescription review"
        : "Pharmacist check";
  return (
    <span
      className={cn(
        "mono inline-flex items-center gap-1 rounded-sm px-2 py-1 text-[9px] uppercase",
        category === "CLEAN" && "bg-[color:var(--verified)]/10 text-[color:var(--verified)]",
        category === "IMPOSSIBLE" && "bg-destructive/10 text-destructive",
        category === "NEEDS_PHARMACIST" && "bg-[color:var(--warn)]/10 text-[color:var(--warn)]",
      )}
    >
      <Icon className="h-3 w-3" /> {label}
    </span>
  );
}

function EmptyState({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof FileText;
  title: string;
  body: string;
}) {
  return (
    <div className="flex min-h-64 flex-col items-center justify-center px-5 text-center">
      <Icon className="h-7 w-7 text-primary/50" />
      <div className="mt-3 text-sm font-medium">{title}</div>
      <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{body}</p>
    </div>
  );
}

function ErrorStrip({ error }: { error: unknown }) {
  return (
    <div className="mt-4 flex gap-2 border-s-2 border-destructive ps-3 text-xs leading-5 text-destructive">
      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {errorText(error)}
    </div>
  );
}

function clinicDemoPatients(): ClinicPatientBody[] {
  const riyadh = {
    city: "Riyadh",
    method: "UmmAlQura",
    fajr_offset_min: 0,
    maghrib_offset_min: 0,
  };
  return [
    {
      case_id: "C-104",
      label: "Demo case C-104",
      calibration: { city: "London", method: "MWL", fajr_offset_min: 0, maghrib_offset_min: 0 },
      start_date: "2026-07-15",
      days: 30,
      medication_ids: ["cefalexin_500_q8h"],
      demo_mode: true,
    },
    {
      case_id: "C-208",
      label: "Demo case C-208",
      calibration: riyadh,
      start_date: "2027-02-07",
      days: 29,
      medication_ids: ["metformin_500_bd", "gliclazide_mr_od"],
      demo_mode: true,
    },
    {
      case_id: "C-317",
      label: "Demo case C-317",
      calibration: riyadh,
      start_date: "2027-02-07",
      days: 29,
      medication_ids: ["metformin_500_bd", "atorvastatin_20_od"],
      demo_mode: true,
    },
    {
      case_id: "C-422",
      label: "Demo case C-422",
      calibration: riyadh,
      start_date: "2027-02-07",
      days: 29,
      medication_ids: ["atorvastatin_20_od"],
      demo_mode: true,
    },
  ];
}
