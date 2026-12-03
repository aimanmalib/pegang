import { useId } from "react";

// A phone drawn in SVG around a real screenshot (ADR 0026). Flat: no perspective, no filter, no blur. The screen keeps the
// 390 x 844 iPhone 13 viewport ratio the capture script uses.
const BODY = { x: 6, y: 0, w: 300, h: 622, r: 46 };
const SCREEN = { x: 18, y: 12, w: 276, h: 598, r: 35 };

export function PhoneFrame({ src, label }: { src: string; label: string }) {
  const clip = `screen-${useId().replace(/:/g, "")}`;
  return (
    <svg className="phone" viewBox="0 0 312 622" role="img" aria-label={label}>
      <defs>
        <clipPath id={clip}>
          <rect x={SCREEN.x} y={SCREEN.y} width={SCREEN.w} height={SCREEN.h} rx={SCREEN.r} />
        </clipPath>
      </defs>
      <rect className="phone-key" x="0" y="118" width="8" height="34" rx="3" />
      <rect className="phone-key" x="0" y="168" width="8" height="56" rx="3" />
      <rect className="phone-key" x="304" y="150" width="8" height="78" rx="3" />
      <rect className="phone-body" x={BODY.x} y={BODY.y} width={BODY.w} height={BODY.h} rx={BODY.r} />
      <rect className="phone-edge" x={BODY.x + 3} y={BODY.y + 3} width={BODY.w - 6} height={BODY.h - 6} rx={BODY.r - 3} />
      <image href={src} x={SCREEN.x} y={SCREEN.y} width={SCREEN.w} height={SCREEN.h} preserveAspectRatio="xMidYMin slice" clipPath={`url(#${clip})`} />
      <rect className="phone-island" x="118" y="22" width="76" height="22" rx="11" />
    </svg>
  );
}
