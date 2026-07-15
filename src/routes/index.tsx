import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/store";
import { useI18n } from "@/lib/i18n";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChevronDown } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Calibrate — HILAL Rx" },
      {
        name: "description",
        content:
          "Set your city, calculation method and mosque offsets. HILAL derives every day's eating window from this.",
      },
    ],
  }),
  component: Calibrate,
});

function fmtMin(n: number, unit: string) {
  const h = Math.floor(n / 60);
  const m = n % 60;
  return `${h}h ${m.toString().padStart(2, "0")}${unit ? ` ${unit}` : "m"}`;
}

function Sparkline({ values }: { values: number[] }) {
  const path = useMemo(() => {
    if (values.length < 2) return "";
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const w = 320,
      h = 56;
    return values
      .map((v, i) => {
        const x = (i / (values.length - 1)) * w;
        const y = h - ((v - min) / range) * h;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [values]);

  return (
    <svg viewBox="0 0 320 56" className="w-full h-14" preserveAspectRatio="none">
      <path d={path} fill="none" stroke="var(--primary)" strokeWidth="1.5" />
    </svg>
  );
}

function Calibrate() {
  const { t } = useI18n();
  const nav = useNavigate();
  const { calibration, start_date, days, setCalibration, setStartDate, setDays } = useApp();

  const cities = useQuery({ queryKey: ["cities"], queryFn: api.cities });
  const methods = useQuery({ queryKey: ["methods"], queryFn: api.methods });

  const preview = useQuery({
    queryKey: [
      "calibration-preview",
      calibration.city,
      calibration.method,
      calibration.fajr_offset_min,
      calibration.maghrib_offset_min,
      start_date,
      days,
    ],
    queryFn: () => api.calibrationPreview(calibration, start_date, days),
    enabled: !!calibration.city && !!calibration.method && !!start_date && days > 0,
    staleTime: 30_000,
  });

  const [openOffsets, setOpenOffsets] = useState(false);

  return (
    <div className="space-y-12">
      <section className="space-y-3">
        <h1 className="text-3xl md:text-4xl font-semibold tracking-tight text-primary">
          {t("set_once")}
        </h1>
        <p className="max-w-2xl text-base text-muted-foreground leading-relaxed">
          {t("set_once_sub")}
        </p>
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <Label className="mono text-xs uppercase tracking-widest text-muted-foreground">
            {t("city")}
          </Label>
          <Select
            value={calibration.city}
            onValueChange={(v) => {
              const c = cities.data?.find((x) => x.city === v);
              setCalibration({
                city: v,
                method: c?.default_method ?? calibration.method,
              });
            }}
          >
            <SelectTrigger className="h-11 bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {cities.data?.map((c) => (
                <SelectItem key={c.city} value={c.city}>
                  {c.city}
                  <span className="mono ms-2 text-xs text-muted-foreground">
                    {c.default_method}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label className="mono text-xs uppercase tracking-widest text-muted-foreground">
            {t("method")}
          </Label>
          <Select value={calibration.method} onValueChange={(v) => setCalibration({ method: v })}>
            <SelectTrigger className="h-11 bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {methods.data?.map((m) => (
                <SelectItem key={m} value={m} className="mono">
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label className="mono text-xs uppercase tracking-widest text-muted-foreground">
            {t("start_date")}
          </Label>
          <Input
            type="date"
            value={start_date}
            onChange={(e) => setStartDate(e.target.value)}
            className="h-11 mono bg-card"
          />
        </div>

        <div className="space-y-2">
          <Label className="mono text-xs uppercase tracking-widest text-muted-foreground">
            {t("days")}
          </Label>
          <Input
            type="number"
            min={1}
            max={45}
            value={days}
            onChange={(e) => setDays(Math.max(1, Math.min(45, Number(e.target.value) || 1)))}
            className="h-11 mono bg-card"
          />
        </div>
      </section>

      <Collapsible open={openOffsets} onOpenChange={setOpenOffsets}>
        <CollapsibleTrigger className="hairline flex w-full items-center justify-between rounded-md bg-card/60 px-4 py-3 text-sm">
          <span>{t("mosque_differ")}</span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${openOffsets ? "rotate-180" : ""}`}
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="hairline mt-2 space-y-6 rounded-md bg-card/40 p-5">
          {(["fajr_offset_min", "maghrib_offset_min"] as const).map((key) => (
            <div key={key} className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm">
                  {key === "fajr_offset_min" ? t("fajr_offset") : t("maghrib_offset")}
                </Label>
                <span className="mono text-sm text-primary">
                  {calibration[key] > 0 ? "+" : ""}
                  {calibration[key]} {t("min")}
                </span>
              </div>
              <Slider
                min={-60}
                max={60}
                step={1}
                value={[calibration[key]]}
                onValueChange={([v]) => setCalibration({ [key]: v } as never)}
              />
            </div>
          ))}
        </CollapsibleContent>
      </Collapsible>

      <section className="hairline space-y-6 rounded-lg bg-card p-6">
        <div className="flex items-center justify-between">
          <h2 className="mono text-xs uppercase tracking-widest text-muted-foreground">
            {t("live_preview")}
          </h2>
          {preview.isFetching && (
            <span className="mono text-[10px] uppercase tracking-widest text-muted-foreground">
              …
            </span>
          )}
        </div>

        {preview.data ? (
          <>
            <div className="grid gap-6 sm:grid-cols-3">
              <Stat label={t("first_iftar")} value={preview.data.first.maghrib} />
              <Stat label={t("first_suhoor")} value={preview.data.first.fajr} />
              <Stat
                label={t("window_length")}
                value={fmtMin(preview.data.first.eating_window_min, "")}
              />
            </div>

            <div className="hairline rounded-md bg-sand/40 p-4">
              <p className="text-sm leading-relaxed text-foreground">
                {t("shrinks_by", { n: preview.data.window_shrinks_by_min })}
              </p>
              <div className="mt-3">
                <Sparkline values={preview.data.all_days.map((d) => d.eating_window_min)} />
                <div className="mono mt-1 flex justify-between text-[10px] uppercase tracking-widest text-muted-foreground">
                  <span>{preview.data.first.date}</span>
                  <span>{preview.data.last.date}</span>
                </div>
              </div>
            </div>
          </>
        ) : preview.isLoading ? (
          <p className="mono text-xs text-muted-foreground">{t("loading")}</p>
        ) : preview.error ? (
          <p className="text-sm text-destructive">{(preview.error as Error).message}</p>
        ) : null}
      </section>

      <div className="flex justify-end">
        <Button
          size="lg"
          className="h-12 px-8"
          onClick={() => nav({ to: "/medicines" })}
          disabled={!preview.data}
        >
          {t("continue")}
        </Button>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mono text-[10px] uppercase tracking-widest text-muted-foreground">
        {label}
      </div>
      <div className="mono mt-1 text-2xl font-semibold text-primary">{value}</div>
    </div>
  );
}
