import { useRetryingApi, type TokenPosition, type WalletView } from "../api";
import { Status } from "../components/Shell";
import { Ext, Figure } from "../components/Source";
import { AsOf } from "../components/AsOf";
import { fill } from "../i18n";
import { dateTime, fromRaw, isWallet, num, pct, short, usd } from "../format";
import { Link } from "../router";
import { useExplorer, useUi } from "../ui";
import { followSymbol } from "../wallet-next";
import "../styles/pass.css";

export function Wallet({ address }: { address: string }) {
  const { t, meta } = useUi();
  const valid = isWallet(address);
  const policy = meta?.walletRetries ?? null;
  const load = useRetryingApi<WalletView>(valid ? `/api/w/${address}` : null, policy);
  if (!valid) return <Status text={t.wallet.invalid} tone="warn" />;

  let body;
  if (load.state === "loading") {
    // While a retry is due (ADR 0031) the page says so instead of failing; the first try shows the plain loading line.
    body = load.attempt > 0 || load.waiting ? <Status text={fill(t.wallet.retrying, { attempt: load.attempt + (load.waiting ? 1 : 0), count: load.policy?.count ?? 0 })} /> : <Status text={t.meta.loading} />;
  } else if (load.state === "error" && load.status !== 429 && load.status !== 400) {
    body = (
      <div className="status warn wallet-retry" role="status">
        <p>{t.wallet.unavailable}</p>
        <button type="button" className="btn-quiet" onClick={load.again}>
          {t.wallet.retry}
        </button>
      </div>
    );
  } else if (load.state === "error") {
    const text = load.status === 429 ? fill(t.wallet.limited, { seconds: load.body?.retryAfterS ?? 60 }) : t.wallet.invalid;
    body = <Status text={text} tone="warn" />;
  } else body = <Holdings view={load.data} />;

  return (
    <>
      <p className="eyebrow">{t.app.name}</p>
      <h1 className="addr-title">
        <span className="sr-only">{fill(t.wallet.title, { address })}</span>
        <span aria-hidden="true" className="mono">
          {short(address)}
        </span>
      </h1>
      {body}
      <p className="small muted">{t.meta.noindex}</p>
      <p>
        <Link to="/">{t.wallet.another}</Link>
      </p>
    </>
  );
}

export function Holdings({ view }: { view: WalletView }) {
  const { t, lang, meta } = useUi();
  const n = view.tokens.length;
  const summary = n === 0 ? t.wallet.summaryNone : n === 1 ? t.wallet.summaryOne : t.wallet.summary;
  return (
    <>
      {view.stale && view.asOfBlock && view.asOf ? (
        <Status text={fill(t.wallet.staleAsOf, { block: view.asOfBlock, time: dateTime(lang, view.asOf) })} tone="warn" />
      ) : null}
      <p className="lead">{fill(summary, { block: view.block, count: n })}</p>
      {view.pendingTokens > 0 ? <p className="small">{fill(t.wallet.pending, { count: view.pendingTokens })}</p> : null}
      <div className="cards">
        {view.tokens.map((p) => (
          <Holding key={p.token} p={p} gap={view.prices[p.token.toLowerCase()]?.gap ?? null} block={view.block} symbol={view.symbols[p.token.toLowerCase()]?.symbol ?? short(p.token)} />
        ))}
      </div>
      {n > 0 ? (
        <div className="notes">
          <p>{t.wallet.explainUnits}</p>
          <p>{t.wallet.explainDividend}</p>
          <p>{t.position.notCounted}</p>
          {meta?.mintUi ? null : <p>{t.wallet.passSoon}</p>}
        </div>
      ) : null}
      {n > 0 && meta?.mintUi ? <NextSteps symbol={followSymbol(view)} /> : null}
      <Subscribe address={view.wallet} />
    </>
  );
}

// With the pass flow on (flags.json mint_ui, read through /api/meta) a holder gets the two next steps instead of the
// "opens when live" line; with it off the old line stays (ADR 0052).
function NextSteps({ symbol }: { symbol: string | null }) {
  const { t } = useUi();
  return (
    <div className="wallet-next">
      <Link to="/pass" className="btn-main">
        {t.wallet.takePass}
      </Link>
      {symbol ? (
        <Link to={`/t/${symbol}`} className="btn-quiet">
          {fill(t.wallet.follow, { symbol })}
        </Link>
      ) : null}
    </div>
  );
}

