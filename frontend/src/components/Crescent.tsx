export function Crescent({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className={className} fill="none">
      <path
        d="M25 2 14 7 6 18 7 28 15 36 26 37 36 30 25 31 18 26 16 17 19 9Z"
        fill="currentColor"
      />
      <path d="m25 2-11 5 2 10 3-8Z" fill="var(--brass)" />
      <path d="m6 18 10-1-2-10Zm1 10 11-2-2-9Zm8 8 10-5-7-5Z" fill="var(--button-start)" />
      <path d="m26 37-1-6 11-1Z" fill="var(--brass)" />
      <path
        d="m29 8 1.4 3.7 3.6 1.4-3.6 1.4-1.4 3.8-1.5-3.8-3.6-1.4 3.6-1.4Z"
        fill="var(--brass)"
      />
    </svg>
  );
}
