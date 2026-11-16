// Weekly reports (PRD 4.6.4): /weekly lists reports, /weekly/<date> shows one. Facts from recorded data only: pool gap
// against the reference price over the weekend, liquidity, last week's changes and notices, this week's scheduled updates.
import { useApi } from "../api";
import { Status } from "../components/Shell";
import { Ext } from "../components/Source";
import { dateTime, fromWad, num, pct, shortTime, usd } from "../format";
import { fill } from "../i18n";
import { Link } from "../router";
import { useExplorer, useUi } from "../ui";

interface Gap {
  gap: number;
  ts: number;
}
interface Report {
  date: string;
  weekend: { from: number; to: number };
  tokens: { token: string; symbol: string; ticks: number; gapMax: Gap; gapMin: Gap; reserveUsd: number | null }[];
  notCovered: string[];
  changes: { symbol: string; block: string; before: string; after: string }[];
  notices: { id: number; symbol: string; kind: number }[];
  scheduled: { symbol: string; newMultiplier: string; effectiveAt: string }[];
}
interface ReportView {
  report: Report;
  dataHash: string;
  document: string;
  post: { en: string; ms: string };
}
type ListItem = { date: string; dataHash: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function ReportList({ items, skip }: { items: ListItem[]; skip?: string }) {
  const shown = items.filter((i) => i.date !== skip);
  if (!shown.length) return null;
  return (
    <ol className="feed pair">
      {shown.map((i) => (
        <li key={i.date}>
          <span className="feed-text">
            <Link to={`/weekly/${i.date}`}>{i.date}</Link>
          </span>
          <span className="feed-meta">
            <a href={`/weekly/${i.date}.json`}>{i.date}.json</a>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function WeeklyIndex() {
  const { t } = useUi();
  const load = useApi<ListItem[]>("/api/weekly");
  return (
    <>
      <h1>{t.weekly.title}</h1>
      <p className="lead">{t.weekly.lead}</p>
      {load.state !== "ok" ? (
        <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} />
      ) : load.data.length ? (
        <ReportList items={load.data} />
      ) : (
        <p>{t.weekly.empty}</p>
      )}
    </>
  );
}

export function WeeklyReport({ date }: { date: string }) {
  const { t, lang } = useUi();
  const ex = useExplorer();
  const valid = DATE.test(date);
  const load = useApi<ReportView>(valid ? `/api/weekly/${date}` : null);
  const list = useApi<ListItem[]>("/api/weekly");
  if (!valid || load.state === "error") return <Status text={t.weekly.notFound} tone="warn" />;
  if (load.state !== "ok") return <Status text={t.meta.loading} />;
  const { report: r, post, dataHash } = load.data;
  const at = (g: Gap) => fill(t.weekly.gapAt, { time: shortTime(lang, g.ts) });
  const kinds = t.notices.kinds as Record<string, string>;
  return (
    <>
      <h1>{fill(t.weekly.pageTitle, { date: r.date })}</h1>
      <p className="lead">{fill(t.weekly.weekend, { from: shortTime(lang, r.weekend.from), to: shortTime(lang, r.weekend.to) })}</p>

      <h2>{t.weekly.gapsTitle}</h2>
      <div className="table-wrap">
        <table className="ledger">
          <thead>
            <tr>
              <th scope="col">{t.weekly.colToken}</th>
              <th scope="col" className="r">{t.weekly.colMax}</th>
              <th scope="col" className="r">{t.weekly.colMin}</th>
              <th scope="col" className="r">{t.weekly.colLiquidity}</th>
              <th scope="col" className="r">{t.weekly.colTicks}</th>
            </tr>
          </thead>
          <tbody>
            {r.tokens.map((x) => (
              <tr key={x.token}>
                <td>
                  <Link to={`/t/${encodeURIComponent(x.symbol)}`}>{x.symbol}</Link>
                </td>
                <td className="r numeral">
                  {pct(lang, x.gapMax.gap)}
                  <span className="cell-sub nowrap">{at(x.gapMax)}</span>
                </td>
                <td className="r numeral">
                  {pct(lang, x.gapMin.gap)}
                  <span className="cell-sub nowrap">{at(x.gapMin)}</span>
                </td>
                <td className="r numeral">{x.reserveUsd === null ? "–" : usd(lang, x.reserveUsd)}</td>
                <td className="r numeral">{num(lang, x.ticks)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.notCovered.length ? <p className="small muted">{fill(t.weekly.notCovered, { symbols: r.notCovered.join(", ") })}</p> : null}

      <h2>{t.weekly.changesTitle}</h2>
      {r.changes.length ? (
        <ol className="feed single">
          {r.changes.map((c) => (
            <li key={`${c.symbol}-${c.block}`}>
              <span className="feed-text">
                <Ext href={ex.block(c.block)}>{fill(t.weekly.change, { symbol: c.symbol, before: fromWad(c.before), after: fromWad(c.after), block: c.block })}</Ext>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p>{t.weekly.noChanges}</p>
      )}

      <h2>{t.weekly.noticesTitle}</h2>
      {r.notices.length ? (
        <ol className="feed single">
          {r.notices.map((n) => (
            <li key={n.id}>
              <span className="feed-text">
                <Link to={`/n/${n.id}`}>{fill(t.notices.item, { symbol: n.symbol, kind: kinds[String(n.kind)] ?? String(n.kind) })}</Link>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p>{t.weekly.noNotices}</p>
      )}

      <h2>{t.weekly.scheduledTitle}</h2>
      {r.scheduled.length ? (
        <ul>
          {r.scheduled.map((s) => (
            <li key={s.symbol}>{fill(t.weekly.scheduledItem, { symbol: s.symbol, after: fromWad(s.newMultiplier), time: dateTime(lang, Number(s.effectiveAt)) })}</li>
          ))}
        </ul>
      ) : (
        <p>{t.weekly.noScheduled}</p>
      )}

      <h2>{t.weekly.postTitle}</h2>
      <p className="notes break" lang={lang}>
        {post[lang]}
      </p>
      <p className="small">
        <a href={`/weekly/${r.date}.json`}>{t.weekly.document}</a>
      </p>
      <p className="small muted mono break">{dataHash}</p>

      {list.state === "ok" && list.data.some((i) => i.date !== r.date) ? (
        <>
          <h2>{t.weekly.archive}</h2>
          <ReportList items={list.data} skip={r.date} />
        </>
      ) : null}
    </>
  );
}
