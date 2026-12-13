/** Shared lotus linework from the landing page. Purely decorative. */
export function IndiaFlourish({ className = '' }: { className?: string }) {
  return <svg className={`india-flourish ${className}`} viewBox="0 0 160 40" fill="none" aria-hidden="true">
    <path d="M8 34h144M80 32C60 30 42 17 45 8c12 0 25 11 35 24Zm0 0C100 30 118 17 115 8c-12 0-25 11-35 24ZM80 30C70 19 73 7 80 3c7 4 10 16 0 27ZM58 30C39 31 25 24 23 16c15-2 28 5 35 14Zm44 0c19 1 33-6 35-14-15-2-28 5-35 14Z" stroke="currentColor" strokeWidth="1.5" />
  </svg>;
}
