// /docs (PRD 4.7, 4.8): the public API read from /openapi.json, one line per route with its text from config/i18n
// (apiDocs.ops.<operationId>), plus the OpenAPI file, the agent skill and the feeds. No wallet needed.
import { useApi } from "../api";
import { Status } from "../components/Shell";
import { fill } from "../i18n";
import { useUi } from "../ui";
import "../styles/docs.css";

interface Operation {
  operationId: string;
  summary: string;
  parameters?: { name: string; in: string }[];
}
interface OpenApiDoc {
  paths: Record<string, Partial<Record<"get" | "post", Operation>>>;
  "x-rate-limit": { per_ip_per_minute: number };
}

export function Docs() {
  const { t } = useUi();
  const load = useApi<OpenApiDoc>("/openapi.json");
  const ops = t.apiDocs.ops as Record<string, string>;
  return (
    <article className="prose docs">
      <h1>{t.apiDocs.title}</h1>
      <p>{t.apiDocs.lead}</p>
      <ul className="docs-files">
        {(["openapi", "skill", "bankr", "feed"] as const).map((k) => (
          <li key={k}>
            <a className="mono" href={t.apiDocs.files[k].href}>
              {t.apiDocs.files[k].href}
            </a>
            <span>{t.apiDocs.files[k].text}</span>
          </li>
        ))}
      </ul>
      <h2>{t.apiDocs.routesTitle}</h2>
      {load.state !== "ok" ? (
        <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} tone={load.state === "error" ? "warn" : undefined} />
      ) : (
        <>
          <p>{fill(t.apiDocs.limit, { n: load.data["x-rate-limit"].per_ip_per_minute })}</p>
          <ul className="docs-routes">
            {Object.entries(load.data.paths).flatMap(([path, methods]) =>
              (["get", "post"] as const).flatMap((m) => {
                const op = methods[m];
                if (!op) return [];
                const query = (op.parameters ?? []).filter((p) => p.in === "query").map((p) => `${p.name}=`);
                return [
                  <li key={`${m} ${path}`}>
                    <code className="mono">
                      <span className="docs-method">{m.toUpperCase()}</span> {path}
                      {query.length ? `?${query.join("&")}` : ""}
                    </code>
                    <p>{ops[op.operationId] ?? op.summary}</p>
                  </li>,
                ];
              }),
            )}
          </ul>
        </>
      )}
      <h2>{t.apiDocs.agentTitle}</h2>
      <p>{t.apiDocs.agent}</p>
    </article>
  );
}
