import { useNavigate } from "@tanstack/react-router";
import { FlaskConical, Play } from "lucide-react";
import { useApp, type MyMedicine } from "@/store";
import { useI18n } from "@/lib/i18n";
import type { Calibration } from "@/lib/api";
import { Button } from "@/components/ui/button";

interface SandboxPreset {
  id: string;
  labelKey: "sandbox_preset_clean" | "sandbox_preset_spacing" | "sandbox_preset_conflict";
  subtitle: string;
  calibration: Calibration;
  startDate: string;
  days: number;
  medicines: MyMedicine[];
}

const SANDBOX_PRESETS: SandboxPreset[] = [
  {
    id: "clean-bid-fit",
    labelKey: "sandbox_preset_clean",
    subtitle: "Metformin BD + Atorvastatin OD · Riyadh",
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
    labelKey: "sandbox_preset_spacing",
    subtitle: "Levothyroxine + Calceos (4h separation) · Riyadh",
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
    labelKey: "sandbox_preset_conflict",
    subtitle: "Cefalexin 500 mg q8h · London",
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
      className="instrument-panel rounded-lg border-s-4 border-s-cyan px-4 py-4 sm:px-5"
      aria-label={t("sandbox_title")}
      data-print-hide
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-cyan/15 text-primary">
            <FlaskConical className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-foreground">{t("sandbox_title")}</h2>
            <p className="text-xs text-muted-foreground">{t("sandbox_sub")}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {SANDBOX_PRESETS.map((preset) => {
            const presetKey = preset.medicines
              .map((m) => m.solver_profile_id || m.id)
              .sort()
              .join("+");
            const active = activeProfileKey === presetKey;
            return (
              <Button
                key={preset.id}
                type="button"
                variant={active ? "default" : "outline"}
                size="sm"
                onClick={() => applyPreset(preset)}
                className="h-auto min-h-9 gap-2 px-3 py-1.5 text-start focus-visible:ring-2 focus-visible:ring-ring"
                title={preset.subtitle}
              >
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span className="text-xs font-semibold">{t(preset.labelKey)}</span>
              </Button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
