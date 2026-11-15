// Static engraved band (PRD 4.11). Pure SVG paths computed once; no filters, no animation.
const W = 1200;
const H = 64;

function wave(phase: number, amp: number, period: number): string {
  const pts: string[] = [];
  for (let x = 0; x <= W; x += 6) {
    const y = H / 2 + amp * Math.sin((x / period) * Math.PI * 2 + phase) * Math.cos((x / (period * 3.7)) * Math.PI * 2);
    pts.push(`${x},${y.toFixed(1)}`);
  }
  return `M${pts.join(" L")}`;
}

const PATHS = Array.from({ length: 14 }, (_, i) => wave((i * Math.PI) / 7, 26 - i * 0.9, 90 + i * 2));

export function Guilloche({ className }: { className?: string }) {
  return (
    <svg className={`guilloche ${className ?? ""}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {PATHS.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
