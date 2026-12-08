// Agent notices (PRD 4.6.2): the list on /feed and one notice on /n/<id>. Every notice links to its document, whose
// keccak256 is the dataHash; onchain notices also link to their transaction.
import type { ReactNode } from "react";
import { useApi, type NoticeFeedEntry, type NoticeItem } from "../api";
import { Status } from "../components/Shell";
import { Ext } from "../components/Source";
import { date, dateTime, fromWad } from "../format";
import { fill } from "../i18n";
import { Link } from "../router";
import { useExplorer, useUi } from "../ui";

/** Kinds whose before/after are WAD multipliers (2 scheduled, 3 changed, 4 withdrawn). */
const WAD_KINDS = new Set([2, 3, 4]);

function useNoticeText() {
  const { t } = useUi();
  const kinds = t.notices.kinds as Record<string, string>;
  return {
    title: (n: Pick<NoticeItem, "symbol" | "kind">) => fill(t.notices.item, { symbol: n.symbol, kind: kinds[String(n.kind)] ?? String(n.kind) }),
    status: (n: NoticeItem) =>
      n.status === "posted" ? fill(n.network === "base-sepolia" ? t.notices.postedSepolia : t.notices.posted, { id: n.onchainId ?? "" }) : t.notices[n.status],
  };
}

export function NoticeList() {
  const { t } = useUi();
  const load = useApi<NoticeFeedEntry[]>("/api/feed/notices");
  if (load.state !== "ok") return <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} />;
  return (
    <>
      <p className="small subscribe">
        {t.notices.subscribe} <a href="/feed.xml">{t.notices.rss}</a> · <a href="/feed.json">{t.notices.jsonFeed}</a>
      </p>
      {load.data.length ? <NoticeFeedRows entries={load.data} /> : <p>{t.notices.empty}</p>}
    </>
  );
}

/** /feed rows: single notices as usual; a day group is one row that opens to list its tokens. */
function NoticeFeedRows({ entries }: { entries: NoticeFeedEntry[] }) {
  const { t, lang } = useUi();
  const text = useNoticeText();
  const groups = t.notices.groups as Record<string, string>;
  const kinds = t.notices.kinds as Record<string, string>;
  return (
    <ol className="feed">
      {entries.map((e) => {
        if (e.type === "notice") return <NoticeRow key={e.id} n={e} />;
        const anchor = `day-${e.kind}-${e.day}`;
        const day = date(lang, `${e.day}T00:00:00Z`);
        const title = fill(groups[String(e.kind)] ?? kinds[String(e.kind)] ?? "", { count: e.count, date: day });
        const first = e.notices[0]!;
        const sameStatus = first.status !== "posted" && e.notices.every((n) => n.status === first.status);
        return (
          <li key={anchor} id={anchor} className="feed-group">
            <span className="feed-date">{day}</span>
            <details className="feed-text">
              <summary>{title}</summary>
              <ul className="feed-tokens">
                {e.notices.map((n) => (
                  <li key={n.id}>
                    <Link to={`/n/${n.id}`}>{n.symbol}</Link>
                  </li>
                ))}
              </ul>
            </details>
            <span className="feed-meta">{sameStatus ? text.status(first) : null}</span>
          </li>
        );
      })}
    </ol>
  );
}

function NoticeRow({ n }: { n: NoticeItem }) {
  const { t, lang } = useUi();
  const text = useNoticeText();
  return (
    <li>
      <span className="feed-date">{dateTime(lang, n.createdAt)}</span>
      <span className="feed-text">
        <Link to={`/n/${n.id}`}>{text.title(n)}</Link>
      </span>
      <span className="feed-meta">
        {n.tx ? <Ext href={n.tx}>{text.status(n)}</Ext> : text.status(n)} · <a href={`/n/${n.id}.json`}>{t.notices.document}</a>
      </span>
    </li>
  );
}

/** Notice rows with date, title, status and document link (/feed and /c/<symbol>). */
export function NoticeRows({ items }: { items: NoticeItem[] }) {
  return (
    <ol className="feed">
      {items.map((n) => (
        <NoticeRow key={n.id} n={n} />
      ))}
    </ol>
  );
}

function value(kind: number, v: string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "–";
  return WAD_KINDS.has(kind) ? fromWad(v) : v;
}

export function Notice({ id }: { id: string }) {
  const { t, lang } = useUi();
  const text = useNoticeText();
  const ex = useExplorer();
  const load = useApi<NoticeItem>(/^\d{1,12}$/.test(id) ? `/api/notices/${id}` : null);
  if (!/^\d{1,12}$/.test(id) || load.state === "error") return <Status text={t.notices.missing} tone="warn" />;
  if (load.state !== "ok") return <Status text={t.meta.loading} />;
  const n = load.data;
  const d = n.doc ?? {};
  const rows: [string, ReactNode][] = [
    [t.notices.kindLabel, (t.notices.kinds as Record<string, string>)[String(n.kind)] ?? String(n.kind)],
    n.kind === 6 && d.ref
      ? [t.weekly.title, <Link to={`/weekly/${d.ref}`}>{d.ref}</Link>]
      : [t.notices.token, <Link to={`/t/${encodeURIComponent(n.symbol)}`}>{n.symbol}</Link>],
    [t.notices.before, value(n.kind, d.before)],
    [t.notices.after, value(n.kind, d.after)],
    [t.notices.block, d.block ? <Ext href={ex.block(d.block)}>{d.block}</Ext> : "–"],
  ];
  if (d.effectiveAt) rows.push([t.notices.effectiveAt, dateTime(lang, Number(d.effectiveAt))]);
  rows.push(
    [t.notices.recorded, dateTime(lang, n.createdAt)],
    [t.notices.status, n.tx ? <Ext href={n.tx}>{text.status(n)}</Ext> : text.status(n)],
    [t.notices.hash, <span className="mono">{n.dataHash}</span>],
    [t.notices.document, <a href={`/n/${n.id}.json`}>{`/n/${n.id}.json`}</a>],
  );
  return (
    <>
      <h1>{fill(t.notices.pageTitle, { id: n.id })}</h1>
      <p className="lead">{text.title(n)}</p>
      <dl className="stat-list stat-stack">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
