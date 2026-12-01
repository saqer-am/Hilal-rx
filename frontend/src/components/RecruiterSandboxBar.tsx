import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, FlaskConical, ShieldAlert, Zap } from "lucide-react";
import { useApp, type MyMedicine } from "@/store";
import { useI18n } from "@/lib/i18n";
import type { Calibration } from "@/lib/api";

type Tone = "verified" | "brass" | "conflict";

interface SandboxPreset {
  id: string;
  tone: Tone;
  badgeKey:
    "sandbox_card_clean_badge" | "sandbox_card_spacing_badge" | "sandbox_card_conflict_badge";
  titleKey:
    "sandbox_card_clean_title" | "sandbox_card_spacing_title" | "sandbox_card_conflict_title";
  tensionKey:
    "sandbox_card_clean_tension" | "sandbox_card_spacing_tension" | "sandbox_card_conflict_tension";
  metaChip: string;
  calibration: Calibration;
  startDate: string;
  days: number;
  medicines: MyMedicine[];
}

const SANDBOX_PRESETS: SandboxPreset[] = [
  {
    id: "clean-bid-fit",
    tone: "verified",
    badgeKey: "sandbox_card_clean_badge",
    titleKey: "sandbox_card_clean_title",
    tensionKey: "sandbox_card_clean_tension",
    metaChip: "Riyadh · UmmAlQura · 30d",
    calibration: {
      city: "Riyadh",
      method: "UmmAlQura",
      fajr_offset_min: 0,
      maghrib_offset_min: 0,
    },
    startDate: "2026-02-18",
    days: 30,
    medicines: [
      {
        id: "metformin-500mg-tablets",
        solver_profile_id: "metformin_500_bd",
        display_name: "Metformin 500 mg tablet, twice daily",
        route: "oral",
        form: "tablet",
        strengths: ["500 mg"],
        times_per_day: 2,
        instructions: "With food (iftar & suhoor)",
        verification_status: "SOURCE_REVIEWED",
        solver_eligible: true,
      },
      {
        id: "atorvastatin-20mg-tablets",
        solver_profile_id: "atorvastatin_20_od",
        display_name: "Atorvastatin 20 mg tablet, once daily",
        route: "oral",
        form: "tablet",
        strengths: ["20 mg"],
        times_per_day: 1,
        instructions: "Once daily",
        verification_status: "SOURCE_REVIEWED",
        solver_eligible: true,
      },
    ],
  },
  {
    id: "levothyroxine-calcium-spacing",
    tone: "brass",
    badgeKey: "sandbox_card_spacing_badge",
    titleKey: "sandbox_card_spacing_title",
    tensionKey: "sandbox_card_spacing_tension",
    metaChip: "Riyadh · ≥4h Gap · 30d",
    calibration: {
      city: "Riyadh",
      method: "UmmAlQura",
      fajr_offset_min: 0,
      maghrib_offset_min: 0,
    },
    startDate: "2026-02-18",
    days: 30,
    medicines: [
      {
        id: "levothyroxine-100microgram-tablets",
        solver_profile_id: "levothyroxine_100_od",
        display_name: "Levothyroxine 100 microgram tablet, once daily",
        route: "oral",
        form: "tablet",
        strengths: ["100 micrograms"],
        times_per_day: 1,
        instructions: "Preferably pre-suhoor, >=4h apart from calcium",
        verification_status: "SOURCE_REVIEWED",
        solver_eligible: true,
      },
      {
        id: "calceos-500mg-400iu-chewable-tablets",
        solver_profile_id: "calceos_500_400_bd",
        display_name: "Calceos 500 mg/400 IU chewable tablet, twice daily",
        route: "oral",
        form: "chewable tablet",
        strengths: ["500 mg / 400 IU"],
        times_per_day: 2,
        instructions: "Twice daily, separated from levothyroxine",
        verification_status: "SOURCE_REVIEWED",
        solver_eligible: true,
      },
    ],
  },
  {
    id: "q8h-fasting-conflict",
    tone: "conflict",
    badgeKey: "sandbox_card_conflict_badge",
    titleKey: "sandbox_card_conflict_title",
    tensionKey: "sandbox_card_conflict_tension",
    metaChip: "London · MWL · MUS",
    calibration: {
      city: "London",
      method: "MWL",
      fajr_offset_min: 0,
      maghrib_offset_min: 0,
    },
    startDate: "2026-02-18",
    days: 30,
    medicines: [
      {
        id: "cefalexin-500mg-capsules",
        solver_profile_id: "cefalexin_500_q8h",
        display_name: "Cefalexin 500 mg capsules, prescribed every 8 hours",
        route: "oral",
        form: "capsule",
        strengths: ["500 mg"],
        times_per_day: 3,
        instructions: "Every 8 hours (16h span required)",
        verification_status: "SOURCE_REVIEWED",
        solver_eligible: true,
      },
    ],
  },
];

