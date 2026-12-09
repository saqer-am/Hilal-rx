import { Link, useLocation } from "@tanstack/react-router";
import { CalendarCheck2, LifeBuoy, SlidersHorizontal, Pill } from "lucide-react";
import { useAuth } from "@/auth-store";
import { useI18n } from "@/lib/i18n";

const destinations = [
  { to: "/", en: "Calibrate", ar: "المعايرة", icon: SlidersHorizontal },
  { to: "/medicines", en: "Medicines", ar: "الأدوية", icon: Pill },
  { to: "/result", en: "Fast Check", ar: "فحص الصيام", icon: CalendarCheck2 },
  { to: "/intelligence", en: "Help Now", ar: "مساعدة الآن", icon: LifeBuoy },
] as const;

export function PatientLinks({ mobile = false }: { mobile?: boolean }) {
  const { pathname } = useLocation();
  const { lang } = useI18n();
  return destinations.map(({ to, en, ar, icon: Icon }) => {
    const label = lang === "ar" ? ar : en;
    return (
      <Link
        key={to}
        to={to}
        activeOptions={{ exact: true }}
        title={label}
        aria-label={label}
        aria-current={pathname === to ? "page" : undefined}
        className={
          mobile ? "segment-item flex-col gap-1 rounded-xl py-1.5 text-[10px]" : "segment-item"
        }
      >
        <Icon className="size-4" aria-hidden />
        <span className={mobile ? "" : "hidden lg:inline"}>{label}</span>
      </Link>
    );
  });
}

export function PatientAppNav() {
  const { pathname } = useLocation();
  const { lang } = useI18n();
  const user = useAuth((state) => state.user);
  if (
    user?.role === "PHARMACIST" ||
    user?.role === "CLINIC_ADMIN" ||
    ["/login", "/evidence", "/showcase"].includes(pathname) ||
    pathname.startsWith("/pharmacist")
  )
    return null;
  return (
    <nav
      className="patient-app-nav studio-bar fixed inset-x-2 bottom-[max(.5rem,env(safe-area-inset-bottom))] z-50 mx-auto grid max-w-md grid-cols-4 gap-1 rounded-2xl border border-border p-1.5 shadow-lg md:hidden"
      aria-label={lang === "ar" ? "تنقل المريض" : "Patient navigation"}
      data-print-hide
    >
      <PatientLinks mobile />
    </nav>
  );
}
