// /bankr (PH 8.2 #7): what the read-only Bankr skill is, how to add it, what it answers and what it does not do. The skill file
// itself is served by the API at /bankr/SKILL.md from content/bankr/pegang/; every line of text here comes from config/i18n.
import { catalogLine, configuredSkill } from "../bankrCatalog";
import { Link } from "../router";
import { useUi } from "../ui";
import "../styles/docs.css";

export function Bankr() {
  const { t } = useUi();
  const b = t.bankrPage;
  const [before, after] = b.routes.split(b.routesLink);
  const catalog = catalogLine(configuredSkill, b.catalog);
  return (
    <article className="prose docs">
      <h1>{b.title}</h1>
      <p>{b.lead}</p>
      <ul className="docs-files">
        <li>
          <a className="mono" href={b.file.href}>
            {b.file.href}
          </a>
          <span>{b.file.text}</span>
        </li>
      </ul>
      {catalog && (
        <p>
          {catalog.text}{" "}
          <a href={catalog.url} rel="noopener">
            {catalog.url.replace(/^https:\/\//, "")}
          </a>
        </p>
      )}
      <h2>{b.stepsTitle}</h2>
      <ol className="docs-steps">
        {b.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <h2>{b.asksTitle}</h2>
      <ul className="docs-asks">
        {b.asks.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <p>
        {before}
        <Link to="/docs">{b.routesLink}</Link>
        {after}
      </p>
      <h2>{b.notTitle}</h2>
      <ul className="docs-steps">
        {b.not.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <p className="docs-note">{b.note}</p>
    </article>
  );
}
