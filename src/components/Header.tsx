import { Link, useLocation } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";
import { Crescent } from "./Crescent";
import { cn } from "@/lib/utils";
import { BrainCircuit, Pill, SlidersHorizontal, type LucideIcon } from "lucide-react";

export function Header() {
  const { t, lang, setLang } = useI18n();
  const loc = useLocation();

  const link = (to: string, label: string, Icon: LucideIcon) => {
    const active = loc.pathname === to;
    return (
      <Link
        to={to}
        className={cn(
          "inline-flex h-8 items-center justify-center text-sm uppercase transition-colors sm:h-auto sm:tracking-wide",
          active ? "text-primary" : "text-muted-foreground hover:text-foreground",
        )}
        aria-label={label}
        title={label}
      >
        <Icon className="h-4 w-4 sm:hidden" />
        <span className="hidden sm:inline">{label}</span>
      </Link>
    );
  };

  return (
    <header className="hairline sticky top-0 z-40 bg-background/85 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
        <Link to="/" className="flex items-center gap-2.5">
          <Crescent className="h-6 w-6 text-primary" />
          <div className="flex flex-col leading-none">
            <span className="text-base font-semibold tracking-tight text-primary">
              {t("brand")}
            </span>
            <span className="mono hidden text-[10px] uppercase tracking-widest text-muted-foreground sm:block">
              {t("tagline")}
            </span>
          </div>
        </Link>

        <nav className="flex items-center gap-3 sm:gap-5">
          {link("/", t("nav_calibrate"), SlidersHorizontal)}
          {link("/medicines", t("nav_medicines"), Pill)}
          {link("/intelligence", t("nav_intelligence"), BrainCircuit)}
          <button
            onClick={() => setLang(lang === "en" ? "ar" : "en")}
            className="hairline mono rounded-md px-2.5 py-1 text-xs uppercase tracking-wider text-foreground hover:bg-sand/50"
          >
            <span className="hidden sm:inline">{t("lang_toggle")}</span>
            <span className="sm:hidden">{lang === "en" ? "ع" : "EN"}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
