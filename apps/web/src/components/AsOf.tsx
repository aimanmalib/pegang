// "as of <time>" under a price (P16b): the time the price was read, and a stale tag once it is older than
// limits.json engine.price_stale_after_s (sent in /api/meta). The API decides staleness; this only shows it.
import { dateTime } from "../format";
import { fill } from "../i18n";
import { useUi } from "../ui";

export function AsOf({
  at,
  stale,
  className,
}: {
  at: string | number | null;
  stale?: boolean;
  className?: string;
}) {
  const { t, lang, meta } = useUi();
  if (at === null) return null;
  const limit = meta?.priceStaleAfterS;
  return (
    <span className={`as-of ${className ?? ""}`}>
      <span>{fill(t.price.asOf, { time: dateTime(lang, at) })}</span>
      {stale ? (
        <span className="tag warn">
          {limit
            ? fill(t.price.old, { minutes: Math.round(limit / 60) })
            : t.position.priceStale}
        </span>
      ) : null}
    </span>
  );
}
