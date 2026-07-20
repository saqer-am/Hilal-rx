import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  FlaskConical,
  LoaderCircle,
  Link2,
  Pencil,
  Pill,
  Search,
  ShieldCheck,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { api, type Calibration, type MedicineSearchResult } from "@/lib/api";
import { useApp, type MyMedicine } from "@/store";
import { useI18n } from "@/lib/i18n";
import { medicineHasSolverRule, prescriptionTimingSummary } from "@/lib/prescription";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

export const Route = createFileRoute("/medicines")({
  head: () => ({
    meta: [
      { title: "Medicines - HILAL Rx" },
      {
        name: "description",
        content: "Add exactly what your doctor prescribed. HILAL never changes a dose.",
      },
    ],
  }),
  component: Medicines,
});

function useDebounced<T>(value: T, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function Medicines() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const {
    medicines,
    addMedicine,
    removeMedicine,
    setCalibration,
    setStartDate,
    setDays,
    setMedicines,
    setDemoIds,
    setDemoCase,
  } = useApp();
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [addTarget, setAddTarget] = useState<MedicineSearchResult | MyMedicine | null>(null);
  const debouncedQuery = useDebounced(query);

  const search = useQuery({
    queryKey: ["search", debouncedQuery],
    queryFn: () => api.searchMedicines(debouncedQuery),
    enabled: debouncedQuery.trim().length >= 2,
    staleTime: 30_000,
    retry: false,
  });

  const runDemo = ({
    ids,
    calibration,
    startDate,
    demoDays,
  }: {
    ids: string[];
    calibration: Calibration;
    startDate: string;
    demoDays: number;
  }) => {
    setCalibration(calibration);
    setStartDate(startDate);
    setDays(demoDays);
    setDemoIds(ids);
    navigate({ to: "/result" });
  };

  const runInteractionDemo = () => {
    setCalibration({
      city: "Riyadh",
      method: "UmmAlQura",
      fajr_offset_min: 0,
      maghrib_offset_min: 0,
    });
    setStartDate("2027-02-07");
    setDays(29);
    setMedicines([
      {
        id: "levothyroxine-100microgram-tablets",
        solver_profile_id: "levothyroxine_100_od",
        display_name: "Levothyroxine 100 microgram tablets",
        route: "oral",
        form: "tablet",
        strengths: ["100 micrograms"],
        times_per_day: 1,
        instructions: "Once daily as prescribed",
        prescribed_times: [],
        prescription_minimum_spacing_min: null,
        prescription_food_timing: "none",
        prescription_constraints_confirmed: false,
        verification_status: "SOURCE_REVIEWED",
        solver_eligible: true,
      },
      {
        id: "calceos-500mg-400iu-chewable-tablets",
        solver_profile_id: "calceos_500_400_bd",
        display_name: "Calceos 500 mg/400 IU chewable tablets",
        route: "oral",
        form: "chewable tablet",
        strengths: ["500 mg elemental calcium/400 IU vitamin D3"],
        times_per_day: 2,
        instructions: "Twice daily with at least four hours between doses",
        prescribed_times: [],
        prescription_minimum_spacing_min: 240,
        prescription_food_timing: "none",
        prescription_constraints_confirmed: true,
        verification_status: "SOURCE_REVIEWED",
        solver_eligible: true,
      },
    ]);
    setDemoIds(null);
    setDemoCase(true);
    navigate({ to: "/result" });
  };

  return (
    <div className="page-enter space-y-8">
      <header className="flex flex-col gap-4 border-b border-border/80 pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <div className="mono mb-3 flex items-center gap-2 text-[10px] uppercase text-cyan">
            <span className="h-px w-7 bg-cyan" /> 02 / Prescription mirror
          </div>
          <h1 className="text-3xl font-bold text-ink md:text-4xl">{t("what_taking")}</h1>
          <p className="mt-3 text-base leading-7 text-muted-foreground">{t("what_taking_sub")}</p>
        </div>
        <div className="inline-flex items-center gap-2 self-start rounded-md border border-primary/15 bg-primary/8 px-3 py-2 text-xs font-medium text-primary">
          <ShieldCheck className="h-4 w-4" /> Prescription preserved
        </div>
      </header>

      <section className="border-y border-border bg-card/70 py-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="lg:w-56 lg:shrink-0">
            <div className="mono text-[9px] uppercase text-muted-foreground">
              {t("demo_section_label")}
            </div>
            <p className="mt-1 text-sm font-semibold text-foreground">{t("demo_section_sub")}</p>
          </div>
          <div className="grid flex-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <DemoPreset
              icon={CheckCircle2}
              label={t("demo_clean")}
              detail="29 / 29 nights"
              tone="good"
              onClick={() =>
                runDemo({
                  ids: ["metformin_500_bd", "atorvastatin_20_od"],
                  calibration: {
                    city: "Riyadh",
                    method: "UmmAlQura",
                    fajr_offset_min: 0,
                    maghrib_offset_min: 0,
                  },
                  startDate: "2027-02-07",
                  demoDays: 29,
                })
              }
            />
            <DemoPreset
              icon={AlertTriangle}
              label={t("demo_pharmacist")}
              detail="Constraint binds"
              tone="warn"
              onClick={() =>
                runDemo({
                  ids: ["metformin_500_bd", "gliclazide_mr_od", "demo_tds_tight"],
                  calibration: {
                    city: "Riyadh",
                    method: "UmmAlQura",
                    fajr_offset_min: 0,
                    maghrib_offset_min: 0,
                  },
                  startDate: "2027-02-07",
                  demoDays: 29,
                })
              }
            />
            <DemoPreset
              icon={XCircle}
              label={t("demo_impossible")}
              detail="London long fast"
              tone="bad"
              onClick={() =>
                runDemo({
                  ids: ["metformin_500_bd", "cefalexin_500_q8h"],
                  calibration: {
                    city: "London",
                    method: "MWL",
                    fajr_offset_min: 0,
                    maghrib_offset_min: 0,
                  },
                  startDate: "2026-07-15",
                  demoDays: 30,
                })
              }
            />
            <DemoPreset
              icon={Link2}
              label="Interaction-aware fit"
              detail="Levothyroxine + calcium"
              tone="info"
              onClick={runInteractionDemo}
            />
          </div>
        </div>
      </section>

      <a
        href="#current-regimen"
        className="instrument-panel flex min-h-14 items-center justify-between gap-3 rounded-lg px-4 lg:hidden"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 min-w-9 items-center justify-center rounded-md bg-primary px-2 text-sm font-bold text-primary-foreground">
            {medicines.length}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold">My prescription</span>
            <span className="block truncate text-xs text-muted-foreground">
              {medicines.length === 0
                ? "No medicines saved"
                : `${medicines.length} ${medicines.length === 1 ? "medicine" : "medicines"} saved`}
            </span>
          </span>
        </span>
        <span className="flex items-center gap-1 text-sm font-semibold text-primary">
          Review <ArrowRight className="h-4 w-4" />
        </span>
      </a>

      <div className="grid items-start gap-7 lg:grid-cols-[1.35fr_0.65fr]">
        <section className="min-w-0 space-y-4">
          <div className="instrument-panel overflow-hidden rounded-lg">
            <div className="flex items-center gap-3 border-b border-border bg-secondary/45 px-5 py-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-cyan/15 text-cyan">
                <FileSearch className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold">UK medicine catalogue</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Exact products with source-linked medicine information
                </p>
              </div>
            </div>
            <div className="p-5">
              <div className="relative">
                <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("search_placeholder")}
                  className="h-12 ps-10 pe-10 text-base"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="absolute end-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label="Clear search"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            {search.isFetching && (
              <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
                <LoaderCircle className="h-4 w-4 animate-spin" /> {t("loading")}
              </div>
            )}
            {search.error && !search.isFetching && (
              <div className="rounded-lg border border-destructive/20 bg-destructive/6 p-5">
                <div className="flex items-start gap-3">
                  <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">
                      Medicine search did not load
                    </p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      Check your connection, then try the search again.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      onClick={() => void search.refetch()}
                    >
                      Try again
                    </Button>
                  </div>
                </div>
              </div>
            )}
            {debouncedQuery.length < 2 && !search.isFetching && (
              <div className="rounded-lg border border-dashed border-border bg-card/55 px-6 py-12 text-center">
                <Search className="mx-auto h-7 w-7 text-cyan" />
                <p className="mt-3 text-sm font-semibold text-foreground">
                  Search an exact product
                </p>
                <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
                  Start with the name on the prescription or medicine pack.
                </p>
              </div>
            )}
            {debouncedQuery.length >= 2 &&
              search.data?.results.length === 0 &&
              !search.isFetching && (
                <div className="rounded-lg border border-dashed border-border bg-card/55 p-8 text-center text-sm text-muted-foreground">
                  {t("no_results")}
                </div>
              )}
            {search.data?.results.map((result) => (
              <ResultCard
                key={result.id}
                result={result}
                added={medicines.some((medicine) => medicine.id === result.id)}
                onOpen={() => setOpenId(result.id)}
                onAdd={() => setAddTarget(result)}
              />
            ))}
          </div>
        </section>

        <aside
          id="current-regimen"
          className="instrument-panel scroll-mt-24 overflow-hidden rounded-lg lg:sticky lg:top-24"
        >
          <div className="flex items-center justify-between border-b border-border bg-ink px-5 py-4 text-primary-foreground">
            <div className="flex items-center gap-3">
              <Pill className="h-4 w-4 text-cyan" />
              <div>
                <div className="mono text-[9px] uppercase text-primary-foreground/55">
                  {t("my_list")}
                </div>
                <div className="mt-0.5 text-sm font-bold">Current regimen</div>
              </div>
            </div>
            <span className="mono flex h-7 min-w-7 items-center justify-center rounded-md bg-white/10 px-2 text-xs font-bold">
              {medicines.length}
            </span>
          </div>

          {medicines.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <FlaskConical className="mx-auto h-7 w-7 text-muted-foreground/55" />
              <p className="mt-3 text-sm font-semibold text-foreground">{t("empty_list")}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Your prescription medicines will appear here.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {medicines.map((medicine, index) => (
                <li key={medicine.id} className="flex items-start gap-3 px-5 py-4">
                  <span className="mono flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary text-[10px] font-bold text-secondary-foreground">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold leading-5 text-foreground">
                      {medicine.display_name}
                    </div>
                    <div className="mt-1 text-xs leading-5 text-muted-foreground">
                      Take {medicine.times_per_day}{" "}
                      {medicine.times_per_day === 1 ? "time" : "times"} a day
                      {medicine.prescribed_times?.length
                        ? ` at ${medicine.prescribed_times.join(", ")}`
                        : ""}
                      {medicine.instructions ? `. ${medicine.instructions}` : ""}
                    </div>
                    {prescriptionTimingSummary(medicine).map((line) => (
                      <div key={line} className="mt-1 text-xs font-medium leading-5 text-primary">
                        {line}
                      </div>
                    ))}
                    <div className="mt-1 text-[11px] leading-5 text-muted-foreground">
                      {medicineHasSolverRule(medicine)
                        ? "Included in the fasting check"
                        : "Saved for prescription reminders"}
                    </div>
                  </div>
                  <button
                    onClick={() => setAddTarget(medicine)}
                    className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                    aria-label={`Edit prescription for ${medicine.display_name}`}
                    title="Edit prescription"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => removeMedicine(medicine.id)}
                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                    aria-label={t("remove")}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-border bg-muted/30 p-4">
            <Button
              size="lg"
              className="h-12 w-full justify-between px-5"
              disabled={medicines.length === 0}
              onClick={() => {
                setDemoIds(null);
                navigate({ to: "/result" });
              }}
            >
              {t("check_my_fast")} <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </aside>
      </div>

      <ClinicalSheet id={openId} onClose={() => setOpenId(null)} />
      <AddDialog
        target={addTarget}
        onClose={() => setAddTarget(null)}
        onSave={(data) => {
          if (!addTarget) return;
          addMedicine({
            id: addTarget.id,
            solver_profile_id: addTarget.solver_profile_id ?? null,
            display_name: addTarget.display_name,
            route: addTarget.route,
            form: addTarget.form,
            strengths: addTarget.strengths,
            verification_status: addTarget.verification_status,
            solver_eligible: addTarget.solver_eligible,
            ...data,
          });
          setAddTarget(null);
        }}
      />
    </div>
  );
}

function DemoPreset({
  icon: Icon,
  label,
  detail,
  tone,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  detail: string;
  tone: "good" | "warn" | "bad" | "info";
  onClick: () => void;
}) {
  const toneClasses = {
    good: "bg-verified/10 text-verified",
    warn: "bg-warn/10 text-warn",
    bad: "bg-destructive/10 text-destructive",
    info: "bg-cyan/10 text-cyan",
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-16 items-center gap-3 rounded-lg border border-border bg-card px-3 py-3 text-start shadow-sm transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md"
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${toneClasses[tone]}`}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-bold text-foreground">{label}</span>
        <span className="mono mt-0.5 block text-[9px] text-muted-foreground">{detail}</span>
      </span>
      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
    </button>
  );
}

function ResultCard({
  result,
  added,
  onOpen,
  onAdd,
}: {
  result: MedicineSearchResult;
  added: boolean;
  onOpen: () => void;
  onAdd: () => void;
}) {
  const { t } = useI18n();

  return (
    <article className="instrument-panel group overflow-hidden rounded-lg transition-[border-color,box-shadow] hover:border-primary/20">
      <div className="flex items-start gap-4 p-4 sm:p-5">
        <button onClick={onOpen} className="min-w-0 flex-1 text-start">
          <div className="font-semibold leading-6 text-foreground group-hover:text-primary">
            {result.display_name}
          </div>
          <div className="mono mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[9px] uppercase text-muted-foreground">
            {result.route && <span>{result.route}</span>}
            {result.form && <span>{result.form}</span>}
            {result.strengths?.length ? <span>{result.strengths.join(" / ")}</span> : null}
          </div>
        </button>
        <Button
          size="sm"
          variant={added ? "outline" : "default"}
          onClick={onAdd}
          className="shrink-0"
        >
          {added ? "Edit prescription" : t("add_to_list")}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/25 px-4 py-3 sm:px-5">
        <span className="mono inline-flex items-center gap-1 rounded-md bg-primary/8 px-2 py-1 text-[9px] uppercase text-primary">
          <FileSearch className="h-3 w-3" /> {t("medicine_information")}
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="ms-auto inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
        >
          {t("view_details")} <ArrowRight className="h-3 w-3" />
        </button>
      </div>
    </article>
  );
}

function ClinicalSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const clinical = useQuery({
    queryKey: ["clinical", id],
    queryFn: () => api.clinical(id!),
    enabled: !!id,
  });
  const source = clinical.data?.sections.find((section) => section.source)?.source;

  return (
    <Sheet open={!!id} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader className="border-b border-border pb-5">
          <SheetTitle className="text-primary">
            {clinical.data?.display_name ?? t("loading")}
          </SheetTitle>
          <SheetDescription className="text-xs">{t("ref_note")}</SheetDescription>
        </SheetHeader>

        {clinical.isFetching && (
          <div className="flex min-h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Loading medicine information
          </div>
        )}

        {clinical.error && (
          <div className="mt-5 rounded-lg border border-destructive/20 bg-destructive/6 p-4">
            <div className="flex items-start gap-3">
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
              <div>
                <p className="text-sm font-semibold">Medicine information did not load</p>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  Check your connection and try again.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={() => void clinical.refetch()}
                >
                  Try again
                </Button>
              </div>
            </div>
          </div>
        )}

        {clinical.data && (
          <div className="mt-5 space-y-4">
            <Accordion type="multiple" className="w-full">
              {clinical.data.sections.map((section) => (
                <AccordionItem key={section.id} value={section.id}>
                  <AccordionTrigger className="text-sm font-semibold">
                    <span className="flex items-center gap-2">
                      {section.title}
                      {section.smpc_section && (
                        <span className="mono rounded bg-secondary px-1.5 py-0.5 text-[9px] text-secondary-foreground">
                          Sec {section.smpc_section}
                        </span>
                      )}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>
                    {section.available && section.items.length > 0 ? (
                      <ul className="space-y-2 text-sm leading-6 text-foreground">
                        {section.items.map((item, index) => (
                          <li key={index} className="border-s-2 border-cyan/40 ps-3">
                            {item}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm italic text-muted-foreground">
                        {section.unavailable_reason || "Not available"}
                      </p>
                    )}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>

            {source && (
              <div className="rounded-lg border border-primary/15 bg-primary/5 p-4 text-xs">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                >
                  {t("view_source")} <ExternalLink className="h-3 w-3" />
                </a>
                <div className="mono mt-2 text-[9px] uppercase text-muted-foreground">
                  {t("document_updated")}: {source.document_last_updated}
                </div>
              </div>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function AddDialog({
  target,
  onClose,
  onSave,
}: {
  target: MedicineSearchResult | MyMedicine | null;
  onClose: () => void;
  onSave: (data: {
    times_per_day: number;
    instructions: string;
    prescribed_times: string[];
    prescription_minimum_spacing_min: number | null;
    prescription_food_timing: "none" | "with_food" | "iftar" | "suhoor";
    prescription_constraints_confirmed: boolean;
  }) => void;
}) {
  const { t } = useI18n();
  const [times, setTimes] = useState(1);
  const [instructions, setInstructions] = useState("");
  const [prescribedTimes, setPrescribedTimes] = useState<string[]>([""]);
  const [spacingEnabled, setSpacingEnabled] = useState(false);
  const [spacingHours, setSpacingHours] = useState(5);
  const [spacingMinutes, setSpacingMinutes] = useState(0);
  const [foodTiming, setFoodTiming] = useState<"none" | "with_food" | "iftar" | "suhoor">("none");
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (target) {
      const savedTimes = "times_per_day" in target ? target.times_per_day : 1;
      const savedPrescriptionTimes =
        "prescribed_times" in target && target.prescribed_times?.length
          ? target.prescribed_times
          : [];
      setTimes(savedTimes);
      setInstructions("instructions" in target ? target.instructions : "");
      setPrescribedTimes(
        Array.from({ length: savedTimes }, (_, index) => savedPrescriptionTimes[index] ?? ""),
      );
      const savedSpacing =
        "prescription_minimum_spacing_min" in target
          ? target.prescription_minimum_spacing_min
          : null;
      setSpacingEnabled(savedSpacing != null);
      setSpacingHours(Math.floor((savedSpacing ?? 300) / 60));
      setSpacingMinutes((savedSpacing ?? 300) % 60);
      setFoodTiming(
        "prescription_food_timing" in target ? (target.prescription_food_timing ?? "none") : "none",
      );
      setConfirmed(
        "prescription_constraints_confirmed" in target
          ? Boolean(target.prescription_constraints_confirmed)
          : false,
      );
    }
  }, [target]);

  const updatePrescribedTime = (index: number, value: string) => {
    setPrescribedTimes((current) =>
      current.map((time, timeIndex) => (timeIndex === index ? value : time)),
    );
  };
  const minimumSpacing = spacingEnabled ? spacingHours * 60 + spacingMinutes : null;
  const invalidSpacing = spacingEnabled && (minimumSpacing == null || minimumSpacing < 15);

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("add_dialog_title")}</DialogTitle>
          <DialogDescription>{t("add_dialog_sub")}</DialogDescription>
        </DialogHeader>

        {target && (
          <div className="rounded-lg border border-primary/15 bg-primary/5 p-3 text-sm font-semibold">
            {target.display_name}
          </div>
        )}

        <div className="grid gap-5 pt-2">
          <div className="space-y-2">
            <Label className="text-sm font-semibold">{t("times_per_day")}</Label>
            <Input
              type="number"
              min={1}
              max={12}
              value={times}
              onChange={(event) => {
                const nextTimes = Math.max(1, Math.min(12, Number(event.target.value) || 1));
                setTimes(nextTimes);
                setPrescribedTimes((current) =>
                  Array.from({ length: nextTimes }, (_, index) => current[index] ?? ""),
                );
              }}
              className="h-12 text-base"
            />
          </div>
          <div className="space-y-3">
            <div>
              <Label className="text-sm font-semibold">Exact times on the prescription</Label>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Optional. Add these only when the prescription gives a specific clock time.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {prescribedTimes.map((value, index) => (
                <label
                  key={index}
                  className="flex items-center gap-3 rounded-md border border-border bg-muted/20 p-3"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
                    {index + 1}
                  </span>
                  <span className="sr-only">Dose {index + 1} time</span>
                  <Input
                    type="time"
                    value={value}
                    aria-label={`Dose ${index + 1} prescription time`}
                    onChange={(event) => updatePrescribedTime(index, event.currentTarget.value)}
                    onInput={(event) => updatePrescribedTime(index, event.currentTarget.value)}
                    className="h-10 min-w-0 text-base"
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-semibold">{t("instructions")}</Label>
            <Input
              value={instructions}
              onChange={(event) => setInstructions(event.target.value)}
              placeholder="With food / at night"
              className="h-12 text-base"
            />
          </div>
          <section className="rounded-lg border border-primary/20 bg-primary/[0.035] p-4 sm:p-5">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                Timing written on your prescription
              </h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Use these boxes only when the current prescription or dispensing label says so.
                HILAL uses the structured fields below, never the free-text notes box, for its fast
                check.
              </p>
            </div>

            <label className="mt-4 flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-border bg-card px-3 py-2.5">
              <Checkbox
                checked={spacingEnabled}
                onCheckedChange={(checked) => setSpacingEnabled(checked === true)}
              />
              <span className="text-sm font-semibold">A minimum gap is written between doses</span>
            </label>

            {spacingEnabled && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="spacing-hours">Hours</Label>
                  <Input
                    id="spacing-hours"
                    type="number"
                    min={0}
                    max={23}
                    value={spacingHours}
                    onChange={(event) =>
                      setSpacingHours(Math.max(0, Math.min(23, Number(event.target.value) || 0)))
                    }
                    className="h-12 text-base"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="spacing-minutes">Minutes</Label>
                  <Input
                    id="spacing-minutes"
                    type="number"
                    min={0}
                    max={59}
                    value={spacingMinutes}
                    onChange={(event) =>
                      setSpacingMinutes(Math.max(0, Math.min(59, Number(event.target.value) || 0)))
                    }
                    className="h-12 text-base"
                  />
                </div>
              </div>
            )}

            <div className="mt-4 space-y-1.5">
              <Label htmlFor="prescription-food-timing">Meal instruction</Label>
              <select
                id="prescription-food-timing"
                value={foodTiming}
                onChange={(event) =>
                  setFoodTiming(event.target.value as "none" | "with_food" | "iftar" | "suhoor")
                }
                className="h-12 w-full rounded-md border border-input bg-card px-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
              >
                <option value="none">No meal instruction is written</option>
                <option value="with_food">Take with food</option>
                <option value="iftar">Take with the iftar meal</option>
                <option value="suhoor">Take with the suhoor meal</option>
              </select>
            </div>

            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-md border border-border bg-card px-3 py-3">
              <Checkbox
                className="mt-0.5"
                checked={confirmed}
                onCheckedChange={(checked) => setConfirmed(checked === true)}
              />
              <span className="text-sm leading-6 text-foreground/80">
                I copied the frequency and timing above from my current prescription or dispensing
                label.
              </span>
            </label>
            {confirmed && !target?.solver_eligible && !spacingEnabled && foodTiming === "none" && (
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                This medicine can still be saved and reminded. To include it in the mathematical
                fast check, record a minimum gap or meal instruction only if one is written.
              </p>
            )}
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            disabled={invalidSpacing}
            onClick={() =>
              onSave({
                times_per_day: times,
                instructions,
                prescribed_times: prescribedTimes.filter(Boolean),
                prescription_minimum_spacing_min: minimumSpacing,
                prescription_food_timing: foodTiming,
                prescription_constraints_confirmed: confirmed,
              })
            }
          >
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
