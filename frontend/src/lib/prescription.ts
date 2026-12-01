import type { PrescriptionRule } from "@/lib/api";
import type { MyMedicine } from "@/store";

export function prescriptionRuleForMedicine(medicine: MyMedicine): PrescriptionRule | null {
  if (!medicine.prescription_constraints_confirmed) return null;

  const baseProfileId = medicine.solver_eligible ? medicine.solver_profile_id || medicine.id : null;
  const minimumSpacing = medicine.prescription_minimum_spacing_min ?? null;
  const foodTiming = medicine.prescription_food_timing ?? "none";

  // A reviewed base profile already supplies timing facts. A catalogue-only
  // item needs at least one explicit structured timing instruction.
  if (!baseProfileId && minimumSpacing == null && foodTiming === "none") {
    return null;
  }

  return {
    catalogue_id: medicine.id,
    base_profile_id: baseProfileId,
    display_name: medicine.display_name,
    route: medicine.route || "unknown",
    doses_per_day: medicine.times_per_day,
    minimum_spacing_min: minimumSpacing,
    food_timing: foodTiming,
    confirmed_from_current_prescription: true,
  };
}

export function medicineHasSolverRule(medicine: MyMedicine): boolean {
  return medicine.solver_eligible || prescriptionRuleForMedicine(medicine) !== null;
}

export function prescriptionTimingSummary(medicine: MyMedicine): string[] {
  const lines: string[] = [];
  const spacing = medicine.prescription_minimum_spacing_min;
  if (spacing) {
    const hours = Math.floor(spacing / 60);
    const minutes = spacing % 60;
    lines.push(
      `Keep at least ${hours ? `${hours} hour${hours === 1 ? "" : "s"}` : ""}${
        hours && minutes ? " " : ""
      }${minutes ? `${minutes} minutes` : ""} between doses.`,
    );
  }
  const food = medicine.prescription_food_timing;
  if (food === "with_food") lines.push("Take with food.");
  if (food === "iftar") lines.push("Take with the iftar meal.");
  if (food === "suhoor") lines.push("Take with the suhoor meal.");
  return lines;
}
