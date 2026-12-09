import { useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, CheckCircle2, FlaskConical, ShieldAlert, Zap } from "lucide-react";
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

const tones = {
  verified: { className: "bg-verified/10 text-verified", Icon: CheckCircle2 },
  brass: { className: "bg-brass/10 text-brass-ink", Icon: Zap },
  conflict: { className: "bg-destructive/10 text-destructive", Icon: ShieldAlert },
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
      className="rounded-xl border border-border bg-glass px-3 py-3 sm:px-4"
      aria-label={t("sandbox_title")}
      data-print-hide
    >
      <div className="grid items-center gap-2 sm:grid-cols-3 xl:grid-cols-[auto_repeat(3,minmax(0,1fr))]">
        <h2 className="flex items-center gap-2 px-1 text-xs font-semibold text-muted-foreground sm:col-span-3 xl:col-span-1 xl:pe-3">
          <FlaskConical className="size-4 text-primary" />
          {t("sandbox_title")}
        </h2>
        {SANDBOX_PRESETS.map((preset) => {
          const presetKey = preset.medicines
            .map((m) => m.solver_profile_id || m.id)
            .sort()
            .join("+");
          const active = activeProfileKey === presetKey;
          const { className, Icon } = tones[preset.tone];

          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset)}
              aria-pressed={active}
              className={`group flex min-w-0 items-center gap-3 rounded-xl border bg-glass-top p-2.5 text-start transition-colors hover:border-soft-edge hover:bg-wash ${active ? "border-soft-edge ring-1 ring-primary/25" : "border-border"}`}
            >
              <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${className}`}>
                <Icon className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-bold leading-5">{t(preset.titleKey)}</span>
                <span
                  className={`inline-block rounded px-1.5 text-[10px] font-medium ${className}`}
                >
                  {t(preset.badgeKey)}
                </span>
              </span>
              <ArrowUpRight className="ms-auto size-3.5 shrink-0 text-muted-foreground group-hover:text-primary rtl:-rotate-90" />
            </button>
          );
        })}
      </div>
    </section>
  );
}
