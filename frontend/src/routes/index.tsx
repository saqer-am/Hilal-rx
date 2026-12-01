import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Award,
  Building2,
  CalendarRange,
  ChevronDown,
  Clock4,
  MapPinned,
  Moon,
  RefreshCw,
  Settings2,
  Sunrise,
  type LucideIcon,
} from "lucide-react";
import { Crescent } from "@/components/Crescent";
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

function Sparkline({ values }: { values: number[] }) {
  const path = useMemo(() => {
    if (values.length < 2) return "";
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const w = 520;
    const h = 72;
    return values
      .map((value, index) => {
        const x = (index / (values.length - 1)) * w;
        const y = h - 8 - ((value - min) / range) * (h - 16);
        return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [values]);

  return (
    <svg viewBox="0 0 520 72" className="h-16 w-full" preserveAspectRatio="none" aria-hidden>
      <line x1="0" x2="520" y1="64" y2="64" stroke="currentColor" opacity="0.12" />
      <path
        d={path}
        fill="none"
        stroke="var(--brass)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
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

  return (
    <div className="page-enter space-y-8">
      <section
        className="relative overflow-hidden rounded-2xl border border-primary/20 bg-ink px-6 py-7 text-primary-foreground shadow-lg sm:px-8 sm:py-9"
        aria-label={t("hero_title")}
      >
        <div
          className="pointer-events-none absolute -end-10 -top-12 h-48 w-48 rounded-full opacity-15 blur-2xl"
          style={{ background: "radial-gradient(circle, var(--brass), transparent 70%)" }}
          aria-hidden
        />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl space-y-4">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[color:var(--brass)]/40 bg-[color:var(--brass)]/12 px-3 py-1 text-xs font-semibold text-[#F4D193]">
              <Award className="h-3.5 w-3.5 shrink-0 text-[color:var(--brass)]" />
              <span>{t("hero_eyebrow")}</span>
            </div>

            <h1 className="font-serif text-2xl font-semibold leading-tight tracking-tight text-[#FAF6EE] sm:text-3xl md:text-4xl">
              {t("hero_title")}
            </h1>

            <p className="max-w-2xl text-sm leading-6 text-[#FAF6EE]/85 sm:text-base sm:leading-7">
              {t("hero_story_1")} {t("hero_story_2")}
            </p>
          </div>

          <div className="hidden shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-[#FAF6EE]/80 lg:flex">
            <Crescent className="h-5 w-5 text-[color:var(--brass)]" />
            <div>
              <div className="font-semibold text-[#FAF6EE]">OR-Tools CP-SAT</div>
              <div className="mono text-[10px] text-[#F4D193]">30-night + MUS proofs</div>
            </div>
          </div>
        </div>
      </section>

      <RecruiterSandboxBar />

      <header className="flex flex-col gap-4 border-b border-border/80 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <div className="mono mb-2.5 flex items-center gap-2 text-[10px] font-semibold uppercase text-[color:var(--brass-ink)]">
            <span className="h-px w-7 bg-[color:var(--brass)]" /> 01 / Place and method
          </div>
          <h2 className="font-serif text-2xl font-bold text-ink md:text-3xl">{t("set_once")}</h2>
          <p className="mt-2 text-base leading-7 text-muted-foreground">{t("set_once_sub")}</p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <div className="hidden items-center gap-2 rounded-md border border-verified/20 bg-verified/8 px-3 py-2 text-xs font-medium text-verified sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-verified" /> Saved automatically
          </div>
        </div>
      </header>

      {(cities.error || methods.error) && (
        <section className="rounded-lg border border-destructive/20 bg-destructive/6 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold">Location settings did not load</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Check your connection and try again.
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
              <RefreshCw className="h-4 w-4" /> Try again
            </Button>
          </div>
        </section>
      )}

      <div className="grid items-start gap-7 lg:grid-cols-[0.88fr_1.12fr]">
        <section className="instrument-panel overflow-hidden rounded-lg">
          <div className="flex items-center gap-3 border-b border-border bg-secondary/55 px-5 py-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <MapPinned className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-foreground">Your fasting calendar</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">One setup for the full period</p>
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
                <SelectTrigger className="h-11 bg-card">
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
                <SelectTrigger className="h-11 bg-card">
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
                type="date"
                value={start_date}
                onChange={(event) => setStartDate(event.target.value)}
                className="mono h-11"
              />
            </Field>

            <Field label={t("days")} icon={Clock4}>
              <Input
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

        <section className="instrument-panel overflow-hidden rounded-lg lg:sticky lg:top-24">
          <div className="bg-ink px-5 py-5 text-primary-foreground sm:px-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="mono text-[9px] uppercase text-primary-foreground/60">
                  {t("live_preview")}
                </div>
                <h2 className="mt-1 text-lg font-bold">{calibration.city} night window</h2>
                <p className="mono mt-1 text-[10px] text-primary-foreground/55">
                  {calibration.method} / {days} days
                </p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-white/8 px-2.5 py-1.5 text-[10px] font-medium">
                <RefreshCw className={`h-3 w-3 ${preview.isFetching ? "animate-spin" : ""}`} />
                {preview.isFetching ? "Recalculating" : "Live"}
              </span>
            </div>
          </div>

          {preview.data ? (
            <div
              key={`${preview.data.city}-${preview.data.method}-${preview.data.first.date}`}
              className="data-refresh"
            >
              <div className="border-b border-border bg-[color:color-mix(in_oklab,var(--ink)_94%,var(--primary))] px-5 pb-7 pt-5 text-primary-foreground sm:px-6">
                <div className="flex items-center justify-between text-[#F4D193]">
                  <div className="flex items-center gap-2">
                    <Moon className="h-4 w-4 text-[color:var(--brass)]" />
                    <span className="mono text-sm font-bold">{preview.data.first.maghrib}</span>
                  </div>
                  <span className="mono text-[9px] uppercase text-primary-foreground/65">
                    Day 01 / {preview.data.first.date}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="mono text-sm font-bold">{preview.data.first.fajr}</span>
                    <Sunrise className="h-4 w-4 text-[color:var(--brass)]" />
                  </div>
                </div>
                <div className="relative mt-7 h-2 rounded-full bg-white/15">
                  <div className="absolute inset-0 rounded-full bg-[color:var(--verified)]/85" />
                  <span className="absolute start-0 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-4 border-ink bg-[color:var(--verified)]" />
                  <span className="absolute end-0 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-4 border-ink bg-[color:var(--brass)]" />
                  <span className="mono absolute start-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-md border border-white/15 bg-ink px-3 py-1.5 text-xs font-bold text-[#FAF6EE] shadow-lg">
                    {fmtMin(preview.data.first.eating_window_min)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 border-b border-border sm:grid-cols-4">
                <Stat label={t("first_iftar")} value={preview.data.first.maghrib} tone="cyan" />
                <Stat label={t("first_suhoor")} value={preview.data.first.fajr} tone="warn" />
                <Stat
                  label={t("window_length")}
                  value={fmtMin(preview.data.first.eating_window_min)}
                />
                <Stat
                  label="Tightest night"
                  value={fmtMin(preview.data.shortest.eating_window_min)}
                />
              </div>

              <div className="p-5 sm:p-6">
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <div className="mono text-[9px] uppercase text-muted-foreground">
                      Window drift
                    </div>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {t("shrinks_by", { n: preview.data.window_shrinks_by_min })}
                    </p>
                  </div>
                  <span className="mono rounded-md bg-secondary px-2 py-1 text-[10px] text-secondary-foreground">
                    {preview.data.all_days.length} nights
                  </span>
                </div>
                <div className="mt-3 rounded-md border border-border bg-secondary/45 px-3 py-2 text-[color:var(--brass)]">
                  <Sparkline values={preview.data.all_days.map((day) => day.eating_window_min)} />
                  <div className="mono flex justify-between text-[9px] text-muted-foreground">
                    <span>{preview.data.first.date}</span>
                    <span>{preview.data.last.date}</span>
                  </div>
                </div>
                <Button
                  size="lg"
                  className="mt-5 h-12 w-full justify-between px-5"
                  onClick={() => navigate({ to: "/medicines" })}
                >
                  {t("continue")} <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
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
              <p className="text-sm font-semibold text-destructive">Live preview did not load</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Your setup is still saved. Check the connection and try again.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-4"
                onClick={() => void preview.refetch()}
              >
                <RefreshCw className="h-4 w-4" /> Try again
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
      <Label className="mono flex items-center gap-2 text-[9px] uppercase text-muted-foreground">
        <Icon className="h-3.5 w-3.5 text-primary" /> {label}
      </Label>
      {children}
    </div>
  );
}

function Stat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "cyan" | "warn";
}) {
  return (
    <div className="min-w-0 border-e border-border px-4 py-4 last:border-e-0">
      <div className="mono truncate text-[8px] uppercase text-muted-foreground">{label}</div>
      <div
        className={`mono mt-1 text-lg font-bold ${tone === "cyan" ? "text-primary" : tone === "warn" ? "text-[color:var(--brass-ink)]" : "text-foreground"}`}
      >
        {value}
      </div>
    </div>
  );
}
