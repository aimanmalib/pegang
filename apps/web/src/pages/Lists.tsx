import { useState } from "react";
import { useApi, type ChainStats, type FeedItem, type Stats as StatsData, type TokenSummary } from "../api";
import { Status } from "../components/Shell";
import { Figure } from "../components/Source";
import { fill } from "../i18n";
import { date, fromWad, num, pct } from "../format";
import { Link } from "../router";
import { useUi } from "../ui";
import { NoticeList } from "./Notice";
import { Usage } from "./Usage";
import { SepoliaStats } from "./SepoliaStats";
import { FeedList } from "./Token";

type SortKey = "symbol" | "multiplier" | "gap" | "distributions";

const value = (t: TokenSummary, k: SortKey): number | string =>
  k === "symbol" ? t.symbol : k === "multiplier" ? Number(t.multiplier ?? 0) : k === "gap" ? (t.price.gap ?? -Infinity) : t.distributions;

export function Tokens() {
  const { t, lang } = useUi();
  const load = useApi<TokenSummary[]>("/api/tokens");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "symbol", dir: 1 });
  if (load.state !== "ok") return <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} tone={load.state === "error" ? "warn" : undefined} />;
  const rows = [...load.data].sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
  });
  const head = (key: SortKey, label: string, right = false) => (
    <th scope="col" className={right ? "r" : undefined} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="sort" onClick={() => setSort({ key, dir: sort.key === key ? (sort.dir === 1 ? -1 : 1) : key === "symbol" ? 1 : -1 })}>
        {label}
      </button>
    </th>
  );
  return (
    <>
      <h1>{t.tokens.title}</h1>
      <p className="lead">{t.tokens.lead}</p>
      {rows.length === 0 ? (
        <p>{t.tokens.empty}</p>
      ) : (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                {head("symbol", t.tokens.symbol)}
                {head("multiplier", t.tokens.multiplier, true)}
                {head("gap", t.tokens.gap, true)}
                {head("distributions", t.tokens.distributions, true)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.address}>
                  <td>
                    <Link to={`/t/${r.symbol}`}>{r.symbol}</Link>
                    <span className="cell-sub">{r.name}</span>
                  </td>
                  <td className="r numeral">{r.multiplier ? fromWad(r.multiplier, 6) : "…"}</td>
                  <td className="r numeral">{r.price.gap === null ? "…" : pct(lang, r.price.gap)}</td>
                  <td className="r numeral">{num(lang, r.distributions)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted">{t.meta.credit}</p>
    </>
  );
}

export function Feed() {
  const { t } = useUi();
  const load = useApi<FeedItem[]>("/api/feed");
  return (
    <>
      <h1>{t.feed.title}</h1>
      <p className="lead">{t.feed.lead}</p>
      <p>
        <Link to="/weekly">{t.weekly.link}</Link>
      </p>
      <h2>{t.notices.title}</h2>
      <NoticeList />
      <h2>{t.feed.changes}</h2>
      {load.state === "ok" ? (
        load.data.length ? <FeedList items={load.data} /> : <p>{t.feed.empty}</p>
      ) : (
        <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} />
      )}
    </>
  );
}

export function Stats() {
  const { t, lang, meta } = useUi();
  const load = useApi<StatsData>("/api/stats");
  const chain = useApi<ChainStats>("/v1/stats");
  const live = chain.state === "ok" && chain.data?.live ? chain.data : null;
  if (load.state !== "ok") return <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} />;
  const s = load.data;
  const block = s.latestBlock ? fill(t.source.block, { block: s.latestBlock }) : null;
  const rows: [string, number | null, (string | null)[]][] = [
    [t.stats.tokens, s.tokensMonitored, [t.source.coinbase, block]],
    [t.stats.history, s.tokensWithHistory, [t.source.multiplier, block]],
    [t.stats.distributions, s.distributions, [t.source.multiplier, block]],
    [t.stats.ratios, s.ratioChanges, [t.source.multiplier, block]],
    [t.stats.notices, s.notices, [fill(t.source.agent, { date: s.noticesSince ? date(lang, s.noticesSince) : "…" }), fill(t.source.agentOnchain, { n: s.noticesOnchain })]],
  ];
  // Mainnet pass and onchain notice counts stay hidden until the pass flow is on (flags.json mint_ui); with Base Sepolia
  // counts present and no mainnet contracts they are left out, so the page never reads "not live" next to testnet counts.
  if (meta?.mintUi && (live || !s.sepolia)) {
    rows.push(
      [t.stats.passes, live?.passes ?? null, live ? [t.chain.title, fill(t.chain.block, { block: live.block ?? "" }), fill(t.chain.internal, { n: live.internalPasses ?? 0 })] : [t.source.notLive]],
      [t.stats.noticesOnchain, live?.noticesOnchain ?? null, live ? [t.chain.title, fill(t.chain.block, { block: live.block ?? "" })] : [t.source.notLive]],
    );
  }
  return (
    <>
      <h1>{t.stats.title}</h1>
      <p className="lead">{t.stats.lead}</p>
      <dl className="stat-list">
        {rows.map(([label, v, lines]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <Figure className="numeral" value={v === null ? <span className="muted">{t.home.notLive}</span> : num(lang, v)} lines={lines} />
            </dd>
          </div>
        ))}
        <div>
          <dt>{t.stats.block}</dt>
          <dd className="mono">{s.latestBlock ?? "…"}</dd>
        </div>
      </dl>
      {live?.clubs?.length ? (
        <>
          <h2>{t.chain.clubs}</h2>
          <dl className="stat-list">
            {live.clubs.map((c) => (
              <div key={c.address}>
                <dt className="mono">{c.symbol}</dt>
                <dd>
                  <Figure className="numeral" value={num(lang, c.size)} lines={[t.chain.title, fill(t.chain.block, { block: live.block ?? "" }), fill(t.chain.internal, { n: live.internal?.length ?? 0 })]} />
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}
      {s.sepolia ? <SepoliaStats s={s.sepolia} /> : null}
      {s.usage ? <Usage usage={s.usage} /> : null}
    </>
  );
}

export function About() {
  const { t } = useUi();
  return (
    <article className="prose">
      <h1>{t.about.title}</h1>
      <h2>{t.about.whatTitle}</h2>
      <p>{t.about.what}</p>
      <h2>{t.about.notTitle}</h2>
      <p>{t.about.not}</p>
      <p>{t.disclaimer.full}</p>
      <h2>{t.about.aiTitle}</h2>
      <p>{t.about.ai}</p>
      <h2>{t.about.apiTitle}</h2>
      <p>{t.about.api}</p>
      <p>
        <Link to="/docs">{t.about.apiLink}</Link>
      </p>
    </article>
  );
}

export function NotFound() {
  const { t } = useUi();
  return (
    <>
      <Status text={t.meta.notFound} />
      <p>
        <Link to="/">{t.meta.backHome}</Link>
      </p>
    </>
  );
}
