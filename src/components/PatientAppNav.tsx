import { Link, useLocation } from "@tanstack/react-router";
import { CalendarCheck2, LifeBuoy, MapPinned, Pill } from "lucide-react";

import { useAuth } from "@/auth-store";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const destinations = [
  { to: "/", en: "Setup", ar: "الإعداد", icon: MapPinned },
  { to: "/medicines", en: "Medicines", ar: "الأدوية", icon: Pill },
  { to: "/result", en: "My plan", ar: "خطتي", icon: CalendarCheck2 },
  { to: "/intelligence", en: "Help now", ar: "مساعدة", icon: LifeBuoy },
] as const;

export function PatientAppNav() {
  const { pathname } = useLocation();
  const { lang } = useI18n();
  const user = useAuth((state) => state.user);
  const professional = user?.role === "PHARMACIST" || user?.role === "CLINIC_ADMIN";
  const hidden =
    professional ||
    pathname === "/login" ||
    pathname === "/evidence" ||
    pathname === "/showcase" ||
    pathname.startsWith("/pharmacist");

  if (hidden) return null;

  return (
    <nav
      className="patient-app-nav fixed inset-x-0 bottom-0 z-50 border-t border-primary/15 bg-card/96 px-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-12px_35px_color-mix(in_oklab,var(--ink)_10%,transparent)] backdrop-blur-xl md:hidden"
      aria-label="Patient app navigation"
      data-print-hide
    >
      <div className="mx-auto grid max-w-md grid-cols-4">
        {destinations.map(({ to, en, ar, icon: Icon }) => {
          const active = pathname === to;
          const label = lang === "ar" ? ar : en;
          return (
            <Link
              key={to}
              to={to}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-1 text-[10px] font-semibold text-muted-foreground transition-colors",
                active && "text-primary",
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-11 items-center justify-center rounded-full transition-colors",
                  active && "bg-primary text-primary-foreground shadow-sm",
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="truncate">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
