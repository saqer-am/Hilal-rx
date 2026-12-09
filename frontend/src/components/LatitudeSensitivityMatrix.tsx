import { useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Globe2, LoaderCircle, RefreshCw, ChartNoAxesColumn, TriangleAlert } from "lucide-react";
import {
  api,
  fetchSensitivityMatrix,
  type ScanBody,
  type SensitivityCityRow,
  type SensitivityMatrixResponse,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";

interface LatitudeSensitivityMatrixProps {
  startDate: string;
  days: number;
  medicationIds: string[];
  prescriptionRules: ScanBody["prescription_rules"];
  demoMode: boolean;
}

const DEFAULT_CITIES = ["Riyadh", "Makkah", "Cairo", "London", "Glasgow", "Tromso"];

const CITY_DISPLAY_NAMES: Record<string, string> = {
  Tromso: "Tromsø",
};

function displayCityName(city: string): string {
  return CITY_DISPLAY_NAMES[city] ?? city;
}

function formatMinutes(mins: number): string {
  if (!mins) return "0m";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function phaseBadge(phase: SensitivityCityRow["phase_label"]) {
  switch (phase) {
    case "ALL_FEASIBLE":
      return {
        label: "ALL FEASIBLE",
        className:
          "border-[color:color-mix(in_oklab,var(--verified)_35%,transparent)] bg-[color:color-mix(in_oklab,var(--verified)_12%,transparent)] text-[color:var(--verified)]",
      };
    case "TIGHT_FIT":
      return {
        label: "TIGHT FIT",
        className:
          "border-[color:color-mix(in_oklab,var(--brass)_45%,transparent)] bg-[color:color-mix(in_oklab,var(--brass)_13%,transparent)] text-[color:var(--brass-ink)]",
      };
    case "PHASE_TRANSITION":
      return {
        label: "PHASE TRANSITION",
        className:
          "border-[color:color-mix(in_oklab,var(--brass)_50%,transparent)] bg-[color:color-mix(in_oklab,var(--brass)_16%,transparent)] text-[color:var(--brass-ink)]",
      };
    case "INFEASIBLE":
      return {
        label: "INFEASIBLE",
        className: "border-destructive/35 bg-destructive/10 text-destructive",
      };
  }
}

export function LatitudeSensitivityMatrix({
  startDate,
  days,
  medicationIds,
  prescriptionRules,
  demoMode,
}: LatitudeSensitivityMatrixProps) {
  const { t, lang } = useI18n();
  const headingId = useId();
  const [selectedPresetId, setSelectedPresetId] = useState<string>("active");

  const presetsQuery = useQuery({
    queryKey: ["sensitivity-presets"],
    queryFn: api.sensitivityPresets,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const presets = presetsQuery.data?.presets ?? [];
  const selectedPreset = presets.find((p) => p.id === selectedPresetId);
  const hasActiveRegimen = medicationIds.length + (prescriptionRules?.length ?? 0) > 0;
  const queryEnabled = selectedPresetId === "active" ? hasActiveRegimen : Boolean(selectedPreset);

  const matrixQuery = useQuery<SensitivityMatrixResponse>({
    queryKey:
      selectedPresetId === "active"
        ? [
            "sensitivity-matrix",
            "active",
            startDate,
            days,
            medicationIds,
            prescriptionRules,
            demoMode,
          ]
        : ["sensitivity-matrix", "preset", selectedPresetId],
    queryFn: async () => {
      if (selectedPreset) {
        return fetchSensitivityMatrix({
          start_date: selectedPreset.start_date,
          days: selectedPreset.days,
          cities: selectedPreset.cities,
          medication_ids: selectedPreset.medication_ids,
          demo_mode: selectedPreset.demo_mode,
        });
      }
      return fetchSensitivityMatrix({
        start_date: startDate,
        days: Math.min(40, Math.max(1, days)),
        cities: DEFAULT_CITIES,
        medication_ids: medicationIds,
        prescription_rules: prescriptionRules,
        demo_mode: demoMode,
      });
    },
    enabled: queryEnabled,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const matrix = matrixQuery.data;

  const phaseTakeaway = useMemo(() => {
    if (!matrix || matrix.cities.length === 0) return null;
    const allFeasibleCities = matrix.cities.filter((c) => c.feasible_days === c.days_evaluated);
    const failingCities = matrix.cities.filter((c) => c.feasible_days < c.days_evaluated);
    const minWindow = Math.min(...matrix.cities.map((c) => c.min_eating_window_min));

    if (allFeasibleCities.length === matrix.cities.length) {
      return {
        tone: "verified" as const,
        text: t("sensitivity_takeaway_all", {
          days: matrix.days,
          tightest: formatMinutes(minWindow),
        }),
      };
    }
    if (allFeasibleCities.length === 0) {
      return {
        tone: "conflict" as const,
        text: t("sensitivity_takeaway_none", { days: matrix.days }),
      };
    }
    return {
      tone: "brass" as const,
      text: t("sensitivity_takeaway_mixed", {
        feasibleCount: allFeasibleCities.length,
        days: matrix.days,
        failingCities: failingCities.map((c) => displayCityName(c.city)).join(", "),
      }),
    };
  }, [matrix, t]);

  return (
    <section
      className="glass-panel min-w-0 overflow-hidden"
      aria-labelledby={headingId}
      data-print-hide
    >
      <div className="flex flex-col gap-4 border-b border-border bg-secondary/50 px-5 py-5 lg:flex-row lg:items-center lg:justify-between md:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <Globe2 className="h-5 w-5" />
          </span>
          <div>
            <h2 id={headingId} className="font-serif text-lg font-bold text-foreground">
              {t("sensitivity_title")}
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">{t("sensitivity_sub")}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`${headingId}-preset`}>
            {t("sensitivity_preset")}
          </label>
          <select
            id={`${headingId}-preset`}
            value={selectedPresetId}
            onChange={(event) => setSelectedPresetId(event.target.value)}
            className="h-10 max-w-full min-w-0 box-border rounded-md border border-input bg-card px-3 py-0 text-sm font-medium leading-none text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="active">
              {t("sensitivity_current_regimen")} ({startDate})
            </option>
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {lang === "ar" ? preset.label_ar : preset.label}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => void matrixQuery.refetch()}
            disabled={matrixQuery.isFetching || !queryEnabled}
            className="shrink-0 gap-2 bg-card px-4"
          >
            {matrixQuery.isFetching ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {matrixQuery.isFetching ? t("sensitivity_running") : t("sensitivity_run")}
          </Button>
        </div>
      </div>

      {matrixQuery.error && (
        <div className="flex items-center gap-2 border-b border-destructive/20 bg-destructive/8 px-5 py-3 text-sm text-destructive md:px-6">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          <span>{(matrixQuery.error as Error).message}</span>
        </div>
      )}

      {matrix ? (
        <div className="space-y-4 p-5 md:p-6">
          {phaseTakeaway && (
            <div
              className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm font-medium ${
                phaseTakeaway.tone === "verified"
                  ? "border-[color:var(--verified)]/30 bg-[color:color-mix(in_oklab,var(--verified)_8%,transparent)] text-[color:var(--verified)]"
                  : phaseTakeaway.tone === "conflict"
                    ? "border-destructive/30 bg-destructive/8 text-destructive"
                    : "border-[color:var(--brass)]/40 bg-[color:color-mix(in_oklab,var(--brass)_10%,transparent)] text-[color:var(--brass-ink)]"
              }`}
            >
              <ChartNoAxesColumn className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{phaseTakeaway.text}</span>
            </div>
          )}

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={headingId}
            className="matrix-region max-w-full overflow-x-auto rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="sensitivity-table w-full border-collapse text-start text-sm">
              <caption className="sr-only">
                {`${t("sensitivity_title")} — ${matrix.start_date}, ${matrix.days} ${t("days")}`}
              </caption>
              <thead>
                <tr className="border-b border-border bg-glass-deep text-xs uppercase text-muted-foreground">
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-glass-deep px-4 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_city")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-glass-deep px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_phase")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-glass-deep px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_feasible_days")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-glass-deep px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_first_failure")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-glass-deep px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_window_range")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-glass-deep px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_min_slack")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-glass-deep px-4 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_heatmap")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {matrix.cities.map((city) => {
                  const badge = phaseBadge(city.phase_label);
                  return (
                    <tr key={city.city} className="hover:bg-wash/50 focus-within:bg-wash/50">
                      <th
                        scope="row"
                        className="whitespace-nowrap px-4 py-3 text-start font-semibold text-foreground"
                      >
                        <div>{displayCityName(city.city)}</div>
                        <div
                          className="mono text-[11px] font-normal text-muted-foreground"
                          dir="ltr"
                        >
                          {city.lat.toFixed(2)}°N · {city.method}
                        </div>
                      </th>
                      <td
                        data-label={t("sensitivity_phase")}
                        className="whitespace-nowrap px-3 py-3"
                      >
                        <span
                          className={`mono inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td
                        data-label={t("sensitivity_feasible_days")}
                        className="mono whitespace-nowrap px-3 py-3 font-semibold text-foreground"
                      >
                        {city.feasible_days} / {city.days_evaluated}
                      </td>
                      <td
                        data-label={t("sensitivity_first_failure")}
                        className="mono whitespace-nowrap px-3 py-3 text-muted-foreground"
                      >
                        {city.first_failure_day
                          ? `${t("result_day")} ${city.first_failure_day}`
                          : "—"}
                      </td>
                      <td
                        data-label={t("sensitivity_window_range")}
                        className="mono whitespace-nowrap px-3 py-3 text-xs text-foreground"
                        dir="ltr"
                      >
                        {formatMinutes(city.min_eating_window_min)} –{" "}
                        {formatMinutes(city.max_eating_window_min)}
                      </td>
                      <td
                        data-label={t("sensitivity_min_slack")}
                        className="mono whitespace-nowrap px-3 py-3 text-xs text-muted-foreground"
                      >
                        {city.feasible_days > 0 ? `${city.min_slack_min} ${t("min")}` : "—"}
                      </td>
                      <td data-label={t("sensitivity_heatmap")} className="px-4 py-3">
                        <CityHeatmap city={city} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">{matrix.notice}</p>
        </div>
      ) : matrixQuery.isPending && queryEnabled ? (
        <div className="space-y-3 p-5 md:p-6" role="status">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin text-primary" />
            <span>{t("sensitivity_running")}</span>
          </div>
          <div className="h-44 animate-pulse rounded-lg bg-muted" />
        </div>
      ) : (
        <div className="px-5 py-4 text-sm text-muted-foreground md:px-6">
          {t("sensitivity_sub")}
        </div>
      )}
    </section>
  );
}

function CityHeatmap({ city }: { city: SensitivityCityRow }) {
  const { t, lang } = useI18n();
  const [selected, setSelected] = useState(0);
  if (!city.days.length) return null;
  const index = Math.min(selected, city.days.length - 1);
  const day = city.days[index];
  const label = `${day.date} · ${day.solver_status} · ${t("timeline_eating_window")} ${formatMinutes(day.eating_window_min)} · ${t("sensitivity_min_slack")} ${day.min_slack_min} ${t("min")}`;
  return (
    <div className="min-w-0" dir="ltr">
      <div className="relative flex h-6 items-stretch gap-px rounded focus-within:outline-2 focus-within:outline-primary">
        {city.days.map((d, i) => (
          <span
            key={d.day_index}
            aria-hidden
            className={`min-w-0 flex-1 rounded-sm ${!d.feasible ? "bg-destructive" : d.fit_status === "TIGHT" ? "bg-brass" : "bg-verified"} ${i === index ? "ring-1 ring-offset-1 ring-foreground ring-offset-glass-deep" : "opacity-70"}`}
          />
        ))}
        <input
          className="absolute inset-0 h-full w-full cursor-crosshair opacity-0"
          type="range"
          min={0}
          max={city.days.length - 1}
          value={index}
          onChange={(e) => setSelected(Number(e.target.value))}
          aria-label={`${displayCityName(city.city)} · ${t("sensitivity_heatmap")}`}
          aria-valuetext={label}
          title={label}
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse") return;
            const rect = e.currentTarget.getBoundingClientRect();
            setSelected(
              Math.max(
                0,
                Math.min(
                  city.days.length - 1,
                  Math.floor(((e.clientX - rect.left) * city.days.length) / rect.width),
                ),
              ),
            );
          }}
        />
      </div>
      <div
        className="mono mt-2 text-[10px] text-muted-foreground"
        dir={lang === "ar" ? "rtl" : "ltr"}
      >
        {t("result_day")} {day.day_index} · {day.solver_status}
      </div>
    </div>
  );
}
