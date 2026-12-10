export function Logo({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="rgb(var(--accent))" />
      <path d="M11 7h8l5 5v13H11z" fill="rgb(var(--accent-ink))" opacity=".55" />
      <path d="M8 10h8l5 5v13H8z" fill="rgb(var(--accent-ink))" />
    </svg>
  );
}
