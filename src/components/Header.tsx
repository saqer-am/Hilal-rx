import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  LifeBuoy,
  Languages,
  LogIn,
  LogOut,
  Pill,
  Presentation,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Crescent } from "./Crescent";
import { useAuth } from "@/auth-store";
import { api } from "@/lib/api";
import { PwaInstallButton } from "./PwaInstallButton";

export function Header() {
  const { t, lang, setLang } = useI18n();
  const loc = useLocation();
  const navigate = useNavigate();
  const user = useAuth((state) => state.user);
  const clearAuth = useAuth((state) => state.clear);
  const pharmacistPortal = user?.role === "PHARMACIST" || user?.role === "CLINIC_ADMIN";

  const signOut = async () => {
    try {
      await api.logout();
    } finally {
      clearAuth();
      void navigate({ to: "/login", search: { next: undefined, intent: undefined } });
    }
  };

  const navLink = (to: string, label: string, Icon: LucideIcon) => {
    const active = loc.pathname === to;
    return (
      <Link
        to={to}
        className={cn(
          "inline-flex h-9 items-center justify-center gap-2 rounded-md px-2.5 text-xs font-semibold transition-colors",
          active
            ? "bg-primary text-primary-foreground shadow-sm"
            : "text-muted-foreground hover:bg-accent/70 hover:text-foreground",
        )}
        aria-label={label}
        title={label}
      >
        <Icon className="h-4 w-4" />
        <span className="hidden lg:inline">{label}</span>
      </Link>
    );
  };

  return (
    <header
      className="sticky top-0 z-40 border-b border-primary/15 bg-card/92 backdrop-blur-xl"
      data-print-hide
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          to={pharmacistPortal ? "/pharmacist" : "/"}
          className="flex min-w-0 items-center gap-3"
          aria-label="HILAL Rx home"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-sm">
            <Crescent className="h-5 w-5" />
          </span>
          <div className="hidden min-w-0 flex-col leading-none min-[480px]:flex">
            <span className="text-base font-bold text-primary">{t("brand")}</span>
            <span className="mono hidden truncate text-[9px] uppercase text-muted-foreground sm:block">
              {t("tagline")}
            </span>
          </div>
        </Link>

        <nav className="hidden items-center gap-1 rounded-lg border border-border/80 bg-background/75 p-1 md:flex">
          {pharmacistPortal ? (
            navLink("/pharmacist", "Pharmacist portal", ShieldCheck)
          ) : (
            <>
              {navLink("/", t("nav_calibrate"), SlidersHorizontal)}
              {navLink("/medicines", t("nav_medicines"), Pill)}
              {navLink("/result", lang === "ar" ? "النتيجة" : "Result", Activity)}
              {navLink("/intelligence", lang === "ar" ? "مساعدة الآن" : "Help now", LifeBuoy)}
            </>
          )}
        </nav>

        <div className="flex items-center gap-1">
          {user?.demo_account && navLink("/showcase", "Live demo room", Presentation)}
          <PwaInstallButton />
          <button
            onClick={() => setLang(lang === "en" ? "ar" : "en")}
            className="flex h-9 shrink-0 items-center gap-2 rounded-md border border-border bg-background px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
            title={t("lang_toggle")}
            aria-label={t("lang_toggle")}
          >
            <Languages className="h-4 w-4 text-primary" />
            <span className="hidden sm:inline">{lang === "en" ? "AR" : "EN"}</span>
          </button>
          {user ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          ) : (
            <Link
              to="/login"
              search={{ next: undefined, intent: undefined }}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
              title="Optional patient sign-in or pharmacist portal"
              aria-label="Optional patient sign-in or pharmacist portal"
            >
              <LogIn className="h-4 w-4" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
