// Home page first screen under the hero form (JR4): the agent proof card, then the latest notices read live from /feed.json.
// Count and timings come from limits.json web.liveStrip through /api/meta; all copy from config/i18n. While the feed loads,
// fixed-height placeholder rows hold the space, so nothing below moves when the list arrives.
import type { CSSProperties } from "react";
import type { NoticeItem, Stats } from "../api";
import { Proof } from "../components/Proof";
import { dateTime } from "../format";
import { fill } from "../i18n";
import { ago, useLiveFeed } from "../live";
import { Link } from "../router";
import { useUi } from "../ui";
import "../styles/live.css";

function LiveRow({ n, now }: { n: NoticeItem; now: number }) {
  const { t, lang } = useUi();
  const kinds = t.notices.kinds as Record<string, string>;
  return (
    <li className="live-row">
      <Link to={`/n/${n.id}`} className="live-main">
        <span className="live-sym">{n.symbol}</span>
        <time className="live-when" dateTime={n.createdAt} title={dateTime(lang, n.createdAt)}>
          {ago(lang, n.createdAt, now)}
        </time>
        <span className="live-kind">{kinds[String(n.kind)] ?? String(n.kind)}</span>
        {n.block ? <span className="live-block">{fill(t.home.liveBlock, { block: n.block })}</span> : null}
      </Link>
      {n.tx ? (
        <a className="live-tx" href={n.tx} target="_blank" rel="noopener noreferrer">
          {n.network === "base" ? t.home.liveTxBase : t.home.liveTxSepolia}
        </a>
      ) : null}
    </li>
  );
}

export function HomeLive({ s }: { s: Stats | null }) {
  const { t, meta } = useUi();
  const policy = meta?.liveStrip ?? null;
  const { live, now, again } = useLiveFeed(policy);
  const users = meta?.mintUi ? s?.sepolia?.distinctUsers ?? null : null;
  const rows = policy?.count ?? 0;
  return (
    <div className="live">
      <div className="live-proof">{s?.proof ? <Proof p={s.proof} users={users} /> : null}</div>
      {policy ? (
        <section className="live-strip" aria-labelledby="live-title" aria-busy={live.state === "loading"}>
          <div className="live-head">
            <h2 id="live-title">{t.home.liveTitle}</h2>
            <Link to="/feed" className="live-all">
              {t.home.liveAll}
            </Link>
          </div>
          <p className="live-note">{t.home.liveNote}</p>
          <div className="live-body" style={{ "--rows": rows } as CSSProperties}>
            {live.state === "ok" && live.notices.length ? (
              <ol className="live-list">
                {live.notices.map((n) => (
                  <LiveRow key={n.id} n={n} now={now} />
                ))}
              </ol>
            ) : live.state === "loading" ? (
              <ol className="live-list" aria-hidden="true">
                {Array.from({ length: rows }, (_, i) => (
                  <li key={i} className="live-row live-skel">
                    <span />
                    <span />
                  </li>
                ))}
              </ol>
            ) : live.state === "ok" ? (
              <p className="live-msg">{t.home.liveEmpty}</p>
            ) : null}
            <span className="sr-only">{live.state === "loading" ? t.home.liveLoading : null}</span>
            <div className="live-status" role="status" aria-live="polite">
              {live.state === "error" || (live.state === "ok" && live.stale) ? (
                <>
                  <p className="live-msg">{live.state === "error" ? t.home.liveError : t.home.liveStale}</p>
                  <button type="button" className="btn-line live-retry" onClick={again}>
                    {t.home.liveRetry}
                  </button>
                </>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
