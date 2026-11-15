import type { ReactNode } from "react";
import { useUi } from "../ui";

/** A figure that opens its source note (PRD 4.11: every number says where it came from). Native details, works without JS. */
export function Figure({ value, lines, className }: { value: ReactNode; lines: (ReactNode | null)[]; className?: string }) {
  const { t } = useUi();
  return (
    <details className={`fig ${className ?? ""}`}>
      <summary>
        <span className="fig-value">{value}</span>
        <span className="fig-mark" aria-hidden="true" />
        <span className="sr-only">{t.source.label}</span>
      </summary>
      <div className="fig-note">
        <p className="fig-note-head">{t.source.label}</p>
        <ul>
          {lines.filter(Boolean).map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}

export function Ext({ href, children }: { href: string | null; children: ReactNode }) {
  if (!href) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
