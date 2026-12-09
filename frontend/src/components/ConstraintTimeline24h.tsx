import { useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { ScheduleDose } from "@/lib/api";

interface ConstraintTimeline24hProps {
  iftar: string;
  suhoor: string;
  eatingWindowMin: number;
  fastDurationMin?: number;
  doses: ScheduleDose[];
  feasible: boolean;
}

const IFTAR_MEAL_MIN = 45;
const SUHOOR_MEAL_MIN = 45;
const POST_IFTAR_CUSHION_MIN = 60;
const PRE_SUHOOR_CUSHION_MIN = 30;

function parseClockMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : 0;
}

function doseOffsetMinutes(dose: ScheduleDose, iftarWallMin: number, cycleMin: number): number {
  if (typeof dose.t === "number" && Number.isFinite(dose.t)) {
    return Math.max(0, Math.min(cycleMin, dose.t));
  }
  const rawTime = String(dose.time || dose.at || "");
  if (!rawTime) return 0;
  let wall = parseClockMinutes(rawTime);
  if (wall < iftarWallMin) wall += 1440;
  return Math.max(0, Math.min(cycleMin, wall - iftarWallMin));
}

function formatOffsetLabel(t: number): string {
  const hours = Math.floor(t / 60);
  const mins = Math.round(t % 60);
  return `+${hours}h${String(mins).padStart(2, "0")}m`;
}

