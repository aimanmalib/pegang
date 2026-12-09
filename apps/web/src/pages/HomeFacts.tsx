import type { Stats } from "../api";
import { AsOf } from "../components/AsOf";
import { Figure } from "../components/Source";
import { date, num, isWallet } from "../format";
import { fill } from "../i18n";
import { Link } from "../router";
import { useUi } from "../ui";

/** "See a sample wallet" under the lookup form (TM3): a public holder from limits.json web.sampleWallet, read through /api/meta.
 * The row keeps its height while meta loads, so the form does not move when the link appears. */
export function SampleWallet() {
  const { t, meta } = useUi();
  const w = meta?.sampleWallet;
  return (
    <p className="sample">
      {w && isWallet(w) ? (
        <>
          <Link to={`/w/${w}`} className="btn-line" aria-describedby="sample-note">
            {t.home.sample}
          </Link>
          <span id="sample-note" className="sample-note">{t.home.sampleNote}</span>
        </>
      ) : null}
    </p>
  );
}

/** The number strip (TM3, KP24): what Pegang reads from Base mainnet apart from what its contracts record on Base Sepolia (testnet).
 * Users and agent notices are separate figures and never added together; 0 is shown as 0. */
export function HomeFacts({ s }: { s: Stats | null }) {
  const { t, lang, meta } = useUi();
  const block = s?.latestBlock ? fill(t.source.block, { block: s.latestBlock }) : null;
  const sep = meta?.mintUi ? s?.sepolia ?? null : null;
  return (
    <section className="facts-net" aria-label={t.stats.title}>
      <div className="fact-net" role="group" aria-labelledby="net-main">
        <p id="net-main" className="fact-net-name">
          {t.home.netMainnet}
        </p>
        <div className="fact-row">
          <div className="fact">
            <Figure value={s ? num(lang, s.tokensMonitored) : "…"} lines={[t.source.coinbase, block]} />
            <span className="fact-label">{t.home.factTokens}</span>
          </div>
          <div className="fact">
            <Figure value={s ? num(lang, s.notices) : "…"} lines={s ? [fill(t.source.agent, { date: s.noticesSince ? date(lang, s.noticesSince) : "…" }), sep ? null : fill(t.source.agentOnchain, { n: s.noticesOnchain })] : []} />
            <span className="fact-label">{t.home.factNotices}</span>
          </div>
          <div className="fact">
            <Figure value={s ? num(lang, s.distributions) : "…"} lines={[t.source.multiplier, block]} />
            <span className="fact-label">{t.home.factDistributions}</span>
          </div>
          {s?.prices && s.prices.total > 0 ? (
            <div className="fact">
              <AsOf at={s.prices.newestAsOf} />
              <Figure value={fill(t.home.factPricesValue, { fresh: num(lang, s.prices.fresh), total: num(lang, s.prices.total) })} lines={[t.source.gecko]} />
              <span className="fact-label">{fill(t.home.factPrices, { minutes: Math.round(s.prices.staleAfterS / 60) })}</span>
            </div>
          ) : null}
          {meta?.mintUi && s && !s.sepolia ? (
            <div className="fact">
              <Figure value={s.passHolders != null ? num(lang, s.passHolders) : <span className="muted">{t.home.notLive}</span>} lines={[t.source.notLive]} />
              <span className="fact-label">{t.home.factPasses}</span>
            </div>
          ) : null}
        </div>
      </div>
      {sep ? (
        <div className="fact-net fact-net-test" role="group" aria-labelledby="net-test">
          <p id="net-test" className="fact-net-name">
            {t.home.netSepolia}
          </p>
          <div className="fact-row">
            <div className="fact">
              <Figure
                value={num(lang, sep.distinctUsers)}
                lines={[fill(t.stats.sepoliaUsersSplit, { holders: num(lang, sep.holders), followers: num(lang, sep.followers) }), sep.asOfBlock ? fill(t.stats.sepoliaAsOf, { block: sep.asOfBlock }) : null, t.stats.sepoliaExcluded]}
              />
              <span className="fact-label">{t.home.factSepoliaUsers}</span>
            </div>
            <div className="fact">
              <Figure value={num(lang, sep.agentNotices)} lines={[t.stats.sepoliaNoticesNote, sep.asOfBlock ? fill(t.stats.sepoliaAsOf, { block: sep.asOfBlock }) : null]} />
              <span className="fact-label">{t.home.factAgentOnchain}</span>
            </div>
          </div>
          <p className="fact-net-links">
            <span>{t.home.netSepoliaLink}:</span>
            <a href={sep.contracts.pass.url} target="_blank" rel="noopener noreferrer">
              {t.stats.sepoliaPass}
            </a>
            <a href={sep.contracts.agent.url} target="_blank" rel="noopener noreferrer">
              {t.stats.sepoliaAgent}
            </a>
          </p>
        </div>
      ) : null}
    </section>
  );
}
