// Brand mark (same drawing as public/icon.svg without the guilloche petals, which vanish at header size). Ink follows currentColor.
const P = "M33.8 47L21.3 47L21.3 44.8L24.8 44.6Q24.8 43.9 24.8 43.1L24.8 43.1L24.8 25.6Q24.8 24.9 24.8 24.2L24.8 24.2L21.3 24L21.3 21.8L32.2 21.8Q35.9 21.8 38.3 22.7Q40.7 23.6 41.9 25.3Q43.1 27 43.1 29.3L43.1 29.3Q43.1 31.6 41.9 33.4Q40.7 35.2 38.2 36.2Q35.7 37.3 31.7 37.3L31.7 37.3L29.9 37.3L29.9 39.4Q29.9 41.3 30 43.2L30 43.2Q30 43.9 30 44.6L30 44.6L33.8 44.8L33.8 47ZM31.8 24L30 24Q30 24.8 30 25.6L30 25.6Q29.9 27.5 29.9 29.5L29.9 29.5L29.9 35.1L31.6 35.1Q33.9 35.1 35.3 34.4Q36.6 33.7 37.3 32.4Q37.9 31.2 37.9 29.4L37.9 29.4Q37.9 26.7 36.5 25.4Q35 24 31.8 24L31.8 24Z ";

export function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="2 2 60 60" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="32" cy="32" r="23.5" fill="none" stroke="currentColor" strokeWidth="1" />
      <path fill="currentColor" d={P} />
    </svg>
  );
}