// Per wallet notice feeds served by the API (/w/<address>/feed.xml and feed.json, J2l). Plain links: a feed reader takes
// the URL; the page never stores the address.
function Subscribe({ address }: { address: string }) {
  const { t } = useUi();
  const base = `/w/${address}`;
  return (
    <section className="wallet-feed" aria-labelledby="wallet-feed-h">
      <h2 id="wallet-feed-h">{t.wallet.subscribe}</h2>
      <p className="small">{t.wallet.subscribeNote}</p>
      <p className="wallet-feed-links">
        <a href={`${base}/feed.xml`} type="application/rss+xml">
          {t.wallet.subscribeRss}
        </a>
        <a href={`${base}/feed.json`} type="application/feed+json">
          {t.wallet.subscribeJson}
        </a>
      </p>
    </section>
  );
}

function priceLines(p: TokenPosition, t: ReturnType<typeof useUi>["t"], lang: ReturnType<typeof useUi>["lang"]) {
  if (!p.price) return [t.wallet.noPrice];
  const label = p.price.source === "reference" ? `${t.position.priceReference}: ${t.source.coinbase}` : `${t.position.pricePool}: ${t.source.gecko}`;
  const at = p.price.at === null ? null : fill(t.source.read, { time: dateTime(lang, p.price.at) });
  return [label, at, p.price.stale ? t.position.priceStale : null, t.source.computed];
}

function Holding({ p, gap, block, symbol }: { p: TokenPosition; gap: number | null; block: string; symbol: string }) {
  const { t, lang } = useUi();
  const ex = useExplorer();
  const blockLine = (
    <Ext href={ex.block(block)}>{fill(t.source.block, { block })}</Ext>
  );
  const contract = <Ext href={ex.token(p.token)}>{fill(t.source.contract, { address: short(p.token) })}</Ext>;
  return (
    <article className="cert">
      <header className="cert-head">
        <h2 className="cert-symbol">
          <Link to={`/t/${symbol}`}>{symbol}</Link>
        </h2>
        {p.price?.stale ? <span className="tag warn">{t.position.priceStale}</span> : null}
      </header>
      <dl className="cert-grid">
        <dt>{t.wallet.tokenUnits}</dt>
        <dd>
          <Figure className="numeral" value={num(lang, fromRaw(p.raw), 8)} lines={[t.source.balance, blockLine, contract]} />
        </dd>
        <dt>{t.wallet.shareUnits}</dt>
        <dd>
          <Figure className="numeral" value={num(lang, p.units, 8)} lines={[t.wallet.explainUnits, t.source.multiplier, blockLine]} />
        </dd>
        <dt>{t.wallet.value}</dt>
        <dd>
          <Figure className="numeral" value={p.valueUsd === null ? <span className="muted">{t.wallet.noPrice}</span> : usd(lang, p.valueUsd)} lines={priceLines(p, t, lang)} />
          {p.price ? <AsOf className="dd-sub" at={p.price.at} /> : null}
        </dd>
        <dt>{fill(t.wallet.eventsHeld, { held: p.eventsHeld, total: p.distributions })}</dt>
        <dd>
          <Figure
            className="numeral"
            value={p.dividendUnits === null ? <span className="muted">{t.position.historyUnavailable}</span> : num(lang, p.dividendUnits, 8)}
            lines={[t.wallet.explainDividend, t.source.archive, contract]}
          />
          <span className="dd-sub">{t.wallet.dividendUnits}</span>
        </dd>
        {p.dividendValueUsd !== null ? (
          <>
            <dt>{t.wallet.dividendValue}</dt>
            <dd>
              <Figure className="numeral" value={usd(lang, p.dividendValueUsd)} lines={priceLines(p, t, lang)} />
            </dd>
          </>
        ) : null}
        <dt>{t.wallet.gap}</dt>
        <dd>
          <Figure
            className="numeral"
            value={gap === null ? <span className="muted">{t.wallet.noPrice}</span> : pct(lang, gap)}
            lines={[`${t.position.pricePool}: ${t.source.gecko}`, `${t.position.priceReference}: ${t.source.coinbase}`, t.source.computed]}
          />
        </dd>
      </dl>
      {p.pending ? (
        <p className="cert-note">{fill(t.wallet.pending, { date: dateTime(lang, p.pending.effectiveAt), units: num(lang, p.pending.unitsAfter, 8) })}</p>
      ) : null}
      <p className="cert-foot">
        {t.wallet.proof}: {blockLine} · {contract}
      </p>
    </article>
  );
}
