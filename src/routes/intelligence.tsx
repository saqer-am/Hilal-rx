import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Binary,
  BrainCircuit,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Languages,
  Loader2,
  Plane,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Users,
  XCircle,
} from "lucide-react";

import {
  api,
  type ClinicPatientBody,
  type ClinicQueueItem,
  type MirrorManifest,
  type RoutineInput,
} from "@/lib/api";
import { useApp } from "@/store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import {
  JourneyTwinPanel,
  LiveRescuePanel,
  TeachBackPanel,
} from "@/components/intelligence/advanced-panels";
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
      { title: "Intelligence workspace - HILAL Rx" },
      {
        name: "description",
        content:
          "Prescription mirroring, resilience analysis, live recovery, journey auditing, teach-back, and clinic triage.",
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
        <div className="grid min-w-0 md:grid-cols-[1.2fr_0.8fr]">
          <div className="relative overflow-hidden border-b border-white/10 px-6 py-7 md:border-b-0 md:border-e md:px-8 md:py-8">
            <div className="absolute end-6 top-6 grid grid-cols-3 gap-1 opacity-25" aria-hidden>
              {Array.from({ length: 9 }).map((_, index) => (
                <span key={index} className="h-1.5 w-1.5 rounded-full bg-cyan" />
              ))}
            </div>
            <div className="mono flex items-center gap-2 text-[9px] uppercase text-cyan">
              <span className="h-px w-7 bg-cyan" /> Clinical operations
            </div>
            <div className="mt-4 flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/10 text-cyan">
                <BrainCircuit className="h-5 w-5" />
              </span>
              <div>
                <h1 className="text-2xl font-bold text-white md:text-3xl">HILAL Intelligence</h1>
                <p className="mt-1 text-sm text-primary-foreground/60">
                  Six specialist workflows, one auditable decision layer
                </p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 divide-x divide-white/10">
            <HeaderMetric
              label="Mirror"
              value={status.data?.rx_mirror.photo_provider_configured ? "Vision" : "Typed"}
              tone={status.data?.rx_mirror.photo_provider_configured ? "good" : "warn"}
            />
            <HeaderMetric label="Engines" value="06" tone="cyan" />
            <HeaderMetric label="Batch" value="100" tone="good" />
          </div>
        </div>
      </header>

      <Tabs defaultValue="mirror" className="space-y-5">
        <TabsList className="instrument-panel grid h-auto w-full min-w-0 grid-cols-2 overflow-hidden rounded-lg bg-card p-1.5 sm:grid-cols-6">
          <TabsTrigger value="mirror" className="min-h-12 min-w-0 gap-1 px-1 sm:gap-2">
            <ScanLine className="h-4 w-4" />
            <span className="hidden sm:inline">Rx Mirror</span>
            <span className="sm:hidden">Mirror</span>
          </TabsTrigger>
          <TabsTrigger value="twin" className="min-h-12 min-w-0 gap-1 px-1 sm:gap-2">
            <Binary className="h-4 w-4" />
            <span className="hidden sm:inline">Resilience Twin</span>
            <span className="sm:hidden">Twin</span>
          </TabsTrigger>
          <TabsTrigger value="clinic" className="min-h-12 min-w-0 gap-1 px-1 sm:gap-2">
            <Users className="h-4 w-4" />
            <span className="hidden sm:inline">Clinic Autopilot</span>
            <span className="sm:hidden">Clinic</span>
          </TabsTrigger>
          <TabsTrigger value="rescue" className="min-h-12 min-w-0 gap-1 px-1 sm:gap-2">
            <RotateCcw className="h-4 w-4" />
            <span className="hidden lg:inline">Live Rescue</span>
            <span className="lg:hidden">Rescue</span>
          </TabsTrigger>
          <TabsTrigger value="journey" className="min-h-12 min-w-0 gap-1 px-1 sm:gap-2">
            <Plane className="h-4 w-4" />
            <span className="hidden lg:inline">Journey Twin</span>
            <span className="lg:hidden">Journey</span>
          </TabsTrigger>
          <TabsTrigger value="teach-back" className="min-h-12 min-w-0 gap-1 px-1 sm:gap-2">
            <Languages className="h-4 w-4" />
            <span className="hidden lg:inline">Teach-Back</span>
            <span className="lg:hidden">Teach</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="mirror" className="mt-0">
          <MirrorPanel photoReady={status.data?.rx_mirror.photo_provider_configured ?? false} />
        </TabsContent>
        <TabsContent value="twin" className="mt-0">
          <TwinPanel />
        </TabsContent>
        <TabsContent value="clinic" className="mt-0">
          <ClinicPanel
            notificationReady={
              status.data?.clinic_autopilot.notification_provider_configured ?? false
            }
          />
        </TabsContent>
        <TabsContent value="rescue" className="mt-0">
          <LiveRescuePanel />
        </TabsContent>
        <TabsContent value="journey" className="mt-0">
          <JourneyTwinPanel />
        </TabsContent>
        <TabsContent value="teach-back" className="mt-0">
          <TeachBackPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function HeaderMetric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "good" | "warn" | "cyan";
}) {
  return (
    <div className="flex min-h-24 min-w-0 flex-col justify-center px-3 text-center md:min-h-0 md:px-5">
      <div className="mono text-[8px] uppercase text-primary-foreground/45">{label}</div>
      <div
        className={cn(
          "mono mt-2 truncate text-lg font-bold",
          tone === "good" && "text-verified",
          tone === "warn" && "text-warn",
          tone === "cyan" && "text-cyan",
        )}
      >
        {value}
      </div>
    </div>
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
                Source document
              </div>
              <h2 className="mt-1 text-lg font-semibold">Prescription mirror</h2>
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
              Compile manifest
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
              title="No manifest yet"
              body="Compile the source text to expose every field, confidence score, and ambiguity."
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

function TwinPanel() {
  const { calibration, start_date, days, demoIds, medicines } = useApp();
  const [text, setText] = useState(
    "I eat 20 minutes after iftar, finish suhoor 25 minutes before fajr, and vary by plus or minus 10 minutes.",
  );
  const [routine, setRoutine] = useState<RoutineInput | null>(null);
  const ids = useMemo(
    () =>
      demoIds ??
      medicines.flatMap((medicine) =>
        medicine.solver_eligible && medicine.solver_profile_id ? [medicine.solver_profile_id] : [],
      ),
    [demoIds, medicines],
  );
  const activeIds = ids.length ? ids : ["metformin_500_bd", "atorvastatin_20_od"];

  const parse = useMutation({
    mutationFn: api.parseRoutine,
    onSuccess: (result) => setRoutine(result.routine),
  });
  const scan = useMutation({
    mutationFn: () =>
      api.resilienceScan({
        calibration,
        start_date,
        days,
        medication_ids: activeIds,
        demo_mode: activeIds.some((id) => id.startsWith("demo_")),
        routine: { ...routine!, confirmed: true },
      }),
  });

  return (
    <section className="hairline rounded-md bg-card">
      <div className="grid md:grid-cols-[0.82fr_1.48fr]">
        <div className="space-y-5 border-b border-border p-5 md:border-b-0 md:border-e">
          <div>
            <div className="mono text-[10px] uppercase text-muted-foreground">
              Confirmed routine
            </div>
            <h2 className="mt-1 text-lg font-semibold">Stress the schedule</h2>
          </div>
          <Textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="min-h-32 bg-background text-sm leading-6"
          />
          <Button variant="outline" onClick={() => parse.mutate(text)} disabled={parse.isPending}>
            {parse.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Binary className="h-4 w-4" />
            )}
            Parse routine
          </Button>

          {routine && (
            <div className="grid grid-cols-3 gap-2 border-t border-border pt-5">
              <NumberField
                label="After iftar"
                value={routine.iftar_delay_min}
                onChange={(value) => setRoutine({ ...routine, iftar_delay_min: value })}
              />
              <NumberField
                label="Before fajr"
                value={routine.suhoor_advance_min}
                onChange={(value) => setRoutine({ ...routine, suhoor_advance_min: value })}
              />
              <NumberField
                label="Variability"
                value={routine.variability_min}
                onChange={(value) => setRoutine({ ...routine, variability_min: value })}
              />
              <label className="col-span-3 mt-2 flex items-start gap-2 text-xs text-muted-foreground">
                <Checkbox checked onCheckedChange={() => undefined} />I confirm these numeric
                assumptions for this simulation.
              </label>
            </div>
          )}

          <div className="border-t border-border pt-5">
            <div className="mono mb-2 text-[10px] uppercase text-muted-foreground">
              Regimen under test
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeIds.map((id) => (
                <span
                  key={id}
                  className="mono rounded-sm bg-muted px-2 py-1 text-[10px] text-muted-foreground"
                >
                  {id}
                </span>
              ))}
            </div>
          </div>
          <Button
            onClick={() => scan.mutate()}
            disabled={!routine || scan.isPending}
            className="w-full"
          >
            {scan.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            Run resilience twin
          </Button>
        </div>

        <div className="p-5">
          {!scan.data ? (
            <EmptyState
              icon={ShieldCheck}
              title="No stress test yet"
              body="Confirm the routine assumptions to measure the exact timing buffer on every day."
            />
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4 border-b border-border pb-5 sm:grid-cols-4">
                <Stat
                  label="Robust"
                  value={`${scan.data.robust_days} / ${scan.data.total_days}`}
                  tone="good"
                />
                <Stat label="Fragile" value={String(scan.data.fragile_days)} tone="warn" />
                <Stat label="Impossible" value={String(scan.data.impossible_days)} tone="bad" />
                <Stat
                  label="Smallest buffer"
                  value={
                    scan.data.smallest_expected_buffer_min === null
                      ? "None"
                      : `${scan.data.smallest_expected_buffer_min} min`
                  }
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Month survival map</h3>
                  <span className="mono text-[10px] text-muted-foreground">
                    {scan.data.scenarios_evaluated.toLocaleString()} deterministic scenarios
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-7 gap-1.5 sm:grid-cols-10">
                  {scan.data.calendar.map((day) => (
                    <div
                      key={day.day_index}
                      title={`Day ${day.day_index}: ${day.classification}, tolerance ${day.max_window_loss_min ?? 0} min`}
                      className={cn(
                        "mono flex aspect-square items-center justify-center rounded-sm border text-[10px]",
                        day.classification === "ROBUST" &&
                          "border-[color:var(--verified)]/30 bg-[color:var(--verified)]/10 text-[color:var(--verified)]",
                        day.classification === "FRAGILE" &&
                          "border-[color:var(--warn)]/40 bg-[color:var(--warn)]/10 text-[color:var(--warn)]",
                        day.classification === "IMPOSSIBLE" &&
                          "border-destructive/30 bg-destructive/10 text-destructive",
                      )}
                    >
                      {day.day_index}
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Boundary
                  label="Expected loss"
                  value={scan.data.routine.iftar_delay_min + scan.data.routine.suhoor_advance_min}
                />
                <Boundary
                  label="Worst-case loss"
                  value={
                    scan.data.routine.iftar_delay_min +
                    scan.data.routine.suhoor_advance_min +
                    2 * scan.data.routine.variability_min
                  }
                />
                <Boundary
                  label="First non-robust day"
                  value={scan.data.first_fragile_day}
                  suffix=""
                />
              </div>
              <p className="border-s-2 border-primary/30 ps-3 text-xs leading-5 text-muted-foreground">
                {scan.data.notice}
              </p>
            </div>
          )}
          {(parse.error || scan.error) && <ErrorStrip error={parse.error || scan.error} />}
        </div>
      </div>
    </section>
  );
}

function ClinicPanel({ notificationReady }: { notificationReady: boolean }) {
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
            Synthetic clinic list
          </div>
          <h2 className="mt-1 text-lg font-semibold">Pre-Ramadan work queue</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => scan.mutate()} disabled={scan.isPending}>
            {scan.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Users className="h-4 w-4" />
            )}
            Triage four patients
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
            title="Queue not generated"
            body="Run the synthetic clinic to rank clean, fragile, review, and impossible cases using the same month solver."
          />
          {(scan.error || notify.error) && <ErrorStrip error={scan.error || notify.error} />}
        </div>
      ) : (
        <div>
          <div className="grid grid-cols-2 gap-4 border-b border-border p-5 sm:grid-cols-5">
            <Stat label="Patients" value={String(scan.data.patients_evaluated)} />
            <Stat label="Impossible" value={String(scan.data.counts.IMPOSSIBLE)} tone="bad" />
            <Stat label="Review" value={String(scan.data.counts.NEEDS_PHARMACIST)} tone="warn" />
            <Stat label="Fragile" value={String(scan.data.counts.FRAGILE)} tone="warn" />
            <Stat label="Clean" value={String(scan.data.counts.CLEAN)} tone="good" />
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
                      {item.feasible_days}/{item.total_days} days · score {item.priority_score}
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
  return (
    <span
      className={cn(
        "mono inline-flex items-center gap-1 rounded-sm px-2 py-1 text-[9px] uppercase",
        category === "CLEAN" && "bg-[color:var(--verified)]/10 text-[color:var(--verified)]",
        category === "IMPOSSIBLE" && "bg-destructive/10 text-destructive",
        (category === "FRAGILE" || category === "NEEDS_PHARMACIST") &&
          "bg-[color:var(--warn)]/10 text-[color:var(--warn)]",
      )}
    >
      <Icon className="h-3 w-3" /> {category.replaceAll("_", " ")}
    </span>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label className="mono block truncate text-[9px] uppercase text-muted-foreground">
        {label}
      </Label>
      <div className="relative">
        <Input
          type="number"
          min={0}
          max={180}
          value={value}
          onChange={(event) => onChange(Math.max(0, Math.min(180, Number(event.target.value))))}
          className="mono h-10 bg-background pe-8"
        />
        <span className="mono pointer-events-none absolute end-2 top-3 text-[9px] text-muted-foreground">
          MIN
        </span>
      </div>
    </div>
  );
}

function Boundary({
  label,
  value,
  suffix = " min",
}: {
  label: string;
  value: number | null;
  suffix?: string;
}) {
  return (
    <div className="border-t border-border pt-3">
      <div className="mono text-[9px] uppercase text-muted-foreground">{label}</div>
      <div className="mono mt-1 text-sm font-semibold">
        {value === null ? "None" : `${value}${suffix}`}
      </div>
    </div>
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
      label: "Synthetic case C-104",
      calibration: { city: "London", method: "MWL", fajr_offset_min: 0, maghrib_offset_min: 0 },
      start_date: "2026-07-15",
      days: 30,
      medication_ids: ["cefalexin_500_q8h"],
      demo_mode: false,
    },
    {
      case_id: "C-208",
      label: "Synthetic case C-208",
      calibration: riyadh,
      start_date: "2027-02-07",
      days: 29,
      medication_ids: ["metformin_500_bd", "gliclazide_mr_od"],
      demo_mode: false,
    },
    {
      case_id: "C-317",
      label: "Synthetic case C-317",
      calibration: riyadh,
      start_date: "2027-02-07",
      days: 29,
      medication_ids: ["metformin_500_bd", "atorvastatin_20_od"],
      routine: {
        iftar_delay_min: 180,
        suhoor_advance_min: 180,
        variability_min: 180,
        confirmed: true,
        source_text: "Synthetic high-variability routine",
      },
      demo_mode: false,
    },
    {
      case_id: "C-422",
      label: "Synthetic case C-422",
      calibration: riyadh,
      start_date: "2027-02-07",
      days: 29,
      medication_ids: ["metformin_500_bd", "atorvastatin_20_od"],
      routine: {
        iftar_delay_min: 15,
        suhoor_advance_min: 15,
        variability_min: 5,
        confirmed: true,
        source_text: "Synthetic stable routine",
      },
      demo_mode: false,
    },
  ];
}
