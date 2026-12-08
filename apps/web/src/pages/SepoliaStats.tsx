// Base Sepolia (testnet) counts on /stats (SP5, KP24): distinct wallets first (pass or follow, project wallets excluded),
// agent notices apart and labelled as agent work, then the contracts and the excluded project wallets with explorer links.
import type { SepoliaStats as Data } from "../api";
import { Ext, Figure } from "../components/Source";
import { fill } from "../i18n";
import { num, short } from "../format";
import { useUi } from "../ui";

export function SepoliaStats({ s }: { s: Data }) {
  const { t, lang } = useUi();
  const st = t.stats;
  const asOf = s.asOfBlock ? fill(st.sepoliaAsOf, { block: s.asOfBlock }) : null;
  const lines = [asOf, s.catchingUp ? st.sepoliaCatchingUp : null];
  return (
    <section className="sepolia-stats" aria-labelledby="sepolia-title">
      <h2 id="sepolia-title">{st.sepoliaTitle}</h2>
      <p className="lead">{st.sepoliaLead}</p>
      <dl className="stat-list">
        <div>
          <dt>{st.sepoliaUsers}</dt>
          <dd>
            <Figure className="numeral" value={num(lang, s.distinctUsers)} lines={[fill(st.sepoliaUsersSplit, { holders: num(lang, s.holders), followers: num(lang, s.followers) }), ...lines]} />
          </dd>
        </div>
        <div>
          <dt>{st.sepoliaPasses}</dt>
          <dd>
            <Figure className="numeral" value={num(lang, s.passes)} lines={lines} />
          </dd>
        </div>
        <div>
          <dt>{st.sepoliaNotices}</dt>
          <dd>
            <Figure className="numeral" value={num(lang, s.agentNotices)} lines={[st.sepoliaNoticesNote, ...lines]} />
          </dd>
        </div>
      </dl>
      <h3>{st.sepoliaContracts}</h3>
      <ul className="addr-list">
        <li>
          <span>{st.sepoliaAgent}</span> <Ext href={s.contracts.agent.url}><span className="mono">{short(s.contracts.agent.address)}</span></Ext>
        </li>
        <li>
          <span>{st.sepoliaPass}</span> <Ext href={s.contracts.pass.url}><span className="mono">{short(s.contracts.pass.address)}</span></Ext>
        </li>
      </ul>
      <h3>{st.sepoliaExcluded}</h3>
      <ul className="addr-list">
        {s.projectWalletsExcluded.map((w) => (
          <li key={`${w.chainId}:${w.address}`}>
            <span>
              {w.role}, {fill(st.sepoliaChain, { id: w.chainId })}
            </span>{" "}
            <Ext href={w.url}><span className="mono">{short(w.address)}</span></Ext>
          </li>
        ))}
      </ul>
    </section>
  );
}
