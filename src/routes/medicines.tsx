import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  FlaskConical,
  Info,
  LoaderCircle,
  Pill,
  Search,
  ShieldCheck,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { api, type Calibration, type MedicineSearchResult } from "@/lib/api";
import { useApp } from "@/store";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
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
    setDemoIds,
  } = useApp();
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [addTarget, setAddTarget] = useState<MedicineSearchResult | null>(null);
  const debouncedQuery = useDebounced(query);

  const search = useQuery({
    queryKey: ["search", debouncedQuery],
    queryFn: () => api.searchMedicines(debouncedQuery),
    enabled: debouncedQuery.trim().length >= 2,
    staleTime: 30_000,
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
          <div className="grid flex-1 gap-2 sm:grid-cols-3">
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
          </div>
        </div>
      </section>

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
                  Exact products with visible evidence status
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
                onOpen={() => setOpenId(result.id)}
                onAdd={() => setAddTarget(result)}
              />
            ))}
          </div>
        </section>

        <aside className="instrument-panel overflow-hidden rounded-lg lg:sticky lg:top-24">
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
                Solver-eligible products will appear here.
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
                    <div className="mono mt-1 text-[10px] text-muted-foreground">
                      {medicine.times_per_day}x / day
                      {medicine.instructions ? ` / ${medicine.instructions}` : ""}
                    </div>
                  </div>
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
  tone: "good" | "warn" | "bad";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-16 items-center gap-3 rounded-lg border border-border bg-card px-3 py-3 text-start shadow-sm transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md"
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-md",
          tone === "good" && "bg-verified/10 text-verified",
          tone === "warn" && "bg-warn/10 text-warn",
          tone === "bad" && "bg-destructive/10 text-destructive",
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-bold text-foreground">{label}</span>
        <span className="mono mt-0.5 block text-[9px] text-muted-foreground">{detail}</span>
      </span>
      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
    </button>
  );
}

function ResultCard({
  result,
  onOpen,
  onAdd,
}: {
  result: MedicineSearchResult;
  onOpen: () => void;
  onAdd: () => void;
}) {
  const { t } = useI18n();
  const verified = result.verification_status === "VERIFIED";
  const sourceReviewed = result.verification_status === "SOURCE_REVIEWED";
  const provenanceLabel = verified
    ? t("verified")
    : sourceReviewed
      ? t("source_reviewed")
      : t("pharmacist_verify");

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
          variant={result.solver_eligible ? "default" : "outline"}
          onClick={onAdd}
          className="shrink-0"
          disabled={!result.solver_eligible}
        >
          {t("add_to_list")}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/25 px-4 py-3 sm:px-5">
        <ProvenanceBadge verified={verified} sourceReviewed={sourceReviewed}>
          {provenanceLabel}
        </ProvenanceBadge>
        <span
          className={cn(
            "mono inline-flex items-center gap-1 rounded-md px-2 py-1 text-[9px] uppercase",
            result.solver_eligible ? "bg-cyan/10 text-cyan" : "bg-muted text-muted-foreground",
          )}
        >
          {result.solver_eligible ? <Check className="h-3 w-3" /> : <Info className="h-3 w-3" />}
          {result.solver_eligible ? t("solver_ok") : t("solver_no")}
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="ms-auto inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
        >
          Evidence <ArrowRight className="h-3 w-3" />
        </button>
      </div>
      {!result.solver_eligible && (
        <p className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground sm:px-5">
          {t("ref_only_no_schedule")}
        </p>
      )}
    </article>
  );
}

function ProvenanceBadge({
  verified,
  sourceReviewed,
  children,
}: {
  verified: boolean;
  sourceReviewed: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "mono inline-flex items-center gap-1 rounded-md px-2 py-1 text-[9px] uppercase",
        verified && "bg-verified/10 text-verified",
        sourceReviewed && "bg-primary/10 text-primary",
        !verified && !sourceReviewed && "bg-warn/10 text-warn",
      )}
    >
      {verified || sourceReviewed ? <Check className="h-3 w-3" /> : <Info className="h-3 w-3" />}
      {children}
    </span>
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
                  {t("reviewed")}: {source.document_last_updated}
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
  target: MedicineSearchResult | null;
  onClose: () => void;
  onSave: (data: { times_per_day: number; instructions: string }) => void;
}) {
  const { t } = useI18n();
  const [times, setTimes] = useState(1);
  const [instructions, setInstructions] = useState("");

  useEffect(() => {
    if (target) {
      setTimes(1);
      setInstructions("");
    }
  }, [target]);

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("add_dialog_title")}</DialogTitle>
          <DialogDescription>{t("add_dialog_sub")}</DialogDescription>
        </DialogHeader>

        {target && (
          <div className="rounded-lg border border-primary/15 bg-primary/5 p-3 text-sm font-semibold">
            {target.display_name}
          </div>
        )}

        <div className="grid gap-4 pt-2 sm:grid-cols-2">
          <div className="space-y-2">
            <Label className="mono text-[9px] uppercase text-muted-foreground">
              {t("times_per_day")}
            </Label>
            <Input
              type="number"
              min={1}
              max={12}
              value={times}
              onChange={(event) =>
                setTimes(Math.max(1, Math.min(12, Number(event.target.value) || 1)))
              }
              className="mono h-11"
            />
          </div>
          <div className="space-y-2">
            <Label className="mono text-[9px] uppercase text-muted-foreground">
              {t("instructions")}
            </Label>
            <Input
              value={instructions}
              onChange={(event) => setInstructions(event.target.value)}
              placeholder="With food / at night"
              className="h-11"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={() => onSave({ times_per_day: times, instructions })}>
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
