import { useId, type ReactNode } from "react";

function LunarPrism() {
  const id = useId();
  return (
    <svg
      className="console-art"
      viewBox="0 0 460 190"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor="var(--glass-top)" />
          <stop offset=".45" stopColor="var(--soft-edge)" />
          <stop offset="1" stopColor="var(--primary)" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="var(--primary)" strokeWidth=".8">
        <g opacity=".24" transform="rotate(-18 265 100)">
          <ellipse cx="265" cy="100" rx="188" ry="63" />
          <ellipse cx="265" cy="100" rx="171" ry="54" strokeDasharray="2 7" />
          <path d="M55 100h23m375 0h15M265 22v11m0 134v11" />
        </g>
        <g opacity=".16">
          <circle cx="272" cy="96" r="80" />
          <circle cx="272" cy="96" r="94" strokeDasharray="2 8" />
        </g>
      </g>
      <g
        transform="translate(196 10)"
        stroke="var(--soft-edge)"
        strokeWidth=".8"
        strokeLinejoin="round"
      >
        <path
          d="M105 6 67 14 37 34 19 70 24 110 48 139 87 151 125 143 150 121 114 128 83 119 62 97 56 69 68 37Z"
          fill={`url(#${id})`}
        />
        <path d="m105 6-38 8 1 23Z" fill="var(--brass)" opacity=".72" />
        <path d="m67 14-30 20 19 35 12-32Z" fill="var(--glass-top)" opacity=".7" />
        <path d="m37 34-18 36 37-1Z" fill="var(--primary)" opacity=".55" />
        <path d="m19 70 5 40 38-13-6-28Z" fill="var(--wash)" />
        <path d="m24 110 24 29 14-42Z" fill="var(--primary)" opacity=".65" />
        <path d="m48 139 39 12-4-32-21-22Z" fill="var(--button-start)" opacity=".6" />
        <path d="m87 151 38-8-11-15-31-9Z" fill="var(--glass-top)" opacity=".55" />
        <path d="m125 143 25-22-36 7Z" fill="var(--brass)" opacity=".7" />
        <path d="m67 14-11 55 6 28 21 22 42 24M19 70l43 27-14 42" fill="none" stroke="var(--rim)" />
      </g>
      <g fill="var(--brass)">
        <path d="m323 55 2.4 7.3 7.3 2.4-7.3 2.4-2.4 7.3-2.4-7.3-7.3-2.4 7.3-2.4Z" />
        <circle cx="107" cy="145" r="2.6" />
        <circle cx="405" cy="38" r="2" />
      </g>
    </svg>
  );
}

export function StudioConsole({
  title,
  description,
  badge,
  children,
}: {
  title: string;
  description: string;
  badge?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="glass-console">
      <div className="console-heading">
        <LunarPrism />
        <div className="relative max-w-3xl sm:max-w-[60%]">
          {badge && <div className="console-label mb-3">{badge}</div>}
          <h1>{title}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            {description}
          </p>
        </div>
      </div>
      {children}
    </header>
  );
}
