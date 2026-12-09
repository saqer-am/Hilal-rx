import { AlertOctagon, ArrowRight, Calculator, Clock, ShieldAlert } from "lucide-react";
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
  title: string;
  explanation: string;
  medicineLabel: string;
  badge: string;
  tone: "brass" | "destructive" | "primary";
}

interface DeadlockMetrics {
  mode: "span" | "wrap";
  availableMin: number;
  requiredMin: number;
  intervalLabel: string | null;
  doseCount: number | null;
}

function formatDurationHm(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function formatDurationShort(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (m === 0) return `${h}h`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function parseDurToMin(hoursStr?: string, minsStr?: string): number | null {
  const h = hoursStr ? Number(hoursStr) : 0;
  const m = minsStr ? Number(minsStr) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const total = h * 60 + m;
  return total > 0 ? total : null;
}

function formatMedicineTag(rawSubject: string): string {
  return rawSubject
    .split("|")
    .map((part) =>
      part
        .trim()
        .replaceAll("_", " ")
        .replace(/\b([a-z])/g, (ch) => ch.toUpperCase())
        .replace(/\bQ(\d+)h\b/gi, (_, n: string) => `q${n}h`)
        .replace(/\bBd\b/g, "BD")
        .replace(/\bOd\b/g, "OD")
        .replace(/\bTds\b/g, "TDS"),
    )
    .join(" + ");
}

function extractDeadlockMetrics(
  proof: string | undefined,
  eatingWindowMin: number | undefined,
  fastDurationMin: number | undefined,
  rawConstraints: string[],
): DeadlockMetrics | null {
  const text = proof || "";

  // Match `_span_proof`: `3 doses require (3 - 1) x 8h 00m = 16h 00m of span.`
  const spanMatch = text.match(
    /(\d+)\s+doses\s+require\s+\([^)]+\)\s*x\s*(?:(\d+)\s*h\s*)?(?:(\d+)\s*m(?:in)?)?\s*=\s*(?:(\d+)\s*h\s*)?(?:(\d+)\s*m(?:in)?)?/i,
  );
  const windowMatch = text.match(
    /Eating\s+window\s+available\s*=\s*(?:(\d+)\s*h\s*)?(?:(\d+)\s*m(?:in)?)?/i,
  );

  const parsedAvail = windowMatch ? parseDurToMin(windowMatch[1], windowMatch[2]) : null;
  const avail = eatingWindowMin ?? parsedAvail ?? undefined;

  if (spanMatch && avail !== undefined) {
    const doseCount = Number(spanMatch[1]);
    const intervalMin = parseDurToMin(spanMatch[2], spanMatch[3]);
    const requiredMin = parseDurToMin(spanMatch[4], spanMatch[5]);
    if (requiredMin !== null) {
      return {
        mode: "span",
        availableMin: avail,
        requiredMin,
        intervalLabel: intervalMin ? formatDurationShort(intervalMin) : null,
        doseCount: Number.isFinite(doseCount) ? doseCount : null,
      };
    }
  }

  // Fallback for q8h / q6h constraints when proof text isn't formatted with `doses require`
  const qMatch = rawConstraints.join(" ").match(/q(\d+)h/i);
  if (qMatch && avail !== undefined) {
    const qHours = Number(qMatch[1]);
    if (Number.isFinite(qHours) && qHours > 0 && qHours <= 12) {
      const doses = Math.max(2, Math.floor(24 / qHours));
      const requiredMin = (doses - 1) * qHours * 60;
      if (requiredMin > avail) {
        return {
          mode: "span",
          availableMin: avail,
          requiredMin,
          intervalLabel: `${qHours}h`,
          doseCount: doses,
        };
      }
    }
  }

  // Match `_wrap_proof`: overnight fast > max permitted interval
  const maxMatch = text.match(
    /Maximum\s+permitted\s+interval\s*=\s*(?:(\d+)\s*h\s*)?(?:(\d+)\s*m(?:in)?)?/i,
  );
  if (maxMatch && fastDurationMin !== undefined) {
    const maxMin = parseDurToMin(maxMatch[1], maxMatch[2]);
    if (maxMin !== null && fastDurationMin > maxMin) {
      return {
        mode: "wrap",
        availableMin: maxMin,
        requiredMin: fastDurationMin,
        intervalLabel: formatDurationShort(maxMin),
        doseCount: null,
      };
    }
  }

  return null;
}

function parseConstraintNode(
  entry: string | Record<string, unknown>,
  intervalLabel: string | null,
  t: ReturnType<typeof useI18n>["t"],
): ConstraintNode {
  const raw =
    typeof entry === "string"
      ? entry
      : String(entry.describe || entry.medicine || JSON.stringify(entry));

  const [prefix, rest] = raw.includes("::") ? raw.split("::", 2) : ["CONSTRAINT", raw];
  const medicineLabel = formatMedicineTag(rest || raw);

  if (prefix === "IN_WINDOW") {
    return {
      raw,
      title: t("mus_node_window_title"),
      explanation: t("mus_node_window_desc"),
      medicineLabel,
      badge: t("mus_bound_window"),
      tone: "brass",
    };
  }
  if (prefix === "MIN_INTERVAL") {
    return {
      raw,
      title: t("mus_node_min_interval_title"),
      explanation: intervalLabel
        ? t("mus_node_min_interval_desc", { hours: intervalLabel })
        : t("mus_node_min_interval_desc_generic"),
      medicineLabel,
      badge: t("mus_bound_interval"),
      tone: "destructive",
    };
  }
  if (prefix === "MAX_INTERVAL") {
    return {
      raw,
      title: t("mus_node_max_interval_title"),
      explanation: t("mus_node_max_interval_desc"),
      medicineLabel,
      badge: t("mus_bound_interval"),
      tone: "destructive",
    };
  }
  if (prefix === "FOOD") {
    return {
      raw,
      title: t("mus_node_food_title"),
      explanation: t("mus_node_food_desc"),
      medicineLabel,
      badge: t("mus_bound_food"),
      tone: "brass",
    };
  }
  if (prefix === "SPACING") {
    return {
      raw,
      title: t("mus_node_spacing_title"),
      explanation: t("mus_node_spacing_desc"),
      medicineLabel,
      badge: t("mus_bound_spacing"),
      tone: "destructive",
    };
  }
  return {
    raw,
    title: prefix.replaceAll("_", " "),
    explanation: medicineLabel,
    medicineLabel,
    badge: prefix,
    tone: "primary",
  };
}

export function MusConflictDiagram({
  fitStatus,
  blockingConstraints = [],
  proof,
  eatingWindowMin,
  fastDurationMin,
}: MusConflictDiagramProps) {
  const { t, lang } = useI18n();

  if (fitStatus === "FITS") return null;

  const rawConstraints = blockingConstraints.map((entry) =>
    typeof entry === "string"
      ? entry
      : String(entry.describe || entry.medicine || JSON.stringify(entry)),
  );

  const deadlock = extractDeadlockMetrics(proof, eatingWindowMin, fastDurationMin, rawConstraints);

  const nodes = blockingConstraints.map((item) =>
    parseConstraintNode(item, deadlock?.intervalLabel ?? null, t),
  );

  const proofLines = (proof || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (nodes.length === 0 && proofLines.length === 0) return null;

  const maxBarMin = deadlock ? Math.max(deadlock.availableMin, deadlock.requiredMin, 1) : 1;
  const availPct = deadlock ? Math.round((deadlock.availableMin / maxBarMin) * 100) : 0;
  const reqPct = deadlock ? Math.round((deadlock.requiredMin / maxBarMin) * 100) : 0;
  const shortfallMin = deadlock ? Math.max(0, deadlock.requiredMin - deadlock.availableMin) : 0;

  return (
    <section
      className="glass-panel min-w-0 overflow-hidden border-s-4 border-s-destructive"
      aria-label={t("mus_title")}
    >
      <div className="border-b border-border bg-[color:color-mix(in_oklab,var(--destructive)_7%,var(--sand))] px-5 py-4 md:px-6">
        <div className="flex items-start gap-3">
          <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <div>
            <h2 className="font-serif text-lg font-bold text-foreground">{t("mus_title")}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">{t("mus_sub")}</p>
          </div>
        </div>
      </div>

      <div className="space-y-6 p-5 md:p-6">
        {deadlock && (
          <div className="rounded-xl border border-border bg-[color:color-mix(in_oklab,var(--wash)_42%,var(--glass-top))] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Clock className="h-4 w-4 text-[color:var(--brass-ink)]" />
                <span>{t("mus_deadlock_title")}</span>
              </div>
              {shortfallMin > 0 && (
                <span className="mono rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1 text-xs font-bold text-destructive">
                  {t("mus_shortfall_badge", { diff: formatDurationHm(shortfallMin) })}
                </span>
              )}
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="font-semibold text-primary">
                    {deadlock.mode === "span"
                      ? t("mus_available_label")
                      : lang === "ar"
                        ? "أقصى فاصل مسموح سريرياً"
                        : "Maximum Permitted Dose Gap"}
                  </span>
                  <span className="mono font-bold text-primary" dir="ltr">
                    {formatDurationHm(deadlock.availableMin)}
                  </span>
                </div>
                <div className="h-5 w-full overflow-hidden rounded-md border border-primary/20 bg-glass-top p-0.5">
                  <div
                    className="h-full rounded-sm bg-[color:var(--verified)] transition-all"
                    style={{ width: `${Math.max(8, availPct)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="font-semibold text-destructive">
                    {deadlock.mode === "span"
                      ? deadlock.doseCount && deadlock.intervalLabel
                        ? lang === "ar"
                          ? `${deadlock.doseCount} جرعات × ${deadlock.intervalLabel}`
                          : `${deadlock.doseCount} doses × ${deadlock.intervalLabel} apart`
                        : t("mus_required_label")
                      : lang === "ar"
                        ? "مدة الصيام المتصلة (المغرب ← الفجر)"
                        : "Overnight Fasting Duration"}
                  </span>
                  <span className="mono font-bold text-destructive" dir="ltr">
                    {formatDurationHm(deadlock.requiredMin)}
                  </span>
                </div>
                <div className="h-5 w-full overflow-hidden rounded-md border border-destructive/25 bg-glass-top p-0.5">
                  <div
                    className="h-full rounded-sm bg-destructive/85 transition-all"
                    style={{ width: `${Math.max(8, reqPct)}%` }}
                  />
                </div>
              </div>
            </div>

            {shortfallMin > 0 && (
              <p className="mt-3 text-xs font-medium text-destructive">
                {t("mus_shortfall_note", { diff: formatDurationHm(shortfallMin) })}
              </p>
            )}
          </div>
        )}

        {nodes.length > 0 && (
          <div>
            <div className="mono mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("mus_blocking_constraints")}
            </div>
            <div className="flex flex-col items-stretch gap-2.5 xl:flex-row xl:items-center">
              {nodes.map((node, index) => {
                const badgeClass =
                  node.tone === "destructive"
                    ? "text-destructive"
                    : node.tone === "brass"
                      ? "text-[color:var(--brass-ink)]"
                      : "text-primary";
                const borderClass =
                  node.tone === "destructive"
                    ? "border-destructive/30 bg-[color:color-mix(in_oklab,var(--destructive)_6%,transparent)]"
                    : "border-[color:var(--brass)]/35 bg-card";
                return (
                  <div
                    key={`${node.raw}-${index}`}
                    className="flex min-w-0 flex-1 flex-col items-stretch gap-2 xl:flex-row xl:items-center"
                  >
                    <details
                      className={`min-w-0 flex-1 rounded-xl border px-3.5 py-3 hover:border-soft-edge focus-within:border-primary ${borderClass}`}
                    >
                      <summary className="cursor-pointer text-sm font-bold text-foreground">
                        <span
                          className={`mono me-2 text-[10px] font-semibold uppercase ${badgeClass}`}
                        >
                          {node.badge}
                        </span>
                        {node.title}
                        <span className="mono mt-1 block break-words text-xs font-medium text-muted-foreground">
                          {node.medicineLabel}
                        </span>
                      </summary>
                      <p className="mt-2 text-xs leading-5 text-muted-foreground">
                        {node.explanation}
                      </p>
                      <code
                        dir="ltr"
                        className="mono mt-2 block break-all text-[11px] text-foreground"
                      >
                        {node.raw}
                      </code>
                    </details>
                    {index < nodes.length - 1 && (
                      <ArrowRight
                        className="mx-auto h-4 w-4 shrink-0 rotate-90 text-muted-foreground xl:mx-0 xl:rotate-0 rtl:xl:rotate-180"
                        aria-hidden
                      />
                    )}
                  </div>
                );
              })}

              <ArrowRight
                className="mx-auto h-4 w-4 shrink-0 rotate-90 text-destructive xl:mx-0 xl:rotate-0 rtl:xl:rotate-180"
                aria-hidden
              />

              <div className="min-w-0 flex-1 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3">
                <div className="mono text-[10px] font-bold uppercase text-destructive">
                  {t("mus_unsat_eyebrow")}
                </div>
                <div className="mt-0.5 text-sm font-bold text-destructive">
                  {t("mus_unsat_title")}
                </div>
                <p className="mt-1 text-xs leading-5 text-destructive/85">{t("mus_unsat_desc")}</p>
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
              className="break-words space-y-1.5 rounded-lg border border-border bg-muted/45 p-4 text-sm leading-6 text-foreground"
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
