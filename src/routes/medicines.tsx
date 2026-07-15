import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type Calibration, type MedicineSearchResult } from "@/lib/api";
import { useApp } from "@/store";
import { useI18n } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { cn } from "@/lib/utils";
import { ExternalLink, X, Info, Check } from "lucide-react";

export const Route = createFileRoute("/medicines")({
  head: () => ({
    meta: [
      { title: "Medicines — HILAL Rx" },
      {
        name: "description",
        content: "Add exactly what your doctor prescribed. HILAL never changes a dose.",
      },
    ],
  }),
  component: Medicines,
});

function useDebounced<T>(v: T, ms = 250) {
  const [s, setS] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setS(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return s;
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
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);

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

  const search = useQuery({
    queryKey: ["search", dq],
    queryFn: () => api.searchMedicines(dq),
    enabled: dq.trim().length >= 2,
    staleTime: 30_000,
  });

  const [openId, setOpenId] = useState<string | null>(null);
  const [addTarget, setAddTarget] = useState<MedicineSearchResult | null>(null);

  return (
    <div className="space-y-10">
      <section className="space-y-3">
        <h1 className="text-3xl md:text-4xl font-semibold tracking-tight text-primary">
          {t("what_taking")}
        </h1>
        <p className="max-w-2xl text-base text-muted-foreground leading-relaxed">
          {t("what_taking_sub")}
        </p>
      </section>

      <section className="hairline space-y-3 rounded-md bg-card/60 p-5">
        <div className="mono text-[10px] uppercase tracking-widest text-muted-foreground">
          {t("demo_section_label")}
        </div>
        <p className="text-sm text-muted-foreground">{t("demo_section_sub")}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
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
          >
            {t("demo_clean")}
          </Button>
          <Button
            variant="outline"
            size="sm"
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
          >
            {t("demo_pharmacist")}
          </Button>
          <Button
            variant="outline"
            size="sm"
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
          >
            {t("demo_impossible")}
          </Button>
        </div>
      </section>

      <section className="space-y-4">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("search_placeholder")}
          className="h-12 bg-card text-base"
        />

        <div className="space-y-2">
          {search.isFetching && (
            <p className="mono text-xs text-muted-foreground">{t("loading")}</p>
          )}
          {dq.length >= 2 &&
            search.data &&
            search.data.results.length === 0 &&
            !search.isFetching && (
              <p className="text-sm text-muted-foreground">{t("no_results")}</p>
            )}
          {search.data?.results.map((r) => (
            <ResultCard
              key={r.id}
              r={r}
              onOpen={() => setOpenId(r.id)}
              onAdd={() => setAddTarget(r)}
            />
          ))}
        </div>
      </section>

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

      <section className="space-y-4">
        <h2 className="mono text-xs uppercase tracking-widest text-muted-foreground">
          {t("my_list")} <span className="ms-1">({medicines.length})</span>
        </h2>
        {medicines.length === 0 ? (
          <p className="hairline rounded-md bg-card/50 p-6 text-sm text-muted-foreground">
            {t("empty_list")}
          </p>
        ) : (
          <ul className="space-y-2">
            {medicines.map((m) => (
              <li
                key={m.id}
                className="hairline flex items-start justify-between gap-4 rounded-md bg-card p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-foreground">{m.display_name}</div>
                  <div className="mono mt-1 text-xs text-muted-foreground">
                    {m.times_per_day}× / day
                    {m.instructions ? ` · ${m.instructions}` : ""}
                  </div>
                </div>
                <button
                  onClick={() => removeMedicine(m.id)}
                  className="text-muted-foreground hover:text-destructive"
                  aria-label={t("remove")}
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex justify-end pt-4">
          <Button
            size="lg"
            className="h-12 px-8"
            disabled={medicines.length === 0}
            onClick={() => {
              setDemoIds(null);
              navigate({ to: "/result" });
            }}
          >
            {t("check_my_fast")}
          </Button>
        </div>
      </section>
    </div>
  );
}

function ResultCard({
  r,
  onOpen,
  onAdd,
}: {
  r: MedicineSearchResult;
  onOpen: () => void;
  onAdd: () => void;
}) {
  const { t } = useI18n();
  const verified = r.verification_status === "VERIFIED";
  const sourceReviewed = r.verification_status === "SOURCE_REVIEWED";
  const provenanceLabel = verified
    ? t("verified")
    : sourceReviewed
      ? t("source_reviewed")
      : t("pharmacist_verify");
  return (
    <div className="hairline rounded-md bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <button onClick={onOpen} className="min-w-0 flex-1 text-start">
          <div className="font-medium text-foreground leading-snug">{r.display_name}</div>
          <div className="mono mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] uppercase tracking-wider text-muted-foreground">
            {r.route && <span>{r.route}</span>}
            {r.form && <span>{r.form}</span>}
            {r.strengths && r.strengths.length > 0 && <span>{r.strengths.join(" · ")}</span>}
          </div>
        </button>
        <Button
          size="sm"
          variant="outline"
          onClick={onAdd}
          className="shrink-0"
          disabled={!r.solver_eligible}
        >
          {t("add_to_list")}
        </Button>
      </div>

      {!r.solver_eligible && (
        <p className="mono mt-2 text-[11px] text-muted-foreground">{t("ref_only_no_schedule")}</p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <span
          className={cn(
            "mono inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] uppercase tracking-widest",
            verified
              ? "bg-[color-mix(in_oklab,var(--verified)_15%,transparent)] text-[color:var(--verified)]"
              : sourceReviewed
                ? "bg-primary/10 text-primary"
                : "bg-[color-mix(in_oklab,var(--warn)_15%,transparent)] text-[color:var(--warn)]",
          )}
        >
          {verified || sourceReviewed ? (
            <Check className="h-3 w-3" />
          ) : (
            <Info className="h-3 w-3" />
          )}
          {provenanceLabel}
        </span>

        {r.solver_eligible ? (
          <span className="mono inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] uppercase tracking-widest text-primary">
            {t("solver_ok")}
          </span>
        ) : (
          <span className="mono inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] tracking-wide text-muted-foreground">
            {t("solver_no")}
          </span>
        )}
      </div>
    </div>
  );
}

function ClinicalSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ["clinical", id],
    queryFn: () => api.clinical(id!),
    enabled: !!id,
  });

  const src = q.data?.sections.find((s) => s.source)?.source;

  return (
    <Sheet open={!!id} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="text-primary">{q.data?.display_name ?? t("loading")}</SheetTitle>
          <SheetDescription className="text-xs">{t("ref_note")}</SheetDescription>
        </SheetHeader>

        {q.data && (
          <div className="mt-6 space-y-4">
            <Accordion type="multiple" className="w-full">
              {q.data.sections.map((s) => (
                <AccordionItem key={s.id} value={s.id}>
                  <AccordionTrigger className="text-sm font-medium">
                    <span className="flex items-center gap-2">
                      {s.title}
                      {s.smpc_section && (
                        <span className="mono text-[10px] uppercase tracking-widest text-muted-foreground">
                          §{s.smpc_section}
                        </span>
                      )}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>
                    {s.available && s.items.length > 0 ? (
                      <ul className="space-y-2 text-sm leading-relaxed text-foreground">
                        {s.items.map((it, i) => (
                          <li key={i} className="ps-3 border-s border-sand-deep">
                            {it}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground italic">
                        {s.unavailable_reason || "—"}
                      </p>
                    )}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>

            {src && (
              <div className="hairline mt-4 rounded-md bg-sand/30 p-4 text-xs">
                <a
                  href={src.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  {t("view_source")} <ExternalLink className="h-3 w-3" />
                </a>
                <div className="mono mt-2 text-[10px] uppercase tracking-widest text-muted-foreground">
                  {t("reviewed")}: {src.document_last_updated}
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
  onSave: (d: { times_per_day: number; instructions: string }) => void;
}) {
  const { t } = useI18n();
  const [times, setTimes] = useState(1);
  const [inst, setInst] = useState("");

  useEffect(() => {
    if (target) {
      setTimes(1);
      setInst("");
    }
  }, [target]);

  return (
    <Dialog open={!!target} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("add_dialog_title")}</DialogTitle>
          <DialogDescription>{t("add_dialog_sub")}</DialogDescription>
        </DialogHeader>

        {target && (
          <div className="hairline rounded-md bg-sand/30 p-3 text-sm">
            <div className="font-medium">{target.display_name}</div>
          </div>
        )}

        <div className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label className="mono text-xs uppercase tracking-widest text-muted-foreground">
              {t("times_per_day")}
            </Label>
            <Input
              type="number"
              min={1}
              max={12}
              value={times}
              onChange={(e) => setTimes(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
              className="mono h-11"
            />
          </div>
          <div className="space-y-2">
            <Label className="mono text-xs uppercase tracking-widest text-muted-foreground">
              {t("instructions")}
            </Label>
            <Input
              value={inst}
              onChange={(e) => setInst(e.target.value)}
              placeholder="with food · at night · empty stomach…"
              className="h-11"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={() => onSave({ times_per_day: times, instructions: inst })}>
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
