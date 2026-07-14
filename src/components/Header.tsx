import { Link, useLocation } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";
import { Crescent } from "./Crescent";
import { cn } from "@/lib/utils";

export function Header() {
  const { t, lang, setLang } = useI18n();
  const loc = useLocation();

  const link = (to: string, label: string) => {
    const active = loc.pathname === to;
    return (
      <Link
        to={to}
        className={cn(
          "text-sm tracking-wide uppercase transition-colors",
          active ? "text-primary" : "text-muted-foreground hover:text-foreground",
        )}
      >
        {label}
      </Link>
    );
  };

  return (
    <header className="hairline sticky top-0 z-40 bg-background/85 backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-4">
        <Link to="/" className="flex items-center gap-2.5">
          <Crescent className="h-6 w-6 text-primary" />
          <div className="flex flex-col leading-none">
            <span className="text-base font-semibold tracking-tight text-primary">
              {t("brand")}
            </span>
            <span className="mono text-[10px] uppercase tracking-widest text-muted-foreground">
              {t("tagline")}
            </span>
          </div>
        </Link>

        <nav className="flex items-center gap-5">
          {link("/", t("nav_calibrate"))}
          {link("/medicines", t("nav_medicines"))}
          <button
            onClick={() => setLang(lang === "en" ? "ar" : "en")}
            className="hairline mono rounded-md px-2.5 py-1 text-xs uppercase tracking-wider text-foreground hover:bg-sand/50"
          >
            {t("lang_toggle")}
          </button>
        </nav>
      </div>
    </header>
  );
}
