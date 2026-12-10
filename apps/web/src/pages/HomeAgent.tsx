// The agent at work in the home hero (J4f): the running count of notices it has written, read from the public /v1/stats
// answer (the same figure agents and the API docs see; the site's x-pegang-client header keeps it out of usage counts), and
// one real MCP call with its answer, from content/examples/mcp-call.json. All copy from config/i18n.
import call from "../../../../content/examples/mcp-call.json";
import { useApi, type Stats } from "../api";
import { date, num } from "../format";
import { fill } from "../i18n";
import { useUi } from "../ui";
import "../styles/agent.css";

export const AGENT_STATS_PATH = "/v1/stats";
export type AgentStats = Pick<
  Stats,
  "notices" | "noticesOnchain" | "noticesSince"
>;

/** The count line itself; `v` null while /v1/stats loads (the line keeps its height). */
export function AgentCountView({ v }: { v: AgentStats | null }) {
  const { t, lang } = useUi();
  if (!v) return <p className="agent-count" aria-hidden="true" />;
  const [lead, rest] = fill(t.home.agentCount, {
    n: "\u0000",
    date: v.noticesSince ? date(lang, v.noticesSince) : "…",
  }).split("\u0000");
  return (
    <p className="agent-count">
      {lead}
      <strong className="agent-n numeral">{num(lang, v.notices)}</strong>
      {rest}
      {v.noticesOnchain > 0 ? (
        <span className="agent-chain">
          {fill(t.home.agentCountOnchain, { n: num(lang, v.noticesOnchain) })}
        </span>
      ) : null}
    </p>
  );
}

export function AgentCount() {
  const load = useApi<AgentStats>(AGENT_STATS_PATH);
  return <AgentCountView v={load.state === "ok" ? load.data : null} />;
}

/** The answer as printed: the stored JSON, two-space indented. */
export const callText = (v: unknown) => JSON.stringify(v, null, 2);

export function McpCall() {
  const { t, lang } = useUi();
  return (
    <section className="mcp-call" aria-labelledby="mcp-call-title">
      <h2 id="mcp-call-title">{t.home.mcpTitle}</h2>
      <p className="mcp-lead">{t.home.mcpLead}</p>
      <div className="mcp-pair">
        <figure className="mcp-pane">
          <figcaption>
            {t.home.mcpRequest} <code>POST {call.path}</code>
          </figcaption>
          <pre>
            <code>{callText(call.request.params)}</code>
          </pre>
        </figure>
        <figure className="mcp-pane mcp-answer">
          <figcaption>{t.home.mcpAnswer}</figcaption>
          <pre>
            <code>{callText(call.answer)}</code>
          </pre>
        </figure>
      </div>
      <p className="mcp-foot">
        {fill(t.home.mcpCaptured, { date: date(lang, call.capturedAt) })}
      </p>
    </section>
  );
}

const TOOLS = ["wallet_units", "token_multiplier", "notices", "ask"] as const;

/** Body section after the proof (page order J4f: how it works, proof, MCP, questions). */
export function McpTools() {
  const { t } = useUi();
  return (
    <section className="mcp-tools" aria-labelledby="mcp-tools-title">
      <h2 id="mcp-tools-title">{t.home.mcpToolsTitle}</h2>
      <p>{fill(t.home.mcpToolsLead, { path: call.path })}</p>
      <dl className="mcp-list">
        {TOOLS.map((k) => (
          <div key={k}>
            <dt>
              <code>{k}</code>
            </dt>
            <dd>{t.home.mcpTools[k]}</dd>
          </div>
        ))}
      </dl>
      <p>
        <a href="/skill.md" className="btn-line">
          {t.home.mcpDocs}
        </a>
      </p>
    </section>
  );
}
