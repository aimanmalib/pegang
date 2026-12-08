// Agent proof card on the home page (PH 5 #4, JR4): one scheduled multiplier change the agent recorded before it took effect,
// set compact so it sits in the first screen on a phone. Every value comes from /api/stats (the stored notice); the gap is
// computed here from the two stored times, and both times sit in its source note. `users` is the Base Sepolia (testnet)
// distinctUsers figure, shown only when above 0.
import type { ProofNotice } from "../api";
import { fill } from "../i18n";
import { dateTime, fromWad, num, span } from "../format";
import { Link } from "../router";
import { useUi } from "../ui";
import { Figure } from "./Source";
import "../styles/proof.css";

export function Proof({ p, users = null }: { p: ProofNotice; users?: number | null }) {
  const { t, lang } = useUi();
  const gap = fill(t.home.proofLead, span(p.leadS));
  const source = [
    `${t.home.proofRecorded}: ${dateTime(lang, p.recordedAt)}`,
    `${t.home.proofEffective}: ${dateTime(lang, p.effectiveAt)}`,
    fill(t.source.noticeTimes, { id: p.id }),
    fill(t.source.block, { block: p.block }),
  ];
  return (
    <section className="proof" aria-labelledby="proof-title">
      <h2 id="proof-title">{t.home.proofTitle}</h2>
      <div className="proof-row">
        <Figure className="proof-gap" value={gap} lines={source} />
        <p className="proof-body">{fill(t.home.proofShort, { symbol: p.symbol, before: fromWad(p.before), after: fromWad(p.after) })}</p>
      </div>
      <p className="proof-link">
        <Link to={`/n/${p.id}`}>{fill(t.home.proofLink, { id: p.id })}</Link>
      </p>
      {users && users > 0 ? <p className="proof-users">{fill(t.home.proofUsers, { n: num(lang, users) })}</p> : null}
    </section>
  );
}
