// /c/<symbol> (PRD 4.8): the holder club of one token. Club size from the PegangPass contract (internal wallets left
// out), holders of the token from GeckoTerminal with its time, the share in the club, the latest members (shortened,
// linked to their pass page) and the token's notices. Before the contracts exist the chain figures say "not live".
import { useApi, type ClubData } from "../api";
import { Status } from "../components/Shell";
import { Ext, Figure } from "../components/Source";
import { dateTime, num, pct, short } from "../format";
import { fill } from "../i18n";
import { Link } from "../router";
import { useExplorer, useUi } from "../ui";
import { NoticeRows } from "./Notice";

export function Club({ symbol }: { symbol: string }) {
  const { t } = useUi();
  const load = useApi<ClubData>(`/api/c/${encodeURIComponent(symbol)}`);
  if (load.state === "loading") return <Status text={t.meta.loading} />;
  if (load.state === "error") return <Status text={load.status === 404 ? t.token.unknown : t.meta.error} tone="warn" />;
  return <ClubBody c={load.data} />;
}

function ClubBody({ c }: { c: ClubData }) {
  const { t, lang } = useUi();
  const ex = useExplorer();
  const s = { symbol: c.symbol };
  const notLive = <span className="muted">{t.home.notLive}</span>;
  const dash = <span className="muted">{t.club.holdersNone}</span>;
  const chainLines = c.size
    ? [t.club.sizeSource, <Ext href={ex.block(c.size.block)}>{fill(t.chain.block, { block: c.size.block })}</Ext>, fill(t.chain.internal, { n: c.size.internalIn })]
    : [c.live ? t.meta.error : t.source.notLive];
  const holderLines = [
    t.club.holdersSource,
    c.holders?.updatedAt ? fill(t.club.holdersUpdated, { time: dateTime(lang, c.holders.updatedAt) }) : null,
    c.holders ? fill(t.source.read, { time: dateTime(lang, c.holders.fetchedAt) }) : null,
  ];
  return (
    <>
      <p className="eyebrow">{c.name}</p>
      <h1>{fill(t.club.title, s)}</h1>
      <p className="lead">{fill(t.club.lead, s)}</p>
      <section className="facts">
        <div className="fact">
          <Figure value={c.size ? num(lang, c.size.size) : notLive} lines={chainLines} />
          <span className="fact-label">{t.club.size}</span>
        </div>
        <div className="fact">
          <Figure value={c.holders ? num(lang, c.holders.count) : dash} lines={holderLines} />
          <span className="fact-label">{fill(t.club.holders, s)}</span>
        </div>
        <div className="fact">
          <Figure value={c.share === null ? (c.size ? dash : notLive) : pct(lang, c.share)} lines={[...chainLines, ...holderLines, t.source.computed]} />
          <span className="fact-label">{t.club.share}</span>
        </div>
      </section>

      <h2>{t.club.members}</h2>
      <Members c={c} />

      <h2>{fill(t.club.notices, s)}</h2>
      {c.notices.length ? <NoticeRows items={c.notices} /> : <p>{t.club.noticesEmpty}</p>}

      <p className="small">
        <Link to={`/t/${encodeURIComponent(c.symbol)}`}>{fill(t.club.toToken, s)}</Link>
      </p>
    </>
  );
}

function Members({ c }: { c: ClubData }) {
  const { t } = useUi();
  const ex = useExplorer();
  if (!c.live) return <p className="muted">{t.source.notLive}</p>;
  if (!c.members) return <p className="muted">{t.club.membersUnavailable}</p>;
  return (
    <>
      {c.members.list.length ? (
        <ol className="feed members">
          {c.members.list.map((m) => (
            <li key={m.address}>
              <span className="feed-text mono">
                <Link to={`/p/${m.address}`}>{short(m.address)}</Link>
              </span>
              <span className="feed-meta">
                <Ext href={ex.block(m.block)}>{fill(t.club.joined, { block: m.block })}</Ext>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p>{t.club.membersEmpty}</p>
      )}
      <p className="small muted">{fill(t.club.membersSource, { block: c.members.block })}</p>
    </>
  );
}