const TONE_STYLES: Record<
  Tone,
  {
    badge: string;
    activeRing: string;
    hoverBorder: string;
    accentText: string;
    Icon: typeof CheckCircle2;
  }
> = {
  verified: {
    badge:
      "border-[color:color-mix(in_oklab,var(--verified)_35%,transparent)] bg-[color:color-mix(in_oklab,var(--verified)_11%,white)] text-[color:var(--verified)]",
    activeRing: "border-[color:var(--verified)] ring-2 ring-[color:var(--verified)]/25",
    hoverBorder: "hover:border-[color:var(--verified)]/55",
    accentText: "text-[color:var(--verified)]",
    Icon: CheckCircle2,
  },
  brass: {
    badge:
      "border-[color:color-mix(in_oklab,var(--brass)_45%,transparent)] bg-[color:color-mix(in_oklab,var(--brass)_13%,white)] text-[color:var(--brass-ink)]",
    activeRing: "border-[color:var(--brass)] ring-2 ring-[color:var(--brass)]/30",
    hoverBorder: "hover:border-[color:var(--brass)]/65",
    accentText: "text-[color:var(--brass-ink)]",
    Icon: Zap,
  },
  conflict: {
    badge:
      "border-[color:color-mix(in_oklab,var(--destructive)_35%,transparent)] bg-[color:color-mix(in_oklab,var(--destructive)_10%,white)] text-destructive",
    activeRing: "border-destructive ring-2 ring-destructive/25",
    hoverBorder: "hover:border-destructive/55",
    accentText: "text-destructive",
    Icon: ShieldAlert,
  },
};

interface RecruiterSandboxBarProps {
  stayOnResult?: boolean;
}

export function RecruiterSandboxBar({ stayOnResult = false }: RecruiterSandboxBarProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { medicines, setCalibration, setStartDate, setDays, setMedicines } = useApp();

  const activeProfileKey = medicines
    .map((m) => m.solver_profile_id || m.id)
    .sort()
    .join("+");

  const applyPreset = (preset: SandboxPreset) => {
    setCalibration(preset.calibration);
    setStartDate(preset.startDate);
    setDays(preset.days);
    setMedicines(preset.medicines);
    if (!stayOnResult) {
      void navigate({ to: "/result" });
    }
  };

  return (
    <section
      className="instrument-panel overflow-hidden rounded-xl border-s-4 border-s-[color:var(--brass)]"
      aria-label={t("sandbox_title")}
      data-print-hide
    >
      <div className="flex flex-col gap-2 border-b border-border/80 bg-secondary/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <FlaskConical className="h-4 w-4 text-[color:var(--brass)]" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-foreground">{t("sandbox_title")}</h2>
            <p className="text-xs leading-5 text-muted-foreground">{t("sandbox_sub")}</p>
          </div>
        </div>
      </div>

      <div className="grid gap-3.5 p-4 sm:p-5 md:grid-cols-3">
        {SANDBOX_PRESETS.map((preset) => {
          const presetKey = preset.medicines
            .map((m) => m.solver_profile_id || m.id)
            .sort()
            .join("+");
          const active = activeProfileKey === presetKey;
          const style = TONE_STYLES[preset.tone];
          const Icon = style.Icon;

          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset)}
              aria-pressed={active}
              className={`group flex h-full flex-col justify-between rounded-lg border bg-card p-4 text-start transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active
                  ? `${style.activeRing} bg-[color:color-mix(in_oklab,var(--sand)_38%,white)] shadow-sm`
                  : `border-border ${style.hoverBorder} hover:-translate-y-0.5 hover:shadow-sm`
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${style.badge}`}
                  >
                    <Icon className="h-3 w-3 shrink-0" />
                    {t(preset.badgeKey)}
                  </span>
                  <span className="mono text-[10px] text-muted-foreground" dir="ltr">
                    {preset.metaChip}
                  </span>
                </div>

                <h3 className="mt-3 text-sm font-bold leading-snug text-foreground">
                  {t(preset.titleKey)}
                </h3>
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                  {t(preset.tensionKey)}
                </p>
              </div>

              <div
                className={`mt-4 flex items-center justify-between border-t border-border/70 pt-2.5 text-xs font-semibold ${style.accentText}`}
              >
                <span>{active ? t("sandbox_cta_active") : t("sandbox_cta_inspect")}</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
