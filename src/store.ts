import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Calibration, DemoShowcase } from "@/lib/api";
import type { ReferResponse } from "@/lib/api";

export interface MyMedicine {
  id: string;
  solver_profile_id?: string | null;
  display_name: string;
  route?: string;
  form?: string;
  strengths?: string[];
  times_per_day: number;
  instructions: string;
  prescribed_times?: string[];
  prescription_minimum_spacing_min?: number | null;
  prescription_food_timing?: "none" | "with_food" | "iftar" | "suhoor";
  prescription_constraints_confirmed?: boolean;
  verification_status: string;
  solver_eligible: boolean;
}

interface State {
  calibration: Calibration;
  start_date: string;
  days: number;
  medicines: MyMedicine[];
  demoIds: string[] | null;
  isDemoCase: boolean;
  activeReferral: ReferResponse | null;
  demoShowcase: DemoShowcase | null;
  setCalibration: (c: Partial<Calibration>) => void;
  setStartDate: (d: string) => void;
  setDays: (n: number) => void;
  setMedicines: (medicines: MyMedicine[]) => void;
  addMedicine: (m: MyMedicine) => void;
  removeMedicine: (id: string) => void;
  setDemoIds: (ids: string[] | null) => void;
  setDemoCase: (isDemoCase: boolean) => void;
  setActiveReferral: (referral: ReferResponse | null) => void;
  setDemoShowcase: (showcase: DemoShowcase | null) => void;
}

const today = () => new Date().toISOString().slice(0, 10);

export const useApp = create<State>()(
  persist(
    (set) => ({
      calibration: {
        city: "Riyadh",
        method: "UmmAlQura",
        fajr_offset_min: 0,
        maghrib_offset_min: 0,
      },
      start_date: today(),
      days: 30,
      medicines: [],
      demoIds: null,
      isDemoCase: false,
      activeReferral: null,
      demoShowcase: null,
      setCalibration: (c) =>
        set((s) => ({ calibration: { ...s.calibration, ...c }, activeReferral: null })),
      setStartDate: (d) => set({ start_date: d, activeReferral: null }),
      setDays: (n) => set({ days: n, activeReferral: null }),
      setMedicines: (medicines) =>
        set({ medicines, demoIds: null, isDemoCase: false, activeReferral: null }),
      setDemoIds: (ids) =>
        set({ demoIds: ids, isDemoCase: Boolean(ids?.length), activeReferral: null }),
      setDemoCase: (isDemoCase) => set({ isDemoCase, activeReferral: null }),
      setActiveReferral: (activeReferral) => set({ activeReferral }),
      setDemoShowcase: (demoShowcase) => set({ demoShowcase }),
      addMedicine: (m) =>
        set((s) => ({
          medicines: s.medicines.some((x) => x.id === m.id)
            ? s.medicines.map((existing) => (existing.id === m.id ? m : existing))
            : [...s.medicines, m],
          demoIds: null,
          isDemoCase: false,
          activeReferral: null,
        })),
      removeMedicine: (id) =>
        set((s) => ({
          medicines: s.medicines.filter((m) => m.id !== id),
          demoIds: null,
          isDemoCase: false,
          activeReferral: null,
        })),
    }),
    { name: "hilal.app" },
  ),
);
