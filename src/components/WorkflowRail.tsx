import { Link, useLocation } from "@tanstack/react-router";
import { Check, MapPinned, Pill, ScanLine } from "lucide-react";
import { cn } from "@/lib/utils";

const steps = [
  { to: "/", label: "Calibrate", short: "Place", icon: MapPinned },
  { to: "/medicines", label: "Medicines", short: "Regimen", icon: Pill },
  { to: "/result", label: "Fast check", short: "Proof", icon: ScanLine },
] as const;

export function WorkflowRail() {
  const { pathname } = useLocation();
  if (
    pathname === "/intelligence" ||
    pathname === "/evidence" ||
    pathname === "/login" ||
    pathname === "/showcase" ||
    pathname.startsWith("/pharmacist")
  )
    return null;

  const activeIndex = pathname === "/result" ? 2 : pathname === "/medicines" ? 1 : 0;

  return (
    <div
      className="hidden border-b border-border/80 bg-card/88 backdrop-blur md:block"
      data-print-hide
    >
      <div className="mx-auto flex max-w-6xl items-stretch px-4 sm:px-6">
        <div className="mono hidden w-44 shrink-0 items-center border-e border-border/80 text-[9px] uppercase text-muted-foreground md:flex">
          Fast check workflow
        </div>
        <ol className="grid min-w-0 flex-1 grid-cols-3">
          {steps.map((step, index) => {
            const active = index === activeIndex;
            const complete = index < activeIndex;
            const Icon = step.icon;
            return (
              <li key={step.to} className="relative min-w-0">
                {index > 0 && (
                  <span
                    className={cn(
                      "absolute start-0 top-1/2 h-px w-4 -translate-x-1/2 bg-border sm:w-8",
                      complete && "bg-primary/50",
                    )}
                  />
                )}
                <Link
                  to={step.to}
                  className={cn(
                    "relative flex h-14 min-w-0 items-center justify-center gap-2 border-b-2 border-transparent px-2 text-muted-foreground transition-colors sm:h-16 sm:gap-3",
                    active && "border-primary text-primary",
                    complete && "text-foreground",
                    !active && "hover:bg-accent/45 hover:text-foreground",
                  )}
                  aria-current={active ? "step" : undefined}
                >
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-background text-[10px]",
                      active && "border-primary bg-primary text-primary-foreground",
                      complete && "border-primary/30 bg-primary/10 text-primary",
                    )}
                  >
                    {complete ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Icon className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="mono block text-[8px] uppercase text-muted-foreground">
                      0{index + 1}
                    </span>
                    <span className="hidden truncate text-xs font-semibold sm:block">
                      {step.label}
                    </span>
                    <span className="truncate text-[11px] font-semibold sm:hidden">
                      {step.short}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