export function ConstraintTimeline24h({
  iftar,
  suhoor,
  eatingWindowMin,
  fastDurationMin,
  doses,
  feasible,
}: ConstraintTimeline24hProps) {
  const { t } = useI18n();
  const titleId = useId();
  const descId = useId();

  const cycleMin = Math.max(
    1380,
    eatingWindowMin + (fastDurationMin ?? Math.max(0, 1440 - eatingWindowMin)),
  );
  const iftarWall = parseClockMinutes(iftar);

  const chartRef = useRef<HTMLDivElement>(null);
  const [svgWidth, setSvgWidth] = useState(600);
  const [highlight, setHighlight] = useState<number | null>(null);
  useEffect(() => {
    if (!chartRef.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setSvgWidth(Math.max(1, entry.contentRect.width)),
    );
    observer.observe(chartRef.current);
    return () => observer.disconnect();
  }, []);
  const trackLeft = 28;
  const trackRight = svgWidth - 28;
  const trackWidth = trackRight - trackLeft;
  const trackY = 108;
  const trackH = 18;

  const toX = (minute: number) =>
    trackLeft + (Math.max(0, Math.min(cycleMin, minute)) / cycleMin) * trackWidth;

  const eatEndX = toX(eatingWindowMin);
  const iftarMealEndX = toX(Math.min(eatingWindowMin, IFTAR_MEAL_MIN));
  const suhoorMealStartX = toX(Math.max(0, eatingWindowMin - SUHOOR_MEAL_MIN));

  const emptyStart = Math.min(eatingWindowMin, IFTAR_MEAL_MIN + POST_IFTAR_CUSHION_MIN);
  const emptyEnd = Math.max(emptyStart, eatingWindowMin - SUHOOR_MEAL_MIN - PRE_SUHOOR_CUSHION_MIN);
  const emptyStartX = toX(emptyStart);
  const emptyEndX = toX(emptyEnd);

  const pins = doses
    .map((dose, idx) => {
      const time = String(dose.time || dose.at || "");
      const name = String(dose.medicine_name || dose.medicine || dose.name || "Medicine");
      const offset = doseOffsetMinutes(dose, iftarWall, cycleMin);
      return { idx, time, name, offset, x: toX(offset) };
    })
    .sort((a, b) => a.offset - b.offset);

  // Stagger vertical + horizontal pin badges when doses sit close together on the 24h track.
  const staggeredPins = pins.reduce<
    Array<{
      idx: number;
      time: string;
      name: string;
      offset: number;
      x: number;
      badgeX: number;
      lane: number;
    }>
  >((acc, pin, index) => {
    const prev = acc[index - 1];
    const closeToPrev = prev ? pin.x - prev.x < 54 : false;
    const lane = closeToPrev ? (prev.lane === 0 ? 1 : 0) : 0;
    const minBadgeX = prev && closeToPrev ? prev.badgeX + 38 : pin.x;
    const badgeX = Math.min(trackRight - 14, Math.max(trackLeft + 14, minBadgeX));
    acc.push({ ...pin, badgeX, lane });
    return acc;
  }, []);

  const hourTicks = [0, 240, 480, 720, 960, 1200, cycleMin];

  return (
    <div className="min-w-0 border-t border-border bg-wash/35 px-5 py-5 md:px-6">
      <div className="flex flex-col gap-2 2xl:flex-row 2xl:items-end 2xl:justify-between">
        <div>
          <h3 id={titleId} className="text-sm font-semibold text-foreground">
            {t("timeline_24h_title")}
          </h3>
          <p id={descId} className="mt-0.5 text-xs text-muted-foreground">
            {t("timeline_24h_sub")}
          </p>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <LegendChip color="var(--verified)" label={t("timeline_eating_window")} />
          <LegendChip color="var(--brass)" label={t("timeline_iftar_meal")} />
          <LegendChip color="var(--primary)" label={t("timeline_empty_stomach")} />
          <LegendChip color="var(--brass)" label={t("timeline_fast_arc")} />
        </div>
      </div>

      <div ref={chartRef} className="mt-4 rounded-xl border border-border bg-glass-deep" dir="ltr">
        <svg
          viewBox={`0 0 ${svgWidth} 186`}
          className="mono block h-auto w-full"
          role="img"
          aria-labelledby={`${titleId} ${descId}`}
        >
          <title>{t("timeline_24h_title")}</title>
          <desc>
            {`${t("timeline_iftar")} ${iftar}, ${t("timeline_suhoor")} ${suhoor}, ${t("timeline_eating_window")} ${eatingWindowMin} ${t("minutes")}, ${pins.length} ${t("timeline_dose_pins")}`}
          </desc>

          {/* Fasting arc across Suhoor -> next Iftar */}
          <rect
            x={eatEndX}
            y={trackY}
            width={Math.max(0, trackRight - eatEndX)}
            height={trackH}
            rx={5}
            fill="color-mix(in oklab, var(--brass) 18%, var(--sand))"
            stroke="color-mix(in oklab, var(--brass) 58%, transparent)"
            strokeWidth={1}
          />
          <path
            d={`M ${eatEndX + 2} ${trackY - 4} Q ${(eatEndX + trackRight) / 2} ${trackY - 26} ${trackRight - 2} ${trackY - 4}`}
            fill="none"
            stroke="var(--brass)"
            strokeWidth={2.25}
            strokeDasharray="4 4"
          />
          <text
            x={(eatEndX + trackRight) / 2}
            y={trackY - 22}
            textAnchor="middle"
            className="hidden md:block fill-[color:var(--brass-ink)] text-[10px] font-semibold"
          >
            {t("timeline_fast_arc")}
          </text>

          {/* Eating window */}
          <rect
            x={trackLeft}
            y={trackY}
            width={Math.max(0, eatEndX - trackLeft)}
            height={trackH}
            rx={5}
            fill="color-mix(in oklab, var(--verified) 22%, var(--glass-top))"
            stroke="color-mix(in oklab, var(--verified) 62%, transparent)"
            strokeWidth={1.2}
          />

          {/* Empty-stomach cushion band */}
          {emptyEndX > emptyStartX + 4 && (
            <rect
              x={emptyStartX}
              y={trackY + 4}
              width={emptyEndX - emptyStartX}
              height={trackH - 8}
              rx={3}
              fill="color-mix(in oklab, var(--primary) 42%, transparent)"
            />
          )}

          {/* Iftar & Suhoor meal zones */}
          <rect
            x={trackLeft}
            y={trackY}
            width={Math.max(4, iftarMealEndX - trackLeft)}
            height={trackH}
            rx={4}
            fill="var(--brass)"
            fillOpacity={0.75}
          />
          <rect
            x={suhoorMealStartX}
            y={trackY}
            width={Math.max(4, eatEndX - suhoorMealStartX)}
            height={trackH}
            rx={4}
            fill="var(--brass)"
            fillOpacity={0.75}
          />

          {/* Boundary markers */}
          <line
            x1={trackLeft}
            x2={trackLeft}
            y1={trackY - 8}
            y2={trackY + trackH + 10}
            stroke="var(--primary)"
            strokeWidth={2}
          />
          <text
            x={trackLeft}
            y={trackY + trackH + 34}
            textAnchor="start"
            className="mono fill-primary text-[10px] font-bold"
          >
            {`${t("timeline_iftar")} ${iftar}`}
          </text>

          <line
            x1={eatEndX}
            x2={eatEndX}
            y1={trackY - 8}
            y2={trackY + trackH + 10}
            stroke="var(--brass)"
            strokeWidth={2}
          />
          <text
            x={eatEndX}
            y={trackY + trackH + 34}
            textAnchor="middle"
            className="mono fill-foreground text-[10px] font-bold"
          >
            {`${t("timeline_suhoor")} ${suhoor}`}
          </text>

          {/* Dose pins */}
          {staggeredPins.map((pin) => {
            const stemTop = pin.lane === 0 ? 30 : 64;
            return (
              <g
                key={`${pin.idx}-${pin.time}-${pin.name}`}
                onMouseEnter={() => setHighlight(pin.idx)}
                onMouseLeave={() => setHighlight(null)}
                opacity={highlight === null || highlight === pin.idx ? 1 : 0.35}
              >
                <title>{`${pin.name} • ${pin.time} (${formatOffsetLabel(pin.offset)})`}</title>
                <line
                  x1={pin.badgeX}
                  x2={pin.x}
                  y1={stemTop + 11}
                  y2={trackY}
                  stroke={feasible ? "var(--primary)" : "var(--destructive)"}
                  strokeWidth={1.75}
                />
                <circle
                  cx={pin.badgeX}
                  cy={stemTop}
                  r={11}
                  fill={highlight === pin.idx ? "var(--primary)" : "var(--glass-deep)"}
                  stroke={feasible ? "var(--primary)" : "var(--destructive)"}
                  strokeWidth={2}
                />
                <text
                  x={pin.badgeX}
                  y={stemTop + 3.5}
                  textAnchor="middle"
                  className={`mono text-[10px] font-bold ${highlight === pin.idx ? "fill-primary-foreground" : "fill-foreground"}`}
                >
                  {pin.idx + 1}
                </text>
                <text
                  x={pin.badgeX}
                  y={stemTop - 14}
                  textAnchor="middle"
                  className="mono fill-foreground text-[9.5px] font-semibold"
                >
                  {pin.time || formatOffsetLabel(pin.offset)}
                </text>
              </g>
            );
          })}

          {/* Axis ticks */}
          {hourTicks.map((tick) => {
            const x = toX(tick);
            const label = `${Math.round(tick / 60)}h`;
            return (
              <g key={tick}>
                <line
                  x1={x}
                  x2={x}
                  y1={trackY + trackH}
                  y2={trackY + trackH + 5}
                  stroke="currentColor"
                  opacity={0.3}
                />
                <text
                  x={x}
                  y={trackY + trackH + 19}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[10px]"
                >
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {pins.length > 0 && (
        <ul
          className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground"
          aria-label={t("timeline_dose_pins")}
        >
          {pins.map((pin) => (
            <li key={`pill-${pin.idx}-${pin.time}-${pin.name}`} className="max-w-full">
              <button
                type="button"
                onMouseEnter={() => setHighlight(pin.idx)}
                onMouseLeave={() => setHighlight(null)}
                onFocus={() => setHighlight(pin.idx)}
                onBlur={() => setHighlight(null)}
                onClick={() => setHighlight(pin.idx)}
                className={`inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-start ${highlight === pin.idx ? "border-primary bg-wash" : "border-border bg-glass-top"}`}
              >
                <span className="mono font-semibold text-primary">#{pin.idx + 1}</span>
                <span className="min-w-0 break-words font-medium text-foreground">{pin.name}</span>
                <bdi className="mono text-muted-foreground" dir="ltr">
                  {pin.time} ({formatOffsetLabel(pin.offset)})
                </bdi>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LegendChip({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} aria-hidden />
      <span>{label}</span>
    </span>
  );
}
