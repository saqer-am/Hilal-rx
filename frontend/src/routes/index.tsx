import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useId, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Building2,
  CalendarRange,
  ChevronDown,
  Clock4,
  MapPinned,
  Moon,
  Orbit,
  Sunset,
  Timer,
  RefreshCw,
  Settings2,
  Sunrise,
  type LucideIcon,
} from "lucide-react";
import { StudioConsole } from "@/components/StudioConsole";
import { api, type DayWindow } from "@/lib/api";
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
import { RecruiterSandboxBar } from "@/components/RecruiterSandboxBar";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Calibrate - HILAL Rx" },
      {
        name: "description",
        content:
          "Set your city, calculation method and mosque offsets. HILAL derives every day's eating window from this.",
      },
    ],
  }),
  component: Calibrate,
});

function fmtMin(n: number) {
  const h = Math.floor(n / 60);
  const m = n % 60;
  return `${h}h ${m.toString().padStart(2, "0")}m`;
}

function Sparkline({ nights }: { nights: DayWindow[] }) {
  const id = useId();
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  if (!nights.length) return null;
  const selected = Math.min(index, nights.length - 1);
  const values = nights.map((night) => night.eating_window_min);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (i: number) => (nights.length === 1 ? 50 : 2 + (96 * i) / (nights.length - 1));
  const y = (v: number) => (max === min ? 50 : 83 - (66 * (v - min)) / (max - min));
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ");
  const current = nights[selected];
  return (
    <figure className="rounded-xl border border-border bg-wash/45 p-4">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">
          {t("night")} <b className="mono text-foreground">{selected + 1}</b> ·{" "}
          <bdi className="mono">{current.date}</bdi>
        </span>
        <bdi className="mono font-semibold text-primary">{fmtMin(current.eating_window_min)}</bdi>
      </figcaption>
      <div className="relative mt-3" dir="ltr">
        <svg
          className="block h-28 w-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
        >
          <defs>
            <linearGradient id={id} x2="0" y2="1" gradientUnits="objectBoundingBox">
              <stop stopColor="var(--primary)" stopOpacity=".32" />
              <stop offset="1" stopColor="var(--primary)" stopOpacity=".02" />
            </linearGradient>
          </defs>
          {[17, 50, 83].map((tick) => (
            <line
              key={tick}
              x1="0"
              x2="100"
              y1={tick}
              y2={tick}
              stroke="var(--border)"
              strokeDasharray="3 5"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={`${line} L${x(values.length - 1)},100 L${x(0)},100Z`} fill={`url(#${id})`} />
          <path
            d={line}
            stroke="var(--primary)"
            strokeWidth="2.5"
            fill="none"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={x(selected)}
            x2={x(selected)}
            y1="0"
            y2="100"
            stroke="var(--brass)"
            strokeDasharray="3 4"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span
          className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-glass-top bg-brass shadow-sm"
          style={{ left: `${x(selected)}%`, top: `${y(current.eating_window_min)}%` }}
        />
        {nights.length > 1 && (
          <input
            className="chart-scrubber absolute inset-0 h-full w-full cursor-crosshair opacity-0"
            type="range"
            min={0}
            max={nights.length - 1}
            value={selected}
            onChange={(event) => setIndex(Number(event.target.value))}
            aria-label={t("night_windows")}
            aria-valuetext={`${current.date}, ${fmtMin(current.eating_window_min)}`}
          />
        )}
      </div>
      <div dir="ltr" className="mono mt-1 flex justify-between text-[10px] text-muted-foreground">
        <span>{nights[0].date}</span>
        <span>{nights[nights.length - 1].date}</span>
      </div>
    </figure>
  );
}

function Calibrate() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { calibration, start_date, days, setCalibration, setStartDate, setDays } = useApp();
  const [openOffsets, setOpenOffsets] = useState(false);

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

  const first = preview.data?.first;
  return (
    <div className="page-enter space-y-5">
      <StudioConsole
        title={t("hero_title")}
        description={t("hero_subtitle")}
        badge={
          <>
            <Orbit className="size-4" />
            OR-Tools CP-SAT
          </>
        }
      >
        <div className="relative px-3 pb-3 sm:px-5 sm:pb-5">
          <RecruiterSandboxBar />
        </div>
      </StudioConsole>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label={t("eating_window")}
          icon={Moon}
          value={first ? fmtMin(first.eating_window_min) : "…"}
        />
        <Stat
          label={t("fast_span")}
          icon={Timer}
          value={first ? fmtMin(first.fast_duration_min) : "…"}
        />
        <Stat label={t("iftar_maghrib")} icon={Sunset} value={first?.maghrib ?? "…"} gold />
        <Stat label={t("suhoor_fajr")} icon={Sunrise} value={first?.fajr ?? "…"} gold />
      </div>

      {(cities.error || methods.error) && (
        <section className="rounded-lg border border-destructive/20 bg-destructive/6 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold">{t("locations_failed")}</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {t("check_connection")}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void cities.refetch();
                void methods.refetch();
              }}
            >
              <RefreshCw className="h-4 w-4" /> {t("retry")}
            </Button>
          </div>
        </section>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,.86fr)_minmax(0,1.14fr)]">
        <section className="glass-panel overflow-hidden">
          <div className="flex items-center gap-3 border-b border-border bg-secondary/55 px-5 py-4">
            <span className="studio-icon">
              <MapPinned className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-foreground">{t("calendar_settings")}</h2>
            </div>
          </div>

          <div className="grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <Field label={t("city")} icon={Building2}>
              <Select
                value={calibration.city}
                onValueChange={(value) => {
                  const city = cities.data?.find((item) => item.city === value);
                  setCalibration({
                    city: value,
                    method: city?.default_method ?? calibration.method,
                  });
                }}
              >
                <SelectTrigger aria-label={t("city")} className="h-11 w-full bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {cities.data?.map((city) => (
                    <SelectItem key={city.city} value={city.city}>
                      {city.city}
                      <span className="mono ms-2 text-[10px] text-muted-foreground">
                        {city.default_method}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label={t("method")} icon={Settings2}>
              <Select
                value={calibration.method}
                onValueChange={(value) => setCalibration({ method: value })}
              >
                <SelectTrigger aria-label={t("method")} className="h-11 w-full bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {methods.data?.map((method) => (
                    <SelectItem key={method} value={method} className="mono">
                      {method}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label={t("start_date")} icon={CalendarRange}>
              <Input
                aria-label={t("start_date")}
                type="date"
                value={start_date}
                onChange={(event) => setStartDate(event.target.value)}
                className="mono h-11"
              />
            </Field>

            <Field label={t("days")} icon={Clock4}>
              <Input
                aria-label={t("days")}
                type="number"
                min={1}
                max={45}
                value={days}
                onChange={(event) =>
                  setDays(Math.max(1, Math.min(45, Number(event.target.value) || 1)))
                }
                className="mono h-11"
              />
            </Field>
          </div>

          <Collapsible open={openOffsets} onOpenChange={setOpenOffsets}>
            <CollapsibleTrigger className="flex w-full items-center justify-between border-t border-border px-5 py-4 text-sm font-semibold transition-colors hover:bg-accent/40">
              <span className="flex items-center gap-2">
                <Settings2 className="h-4 w-4 text-primary" /> {t("mosque_differ")}
              </span>
              <ChevronDown
                className={`h-4 w-4 text-muted-foreground transition-transform ${openOffsets ? "rotate-180" : ""}`}
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-6 border-t border-border bg-muted/35 p-5">
              {(["fajr_offset_min", "maghrib_offset_min"] as const).map((key) => (
                <div key={key} className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <Label className="text-sm">
                      {key === "fajr_offset_min" ? t("fajr_offset") : t("maghrib_offset")}
                    </Label>
                    <span className="mono rounded-md bg-card px-2 py-1 text-xs font-semibold text-primary shadow-sm">
                      {calibration[key] > 0 ? "+" : ""}
                      {calibration[key]} {t("min")}
                    </span>
                  </div>
                  <Slider
                    min={-60}
                    max={60}
                    step={1}
                    value={[calibration[key]]}
                    onValueChange={([value]) => setCalibration({ [key]: value } as never)}
                  />
                </div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        </section>

        <section className="glass-panel overflow-hidden lg:sticky lg:top-20">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="studio-icon">
                <Moon className="size-4" />
              </span>
              <div>
                <h2 className="text-lg font-bold">{t("night_windows")}</h2>
                <div className="mt-1 text-xs text-muted-foreground">
                  {calibration.city} · <bdi className="mono">{calibration.method}</bdi>
                </div>
              </div>
            </div>
            {preview.data && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-verified/10 px-2 py-1 text-xs font-medium text-verified">
                <span className="size-1.5 rounded-full bg-verified" />
                {t("live_preview")}
              </span>
            )}
          </div>
          {preview.data ? (
            <div className="space-y-4 p-5">
              <Sparkline nights={preview.data.all_days} />
              <dl className="grid grid-cols-2 gap-3">
                {(
                  [
                    [t("shortest"), preview.data.shortest],
                    [t("longest"), preview.data.longest],
                  ] as const
                ).map(([label, night]) => (
                  <div key={label} className="border-s-2 border-soft-edge ps-3">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mono mt-1 text-sm font-bold">
                      <bdi>{fmtMin(night.eating_window_min)}</bdi>{" "}
                      <bdi className="text-[10px] font-normal text-muted-foreground">
                        {night.date}
                      </bdi>
                    </dd>
                  </div>
                ))}
              </dl>
              <Button
                size="lg"
                className="primary-cta h-11 w-full justify-between px-5"
                onClick={() => navigate({ to: "/medicines" })}
              >
                {t("next_medicines")}
                <ArrowRight className="size-4 rtl:rotate-180" />
              </Button>
            </div>
          ) : preview.isLoading ? (
            <div className="space-y-4 p-6" role="status">
              <div className="h-24 animate-pulse rounded-md bg-muted" />
              <div className="grid grid-cols-2 gap-3">
                <div className="h-16 animate-pulse rounded-md bg-muted" />
                <div className="h-16 animate-pulse rounded-md bg-muted" />
              </div>
            </div>
          ) : preview.error ? (
            <div className="p-6">
              <p className="text-sm font-semibold text-destructive">{t("preview_failed")}</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {t("check_connection")}
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-4"
                onClick={() => void preview.refetch()}
              >
                <RefreshCw className="h-4 w-4" /> {t("retry")}
              </Button>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

function Field({
  label,
  icon: Icon,
  children,
}: {
  label: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label className="mono flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className="h-3.5 w-3.5 text-primary" /> {label}
      </Label>
      {children}
    </div>
  );
}

function Stat({
  label,
  value,
  icon: Icon,
  gold = false,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  gold?: boolean;
}) {
  return (
    <div className="glass-kpi flex flex-col-reverse justify-between gap-2 p-4 sm:flex-row sm:items-center sm:p-5">
      <div>
        <div className="text-xs font-medium text-muted-foreground">{label}</div>
        <bdi className="mono mt-2 block text-xl font-semibold leading-none tracking-tight sm:text-2xl">
          {value}
        </bdi>
      </div>
      <span
        className={`flex size-8 items-center justify-center rounded-lg ${gold ? "bg-brass/10 text-brass-ink" : "bg-wash text-primary"}`}
      >
        <Icon className="size-4" />
      </span>
    </div>
  );
}
