import { AlertOctagon, ArrowRight, Calculator, ShieldAlert } from "lucide-react";
import { useI18n } from "@/lib/i18n";

interface MusConflictDiagramProps {
  fitStatus: "FITS" | "TIGHT" | "IMPOSSIBLE";
  blockingConstraints?: Array<string | Record<string, unknown>>;
  proof?: string;
  eatingWindowMin?: number;
  fastDurationMin?: number;
}

interface ConstraintNode {
  raw: string;
  category: string;
  subject: string;
  tone: "warn" | "destructive" | "primary";
}

function parseConstraintNode(
  entry: string | Record<string, unknown>,
  labels: {
    windowBound: string;
    intervalBound: string;
    foodBound: string;
    spacingBound: string;
  },
): ConstraintNode {
  const raw =
    typeof entry === "string"
      ? entry
      : String(entry.describe || entry.medicine || JSON.stringify(entry));

  const [prefix, rest] = raw.includes("::") ? raw.split("::", 2) : ["CONSTRAINT", raw];
  const cleanSubject = (rest || raw).replaceAll("|", " <-> ").replaceAll("_", " ");

  if (prefix === "IN_WINDOW") {
    return { raw, category: labels.windowBound, subject: cleanSubject, tone: "warn" };
  }
  if (prefix === "MIN_INTERVAL" || prefix === "MAX_INTERVAL") {
    return {
      raw,
      category: `${labels.intervalBound} (${prefix.replace("_", " ")})`,
      subject: cleanSubject,
      tone: "destructive",
    };
  }
  if (prefix === "FOOD") {
    return { raw, category: labels.foodBound, subject: cleanSubject, tone: "warn" };
  }
  if (prefix === "SPACING") {
    return { raw, category: labels.spacingBound, subject: cleanSubject, tone: "destructive" };
  }
  return { raw, category: prefix, subject: cleanSubject, tone: "primary" };
}

export function MusConflictDiagram({
  fitStatus,
  blockingConstraints = [],
  proof,
  eatingWindowMin,
  fastDurationMin,
}: MusConflictDiagramProps) {
  const { t } = useI18n();

  if (fitStatus === "FITS") return null;

  const nodes = blockingConstraints.map((item) =>
    parseConstraintNode(item, {
      windowBound: t("mus_bound_window"),
      intervalBound: t("mus_bound_interval"),
      foodBound: t("mus_bound_food"),
      spacingBound: t("mus_bound_spacing"),
    }),
  );

  const proofLines = (proof || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (nodes.length === 0 && proofLines.length === 0) return null;

  return (
    <section
      className="instrument-panel overflow-hidden rounded-lg border-s-4 border-s-[color:var(--warn)]"
      aria-label={t("mus_title")}
    >
      <div className="border-b border-border bg-[color:color-mix(in_oklab,var(--warn)_8%,white)] px-5 py-4 md:px-6">
        <div className="flex items-start gap-3">
          <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--warn)]" />
          <div>
            <h2 className="text-base font-semibold text-foreground">{t("mus_title")}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">{t("mus_sub")}</p>
          </div>
        </div>
      </div>

      <div className="space-y-5 p-5 md:p-6">
        {(eatingWindowMin !== undefined || fastDurationMin !== undefined) && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {eatingWindowMin !== undefined && (
              <span className="mono rounded-md border border-border bg-muted/40 px-2.5 py-1 text-foreground">
                W = {eatingWindowMin} {t("min")}
              </span>
            )}
            {fastDurationMin !== undefined && (
              <span className="mono rounded-md border border-border bg-muted/40 px-2.5 py-1 text-foreground">
                Fast = {fastDurationMin} {t("min")}
              </span>
            )}
          </div>
        )}

        {nodes.length > 0 && (
          <div>
            <div className="mono mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("mus_blocking_constraints")}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {nodes.map((node, index) => (
                <div key={node.raw} className="flex items-center gap-2">
                  <div className="rounded-md border border-border bg-card px-3 py-2 shadow-xs">
                    <div className="mono text-[10px] font-semibold uppercase text-[color:var(--warn)]">
                      {node.category}
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-foreground">
                      {node.subject}
                    </div>
                  </div>
                  {index < nodes.length - 1 && (
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180"
                      aria-hidden
                    />
                  )}
                </div>
              ))}
              <ArrowRight
                className="h-4 w-4 shrink-0 text-destructive rtl:rotate-180"
                aria-hidden
              />
              <div className="rounded-md border border-destructive/35 bg-destructive/8 px-3 py-2">
                <div className="mono text-[10px] font-semibold uppercase text-destructive">
                  UNSAT
                </div>
                <div className="mt-0.5 text-sm font-semibold text-destructive">INFEASIBLE</div>
              </div>
            </div>
          </div>
        )}

        {proofLines.length > 0 && (
          <div>
            <div className="mono mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Calculator className="h-3.5 w-3.5 text-primary" />
              {t("mus_arithmetic_proof")}
            </div>
            <div
              className="space-y-1.5 rounded-md border border-border bg-muted/35 p-4 text-sm leading-6 text-foreground"
              dir="ltr"
            >
              {proofLines.map((line, index) => (
                <p key={`${index}-${line.slice(0, 20)}`} className="mono text-xs leading-5">
                  {line}
                </p>
              ))}
            </div>
          </div>
        )}

        <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>{t("mus_no_auto_relax")}</span>
        </p>
      </div>
    </section>
  );
}
