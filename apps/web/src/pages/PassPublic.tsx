// /p/<address> (PRD 4.8, 4.9): the public pass page. Pass number, date, clubs, receipts and dividend events, read from the
// contract at a stated block. Amounts are not shown. Share button opens an editable X post with the card URL.
import { useApi } from "../api";
import { Status } from "../components/Shell";
import { Figure } from "../components/Source";
import { fill, LOCALE } from "../i18n";
import { num } from "../format";
import { Link } from "../router";
import { useUi } from "../ui";
import "../styles/pass.css";

interface PassView {
  address: string;
  id: string;
  since: number;
  block: string;
  clubs: { address: string; symbol: string }[];
  receipts: number;
  dividendEvents: number;
}

export function shareUrl(intent: string, text: string, url: string): string {
  return `${intent}?${new URLSearchParams({ text, url }).toString()}`;
}

export function ShareCard({ address, id, symbol }: { address: string; id: string; symbol: string | null }) {
  const { t, lang, meta } = useUi();
  const page = `${meta?.publicUrl ?? window.location.origin}/p/${address}`;
  const text = fill(symbol ? t.passPage.shareText : t.passPage.shareTextPlain, { symbol: symbol ?? "", n: id });
  return (
    <figure className="share-card">
      <img src={`/card/p/${address}.png?lang=${lang}`} width={1200} height={675} alt={fill(t.passPage.cardAlt, { n: id })} />
      <figcaption>
        <a className="btn-main" href={meta?.shareIntent ? shareUrl(meta.shareIntent, text, page) : undefined} target="_blank" rel="noopener noreferrer">
          {t.passPage.share}
        </a>
      </figcaption>
    </figure>
  );
}

export function PassPublic({ address }: { address: string }) {
  const { t, lang } = useUi();
  const load = useApi<{ pass: PassView }>(`/api/p/${encodeURIComponent(address)}`);
  if (load.state === "loading") return <Status text={t.meta.loading} />;
  if (load.state === "error") return <Status text={load.status === 404 ? t.passPage.noPass : t.meta.error} />;
  const p = load.data.pass;
  const src = [fill(t.passPage.source, { block: p.block })];
  const date = new Date(p.since * 1000).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <>
      <h1>{fill(t.passPage.title, { n: p.id })}</h1>
      <p className="lead mono">
        {t.passPage.holder}: {p.address.slice(0, 6)}…{p.address.slice(-4)}
      </p>
      <dl className="stat-list">
        <div>
          <dt>{t.passPage.since}</dt>
          <dd>
            <Figure value={date} lines={src} />
          </dd>
        </div>
        <div>
          <dt>{t.passPage.events}</dt>
          <dd>
            <Figure className="numeral" value={num(lang, p.dividendEvents)} lines={[...src, t.source.multiplier]} />
          </dd>
        </div>
        <div>
          <dt>{t.passPage.receipts}</dt>
          <dd>
            <Figure className="numeral" value={num(lang, p.receipts)} lines={src} />
          </dd>
        </div>
      </dl>
      <h2>{t.passPage.clubs}</h2>
      <ul className="club-chips">
        {p.clubs.map((c) => (
          <li key={c.address}>
            <Link to={`/t/${encodeURIComponent(c.symbol)}`} className="chip">
              {c.symbol}
            </Link>
          </li>
        ))}
      </ul>
      <p className="muted">{t.passPage.amountsHidden}</p>
      <ShareCard address={p.address} id={p.id} symbol={p.clubs[0]?.symbol ?? null} />
    </>
  );
}
