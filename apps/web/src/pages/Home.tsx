import { useState, type FormEvent } from "react";
import example from "../../../../content/examples/wallet-card.json";
import { useApi, type Stats } from "../api";
import { Figure } from "../components/Source";
import { fill } from "../i18n";
import { num, isWallet } from "../format";
import { navigate } from "../router";
import { useUi } from "../ui";
import { Guilloche } from "../components/Guilloche";

export function Home() {
  const { t, lang } = useUi();
  const [value, setValue] = useState("");
  const [bad, setBad] = useState(false);
  const stats = useApi<Stats>("/api/stats");
  const s = stats.state === "ok" ? stats.data : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (!isWallet(v)) return setBad(true);
    navigate(`/w/${v}`);
  };

  const notLive = <span className="muted">{t.home.notLive}</span>;
  return (
    <>
      <section className="hero">
        <h1>{t.app.tagline}</h1>
        <p className="lead">{t.home.lead}</p>
        <form className="lookup" onSubmit={submit} noValidate>
          <label htmlFor="wallet">{t.home.field}</label>
          <div className="lookup-row">
            <input
              id="wallet"
              name="wallet"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder={t.home.placeholder}
              value={value}
              aria-invalid={bad}
              aria-describedby={bad ? "wallet-err" : undefined}
              onChange={(e) => {
                setValue(e.target.value);
                setBad(false);
              }}
            />
            <button type="submit">{t.home.submit}</button>
          </div>
          {bad ? (
            <p id="wallet-err" className="field-err">
              {t.home.invalid}
            </p>
          ) : null}
        </form>
      </section>

      <section className="facts" aria-label={t.stats.title}>
        <div className="fact">
          <Figure value={s ? num(lang, s.tokensMonitored) : "…"} lines={[t.source.coinbase, s?.latestBlock ? fill(t.source.block, { block: s.latestBlock }) : null]} />
          <span className="fact-label">{t.home.factTokens}</span>
        </div>
        <div className="fact">
          <Figure value={s?.passHolders != null ? num(lang, s.passHolders) : notLive} lines={[t.source.notLive]} />
          <span className="fact-label">{t.home.factPasses}</span>
        </div>
        <div className="fact">
          <Figure value={s?.notices != null ? num(lang, s.notices) : notLive} lines={[t.source.notLive]} />
          <span className="fact-label">{t.home.factNotices}</span>
        </div>
      </section>

      <section className="split">
        <div>
          <h2>{t.home.howTitle}</h2>
          <ol className="steps">
            <li>{t.home.step1}</li>
            <li>{t.home.step2}</li>
            <li>{t.home.step3}</li>
          </ol>
        </div>
        <div>
          <h2>{t.home.exampleTitle}</h2>
          <article className="cert">
            <Guilloche className="cert-band" />
            <p className="cert-tag">{t.home.exampleLabel}</p>
            <p className="cert-symbol">{example.symbol}</p>
            <dl className="cert-grid">
              <dt>{t.wallet.tokenUnits}</dt>
              <dd className="numeral">{num(lang, example.tokenUnits, 8)}</dd>
              <dt>{t.wallet.shareUnits}</dt>
              <dd className="numeral">{num(lang, example.shareUnits, 8)}</dd>
            </dl>
            <p className="cert-foot">
              {fill(t.wallet.eventsHeld, { held: example.eventsHeld, total: example.eventsTotal })} · {fill(t.source.block, { block: example.block })}
            </p>
          </article>
        </div>
      </section>
    </>
  );
}
