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
import { AgentCount } from "./HomeAgent";
import "../styles/live.css";

/** Explorer link mark: a box with an arrow leaving it, drawn in the row's ink. The full network label is the link's text. */
function TxMark() {
  return (
    <svg className="live-tx-mark" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M9 2.5h4.5V7M13.5 2.5 7 9M11.5 9.5v3.5a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5h3.5" />
    </svg>
  );
}

// A notice on chain keeps the row's one height: its explorer link is a square tap target at the row's end, not a second line.
function LiveRow({ n, now }: { n: NoticeItem; now: number }) {
  const { t, lang } = useUi();
  const kinds = t.notices.kinds as Record<string, string>;
  const txLabel = n.network === "base" ? t.home.liveTxBase : t.home.liveTxSepolia;
  return (
    <li className={n.tx ? "live-row live-row-tx" : "live-row"}>
      <Link to={`/n/${n.id}`} className="live-main">
        <span className="live-sym">{n.symbol}</span>
        <time className="live-when" dateTime={n.createdAt} title={dateTime(lang, n.createdAt)}>
          {ago(lang, n.createdAt, now)}
        </time>
        <span className="live-kind">{kinds[String(n.kind)] ?? String(n.kind)}</span>
        {n.block ? <span className="live-block">{fill(t.home.liveBlock, { block: n.block })}</span> : null}
      </Link>
      {n.tx ? (
        <a className="live-tx" href={n.tx} target="_blank" rel="noopener noreferrer" title={txLabel}>
          <TxMark />
          <span className="sr-only">{txLabel}</span>
        </a>
      ) : null}
    </li>
  );
}

/** The loaded rows. Once any row is on chain, every row keeps the explorer column so times and blocks line up. */
export function LiveList({ notices, now }: { notices: NoticeItem[]; now: number }) {
  return (
    <ol className={notices.some((n) => n.tx) ? "live-list live-list-tx" : "live-list"}>
      {notices.map((n) => (
        <LiveRow key={n.id} n={n} now={now} />
      ))}
    </ol>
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
      <AgentCount />
      <div className="live-proof">{s?.proof ? <Proof p={s.proof} users={users} /> : null}</div>
      {policy ? (
        <section className="live-strip" aria-labelledby="live-title" aria-busy={live.state === "loading"}>
          <div className="live-head">
            <h2 id="live-title">{t.home.liveTitle}</h2>
            <Link to="/feed" className="live-all">
              {t.home.liveAll}
            </Link>
          </div>
          <div className="live-body" style={{ "--rows": rows } as CSSProperties}>
            {live.state === "ok" && live.notices.length ? (
              <LiveList notices={live.notices} now={now} />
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
          <p className="live-note">{t.home.liveNote}</p>
        </section>
      ) : null}
    </div>
  );
}
