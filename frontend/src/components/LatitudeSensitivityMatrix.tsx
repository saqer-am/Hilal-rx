import { useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Globe2, LoaderCircle, Play, TriangleAlert } from "lucide-react";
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
          "border-[color:color-mix(in_oklab,var(--verified)_35%,transparent)] bg-[color:color-mix(in_oklab,var(--verified)_12%,white)] text-[color:var(--verified)]",
      };
    case "TIGHT_FIT":
      return {
        label: "TIGHT FIT",
        className:
          "border-[color:color-mix(in_oklab,var(--warn)_40%,transparent)] bg-[color:color-mix(in_oklab,var(--warn)_12%,white)] text-[color:var(--warn)]",
      };
    case "PHASE_TRANSITION":
      return {
        label: "PHASE TRANSITION",
        className:
          "border-[color:color-mix(in_oklab,var(--warn)_45%,transparent)] bg-[color:color-mix(in_oklab,var(--warn)_14%,white)] text-[color:var(--warn)]",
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
  const [matrix, setMatrix] = useState<SensitivityMatrixResponse | null>(null);

  const presetsQuery = useQuery({
    queryKey: ["sensitivity-presets"],
    queryFn: api.sensitivityPresets,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const presets = presetsQuery.data?.presets ?? [];

  const runMutation = useMutation({
    mutationFn: async () => {
      const preset = presets.find((p) => p.id === selectedPresetId);
      if (preset) {
        return fetchSensitivityMatrix({
          start_date: preset.start_date,
          days: preset.days,
          cities: preset.cities,
          medication_ids: preset.medication_ids,
          demo_mode: preset.demo_mode,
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
    onSuccess: (data) => {
      setMatrix(data);
    },
  });

  return (
    <section
      className="instrument-panel overflow-hidden rounded-lg"
      aria-labelledby={headingId}
      data-print-hide
    >
      <div className="flex flex-col gap-4 border-b border-border bg-secondary/35 px-5 py-5 sm:flex-row sm:items-center sm:justify-between md:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Globe2 className="h-5 w-5" />
          </span>
          <div>
            <h2 id={headingId} className="text-lg font-semibold text-foreground">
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
            className="h-10 rounded-md border border-input bg-card px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="active">Current Regimen ({startDate})</option>
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {lang === "ar" ? preset.label_ar : preset.label}
              </option>
            ))}
          </select>

          <Button
            type="button"
            onClick={() => runMutation.mutate()}
            disabled={runMutation.isPending}
            className="h-10 gap-2"
          >
            {runMutation.isPending ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            {runMutation.isPending ? t("sensitivity_running") : t("sensitivity_run")}
          </Button>
        </div>
      </div>

      {runMutation.error && (
        <div className="flex items-center gap-2 border-b border-destructive/20 bg-destructive/8 px-5 py-3 text-sm text-destructive md:px-6">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          <span>{(runMutation.error as Error).message}</span>
        </div>
      )}

      {matrix ? (
        <div className="p-5 md:p-6">
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={headingId}
            className="max-h-[460px] overflow-auto rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="w-full border-collapse text-start text-sm">
              <caption className="sr-only">
                {`${t("sensitivity_title")} — ${matrix.start_date}, ${matrix.days} ${t("days")}`}
              </caption>
              <thead>
                <tr className="border-b border-border bg-secondary/95 text-xs uppercase text-muted-foreground">
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-secondary/95 px-4 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_city")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-secondary/95 px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_phase")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-secondary/95 px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_feasible_days")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-secondary/95 px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_first_failure")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-secondary/95 px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_window_range")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-secondary/95 px-3 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_min_slack")}
                  </th>
                  <th
                    scope="col"
                    className="sticky inset-block-start-0 z-10 bg-secondary/95 px-4 py-3 text-start font-semibold backdrop-blur-xs"
                  >
                    {t("sensitivity_heatmap")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {matrix.cities.map((city) => {
                  const badge = phaseBadge(city.phase_label);
                  return (
                    <tr key={city.city} className="hover:bg-muted/30">
                      <th
                        scope="row"
                        className="whitespace-nowrap px-4 py-3 text-start font-semibold text-foreground"
                      >
                        <div>{city.city}</div>
                        <div
                          className="mono text-[11px] font-normal text-muted-foreground"
                          dir="ltr"
                        >
                          {city.lat.toFixed(2)}°N · {city.method}
                        </div>
                      </th>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span
                          className={`mono inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="mono whitespace-nowrap px-3 py-3 font-semibold text-foreground">
                        {city.feasible_days} / {city.days_evaluated}
                      </td>
                      <td className="mono whitespace-nowrap px-3 py-3 text-muted-foreground">
                        {city.first_failure_day
                          ? `${t("result_day")} ${city.first_failure_day}`
                          : "—"}
                      </td>
                      <td
                        className="mono whitespace-nowrap px-3 py-3 text-xs text-foreground"
                        dir="ltr"
                      >
                        {formatMinutes(city.min_eating_window_min)} –{" "}
                        {formatMinutes(city.max_eating_window_min)}
                      </td>
                      <td className="mono whitespace-nowrap px-3 py-3 text-xs text-muted-foreground">
                        {city.feasible_days > 0 ? `${city.min_slack_min} ${t("min")}` : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <div
                          className="flex min-w-[210px] items-center gap-0.5"
                          role="list"
                          aria-label={`${city.city} daily feasibility`}
                        >
                          {city.days.map((day) => {
                            const cellColor = !day.feasible
                              ? "bg-destructive/80"
                              : day.fit_status === "TIGHT"
                                ? "bg-[color:var(--warn)]"
                                : "bg-[color:var(--verified)]";
                            return (
                              <span
                                key={day.day_index}
                                role="listitem"
                                className={`h-5 flex-1 rounded-[2px] ${cellColor}`}
                                title={`${city.city} Day ${day.day_index} (${day.date}): ${day.solver_status}, window ${formatMinutes(day.eating_window_min)}, slack ${day.min_slack_min}m`}
                              />
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-5 text-muted-foreground">{matrix.notice}</p>
        </div>
      ) : (
        <div className="px-5 py-4 text-sm text-muted-foreground md:px-6">
          {t("sensitivity_sub")}
        </div>
      )}
    </section>
  );
}
