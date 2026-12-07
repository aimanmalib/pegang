// Use of Pegang on /stats (KP28): off chain counts for today and the window, apart from every chain count, and how they are made.
import type { UsageSummary } from "../api";
import { fill } from "../i18n";
import { date, num } from "../format";
import { useUi } from "../ui";

const METRICS = ["wallet_lookups", "v1_calls_program", "skill_fetches", "mcp_calls"] as const;

export function Usage({ usage }: { usage: UsageSummary }) {
  const { t, lang } = useUi();
  const u = t.usage;
  return (
    <section className="usage" aria-labelledby="usage-title">
      <h2 id="usage-title">{u.title}</h2>
      <p className="lead">{u.lead}</p>
      <div className="table-wrap">
        <table className="ledger">
          <thead>
            <tr>
              <td />
              <th scope="col" className="r">{u.today}</th>
              <th scope="col" className="r">{fill(u.window, { n: usage.windowDays })}</th>
            </tr>
          </thead>
          <tbody>
            {METRICS.map((m) => (
              <tr key={m}>
                <th scope="row">{u[m]}</th>
                <td className="r numeral">{num(lang, usage.today[m])}</td>
                <td className="r numeral">{num(lang, usage.last7d[m])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="usage-since">{usage.since ? fill(u.since, { date: date(lang, `${usage.since}T00:00:00Z`) }) : u.empty}</p>
      <h3>{u.howTitle}</h3>
      <p className="usage-method">{u.method}</p>
    </section>
  );
}
