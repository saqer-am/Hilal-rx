export function Crescent({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <defs>
        <mask id="hilal-mask">
          <rect width="32" height="32" fill="black" />
          <circle cx="16" cy="16" r="12" fill="white" />
          <circle cx="20" cy="14" r="11" fill="black" />
        </mask>
      </defs>
      <rect width="32" height="32" fill="currentColor" mask="url(#hilal-mask)" />
    </svg>
  );
}
