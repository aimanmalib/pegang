import { Fragment, lazy, Suspense } from "react";
import type { Hex } from "viem";
import { useApi, type FeedItem, type TokenDetail } from "../api";
import { Status } from "../components/Shell";
import { Ext, Figure } from "../components/Source";
import { AsOf } from "../components/AsOf";
import { fill } from "../i18n";
import { date, dateTime, fromWad, pct, short, usd } from "../format";
import { Link } from "../router";
import { useExplorer, useUi } from "../ui";

// Wallet libraries load only when the Base Sepolia relay is on (meta.relay).
const Follow = lazy(() => import("./Follow"));
// Mini app notices load only while meta.miniappNotify is on, and render only inside a mini app host (J2m).
const MiniappNotices = lazy(() => import("./MiniappNotices"));

/** Under the change block: whether a UIMultiplierUpdated log matches the change, and where a scheduled one was announced. */
function LogCheck({ c }: { c: TokenDetail["changes"][number] }) {
  const { t } = useUi();
  const ex = useExplorer();
  if (!c.logVerified) return <span className="cell-sub log-check">{fill(t.token.unverified, { block: c.block })}</span>;
  const announced = c.announcedBlock !== null && c.announcedBlock !== c.block ? c.announcedBlock : null;
  return (
    <span className="cell-sub log-check">
      {t.token.verified}
      {announced ? (
        <>
          {" "}
          {t.token.announcedAt}{" "}
          <Ext href={ex.block(announced)}>
            <span className="mono">{announced}</span>
          </Ext>
        </>
      ) : null}
    </span>
  );
}

export function Token({ symbol }: { symbol: string }) {
  const { t } = useUi();
  const load = useApi<TokenDetail>(`/api/t/${encodeURIComponent(symbol)}`);
  if (load.state === "loading") return <Status text={t.meta.loading} />;
  if (load.state === "error") return <Status text={load.status === 404 ? t.token.unknown : t.meta.error} tone="warn" />;
  return <TokenBody d={load.data} />;
}

function TokenBody({ d }: { d: TokenDetail }) {
  const { t, lang, meta } = useUi();
  const ex = useExplorer();
  const block = d.readBlock ? <Ext href={ex.block(d.readBlock)}>{fill(t.source.block, { block: d.readBlock })}</Ext> : null;
  const contract = <Ext href={ex.token(d.address)}>{fill(t.source.contract, { address: short(d.address) })}</Ext>;
  const read = d.readAt ? fill(t.source.read, { time: dateTime(lang, d.readAt) }) : null;
  const p = d.price;
  const poolLines = [p.pool?.source === "onchain" ? t.source.poolOnchain : t.source.gecko, p.pool ? fill(t.source.read, { time: dateTime(lang, p.pool.ts) }) : null, p.pool?.stale ? t.position.priceStale : null];
  const navLines = [t.source.coinbase, p.nav?.updatedAt ? fill(t.source.read, { time: dateTime(lang, p.nav.updatedAt) }) : null];
  const dash = <span className="muted">{t.wallet.noPrice}</span>;
  return (
    <>
      <p className="eyebrow">{d.name}</p>
      <h1>{d.symbol}</h1>
      <section className="facts">
        <div className="fact">
          <Figure value={d.multiplier ? fromWad(d.multiplier) : "…"} lines={[t.source.multiplier, block, contract, read]} />
          <span className="fact-label">{t.token.multiplier}</span>
        </div>
        <div className="fact">
          {p.nav?.updatedAt ? <AsOf at={p.nav.updatedAt} /> : null}
          <Figure value={p.nav ? usd(lang, p.nav.price) : dash} lines={navLines} />
          <span className="fact-label">{t.token.reference}</span>
        </div>
        <div className="fact">
          {p.pool ? <AsOf at={p.pool.ts} stale={p.pool.stale} /> : null}
          <Figure value={p.pool ? usd(lang, p.pool.price) : dash} lines={poolLines} />
          <span className="fact-label">{t.token.pool}</span>
        </div>
        <div className="fact">
          <Figure value={p.gap === null ? dash : pct(lang, p.gap)} lines={[...poolLines, ...navLines, t.source.computed]} />
          <span className="fact-label">{t.token.gap}</span>
        </div>
        {p.pool?.reserveUsd != null ? (
          <div className="fact">
            <Figure value={usd(lang, p.pool.reserveUsd)} lines={poolLines} />
            <span className="fact-label">{t.token.liquidity}</span>
          </div>
        ) : null}
      </section>

      <h2>{t.token.pending}</h2>
      <p>
        {d.pending
          ? fill(t.token.pendingLine, { date: dateTime(lang, d.pending.effectiveAt), multiplier: fromWad(d.pending.newMultiplier) })
          : t.token.noPending}
      </p>

      <h2>{t.token.history}</h2>
      {d.changes.length === 0 ? (
        <p>{t.token.noChanges}</p>
      ) : (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th scope="col">{t.token.date}</th>
                <th scope="col">{t.token.kind}</th>
                <th scope="col" className="r">{t.token.before}</th>
                <th scope="col" className="r">{t.token.after}</th>
                <th scope="col" className="r">{t.token.block}</th>
              </tr>
            </thead>
            <tbody>
              {[...d.changes].reverse().map((c) => (
                <Fragment key={c.block}>
                  <tr className="has-check">
                    <td>{date(lang, c.timestamp)}</td>
                    <td>{c.kind === "distribution" ? t.token.distribution : t.token.ratio}</td>
                    <td className="r numeral">{fromWad(c.before)}</td>
                    <td className="r numeral">{fromWad(c.after)}</td>
                    <td className="r">
                      <Ext href={ex.block(c.block)}>
                        <span className="mono">{c.block}</span>
                      </Ext>
                    </td>
                  </tr>
                  <tr className="log-row">
                    <td colSpan={5}>
                      <LogCheck c={c} />
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {meta?.relay ? (
        <Suspense fallback={null}>
          <Follow token={d.address as Hex} symbol={d.symbol} />
        </Suspense>
      ) : null}
      {meta?.miniappNotify ? (
        <Suspense fallback={null}>
          <MiniappNotices symbol={d.symbol} />
        </Suspense>
      ) : null}
      <p>
        <Link to={`/c/${encodeURIComponent(d.symbol)}`}>{fill(t.club.link, { symbol: d.symbol })}</Link>
      </p>
      {d.createdBlock ? <p className="small muted">{fill(t.token.created, { block: d.createdBlock })} · {contract}</p> : null}
    </>
  );
}

export function FeedList({ items }: { items: FeedItem[] }) {
  const { t, lang } = useUi();
  const ex = useExplorer();
  return (
    <ol className="feed">
      {items.map((c) => (
        <li key={`${c.address}-${c.block}`}>
          <span className="feed-date">{date(lang, c.timestamp)}</span>
          <span className="feed-text">{fill(t.feed.item, { symbol: c.symbol, before: fromWad(c.before), after: fromWad(c.after) })}</span>
          <span className="feed-meta">
            {c.kind === "distribution" ? t.token.distribution : t.token.ratio} ·{" "}
            <Ext href={ex.block(c.block)}>{fill(t.source.block, { block: c.block })}</Ext>
          </span>
        </li>
      ))}
    </ol>
  );
}

