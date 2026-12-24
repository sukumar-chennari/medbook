export function Logo() {
  return (
    <span className="flex items-center gap-2 text-lg font-semibold tracking-tight">
      <svg viewBox="0 0 24 24" className="size-6 shrink-0" aria-hidden="true">
        <rect width="24" height="24" rx="7" className="fill-ink" />
        <path
          d="M12 7v10M7 12h10"
          className="stroke-page"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
      MedBook
    </span>
  );
}
