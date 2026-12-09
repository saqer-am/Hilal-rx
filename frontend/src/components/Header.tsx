import { Link, useNavigate } from "@tanstack/react-router";
import { LogIn, LogOut, Monitor, Moon, Presentation, ShieldCheck, Sun } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { Crescent } from "./Crescent";
import { PatientLinks } from "./PatientAppNav";
import { useAuth } from "@/auth-store";
import { api } from "@/lib/api";
import { PwaInstallButton } from "./PwaInstallButton";

const schemes = [
  { value: "system", en: "Auto", ar: "تلقائي", icon: Monitor },
  { value: "light", en: "Light", ar: "فاتح", icon: Sun },
  { value: "dark", en: "Dark", ar: "داكن", icon: Moon },
] as const;

export function Header() {
  const { lang, setLang } = useI18n();
  const { scheme, setScheme } = useTheme();
  const navigate = useNavigate();
  const user = useAuth((state) => state.user);
  const clearAuth = useAuth((state) => state.clear);
  const pharmacistPortal = user?.role === "PHARMACIST" || user?.role === "CLINIC_ADMIN";
  const ar = lang === "ar";
  const signOut = async () => {
    try {
      await api.logout();
    } finally {
      clearAuth();
      void navigate({ to: "/login", search: { next: undefined, intent: undefined } });
    }
  };

  return (
    <header className="studio-bar sticky top-0 z-40 border-b border-border" data-print-hide>
      <div className="mx-auto grid h-[62px] max-w-[1600px] grid-cols-[1fr_auto] items-center gap-2 px-3 sm:px-6 md:grid-cols-[1fr_auto_1fr] xl:px-9">
        <Link
          to={pharmacistPortal ? "/pharmacist" : "/"}
          className="flex w-fit items-center gap-2 whitespace-nowrap"
          aria-label={ar ? "هلال، الرئيسية" : "HILAL Rx home"}
        >
          <Crescent className="size-8 shrink-0 text-primary" />
          <span
            dir="ltr"
            className="hidden text-lg font-bold tracking-[-.055em] min-[400px]:inline"
          >
            HILAL <span className="text-primary">Rx</span>
          </span>
          <span className="edition ms-1 hidden min-[1440px]:inline-flex" dir="ltr">
            CP-SAT Studio
          </span>
        </Link>
        <nav
          className="segment segment-shell hidden text-xs md:inline-flex"
          aria-label={ar ? "التنقل الرئيسي" : "Primary navigation"}
        >
          <PatientLinks />
        </nav>
        <div className="flex items-center justify-end gap-1 sm:gap-2">
          <div role="group" aria-label={ar ? "المظهر" : "Color scheme"} className="segment-shell">
            {schemes.map(({ value, icon: Icon, en, ar: arabic }) => (
              <button
                key={value}
                type="button"
                className="segment-item text-[11px]"
                title={ar ? arabic : en}
                aria-label={ar ? arabic : en}
                aria-pressed={scheme === value}
                onClick={() => setScheme(value)}
              >
                <Icon className="size-3.5" aria-hidden />
                <span className="hidden xl:inline">{ar ? arabic : en}</span>
              </button>
            ))}
          </div>
          <div
            className="segment-shell"
            role="group"
            aria-label={ar ? "اللغة" : "Language"}
            dir="ltr"
          >
            {(["en", "ar"] as const).map((language) => (
              <button
                type="button"
                className="segment-item px-1.5 text-[11px]"
                lang={language}
                key={language}
                onClick={() => setLang(language)}
                aria-pressed={language === lang}
              >
                {language === "en" ? "EN" : "العربية"}
              </button>
            ))}
          </div>
          <PwaInstallButton />
          {user?.demo_account && (
            <Link
              to="/showcase"
              className="tool-button"
              title={ar ? "الحالات التجريبية" : "Demo cases"}
              aria-label={ar ? "الحالات التجريبية" : "Demo cases"}
            >
              <Presentation className="size-4" />
            </Link>
          )}
          {pharmacistPortal && (
            <Link
              to="/pharmacist"
              className="tool-button"
              title={ar ? "بوابة الصيدلي" : "Pharmacist portal"}
              aria-label={ar ? "بوابة الصيدلي" : "Pharmacist portal"}
            >
              <ShieldCheck className="size-4" />
            </Link>
          )}
          {user ? (
            <button
              type="button"
              className="tool-button"
              onClick={() => void signOut()}
              title={ar ? "تسجيل الخروج" : "Sign out"}
              aria-label={ar ? "تسجيل الخروج" : "Sign out"}
            >
              <LogOut className="size-4" />
            </button>
          ) : (
            <Link
              to="/login"
              search={{ next: undefined, intent: undefined }}
              className="tool-button"
              title={ar ? "تسجيل الدخول" : "Patient or pharmacist sign-in"}
              aria-label={ar ? "تسجيل الدخول" : "Patient or pharmacist sign-in"}
            >
              <LogIn className="size-4" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
