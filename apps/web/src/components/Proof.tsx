// Agent proof on the home page (PH 5 #4): one scheduled multiplier change the agent recorded before it took effect.
// Every value comes from /api/stats (the stored notice); the gap is computed here from the two stored times.
import type { ProofNotice } from "../api";
import { fill } from "../i18n";
import { dateTime, fromWad, span } from "../format";
import { Link } from "../router";
import { useUi } from "../ui";
import { Figure } from "./Source";
import "../styles/proof.css";

export function Proof({ p }: { p: ProofNotice }) {
  const { t, lang } = useUi();
  const gap = fill(t.home.proofLead, span(p.leadS));
  const source = [fill(t.source.noticeTimes, { id: p.id }), fill(t.source.block, { block: p.block })];
  return (
    <section className="proof" aria-labelledby="proof-title">
      <h2 id="proof-title">{t.home.proofTitle}</h2>
      <p className="proof-body">{fill(t.home.proofBody, { symbol: p.symbol, before: fromWad(p.before), after: fromWad(p.after), lead: gap })}</p>
      <ol className="proof-line">
        <li>
          <span className="proof-label">{t.home.proofRecorded}</span>
          <span className="proof-time">{dateTime(lang, p.recordedAt)}</span>
        </li>
        <li className="proof-gap">
          <Figure value={gap} lines={source} />
        </li>
        <li>
          <span className="proof-label">{t.home.proofEffective}</span>
          <span className="proof-time">{dateTime(lang, p.effectiveAt)}</span>
        </li>
      </ol>
      <p className="proof-link">
        <Link to={`/n/${p.id}`}>{fill(t.home.proofLink, { id: p.id })}</Link>
      </p>
    </section>
  );
}
