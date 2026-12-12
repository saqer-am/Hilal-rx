import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Calibration, DemoShowcase, ReferResponse } from "@/lib/api";

export const MAX_DAYS = 40;
const validDays = (days: number) =>
  Number.isFinite(days) ? Math.max(1, Math.min(MAX_DAYS, Math.trunc(days))) : 30;

type ActiveReferral = ReferResponse & { reminderDate?: string };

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

export interface SandboxPlan {
  calibration: Calibration;
  startDate: string;
  days: number;
  medicines: MyMedicine[];
}

interface State {
  calibration: Calibration;
  start_date: string;
  days: number;
  medicines: MyMedicine[];
  demoIds: string[] | null;
  isDemoCase: boolean;
  activeReferral: ActiveReferral | null;
  demoShowcase: DemoShowcase | null;
  setCalibration: (c: Partial<Calibration>) => void;
  setStartDate: (d: string) => void;
  setDays: (n: number) => void;
  setMedicines: (medicines: MyMedicine[]) => void;
  setSandboxPreset: (preset: SandboxPlan) => void;
  addMedicine: (m: MyMedicine) => void;
  removeMedicine: (id: string) => void;
  setDemoIds: (ids: string[] | null) => void;
  setDemoCase: (isDemoCase: boolean) => void;
  setActiveReferral: (referral: ActiveReferral | null) => void;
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
      setDays: (n) => set({ days: validDays(n), activeReferral: null }),
      setMedicines: (medicines) =>
        set({ medicines, demoIds: null, isDemoCase: false, activeReferral: null }),
      setSandboxPreset: ({ calibration, startDate, days, medicines }) =>
        set({
          calibration,
          start_date: startDate,
          days: validDays(days),
          medicines,
          demoIds: null,
          isDemoCase: true,
          activeReferral: null,
        }),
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
    {
      name: "hilal.app",
      merge: (persisted, current) => {
        const state = { ...current, ...(persisted as Partial<State>) };
        return { ...state, days: validDays(state.days) };
      },
    },
  ),
);
