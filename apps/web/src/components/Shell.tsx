import type { ReactNode } from "react";
import { Link } from "../router";
import { useUi } from "../ui";
import { Guilloche } from "./Guilloche";
import { Mark } from "./Mark";
import { ThemeSwitch } from "./ThemeSwitch";

const NAV = [
  ["/tokens", "tokens"],
  ["/feed", "feed"],
  ["/stats", "stats"],
  ["/pass", "pass"],
  ["/inbox", "inbox"],
  ["/ask", "ask"],
  ["/about", "about"],
] as const;

export function Shell({ path, children }: { path: string; children: ReactNode }) {
  const { t, lang, setLang, meta } = useUi();
  return (
    <>
      <a className="skip" href="#main">
        {t.meta.skip}
      </a>
      <header className="hdr">
        <div className="hdr-row wrap">
          <Link to="/" className="wordmark">
            <Mark className="mark" />
            {t.app.name}
          </Link>
          <div className="hdr-tools">
            <ThemeSwitch />
            <button type="button" className="lang" onClick={() => setLang(lang === "en" ? "ms" : "en")} lang={lang === "en" ? "ms" : "en"}>
              <span aria-hidden="true">{t.nav.switchShort}</span>
              <span className="sr-only">{t.nav.switchTo}</span>
            </button>
          </div>
        </div>
        <nav className="nav wrap" aria-label={t.nav.main}>
          {NAV.filter(([to]) => (to !== "/inbox" || meta?.inbox) && (to !== "/ask" || meta?.ask)).map(([to, key]) => (
            <Link key={to} to={to} className={path.startsWith(to) ? "on" : undefined}>
              {t.nav[key]}
            </Link>
          ))}
        </nav>
        <Guilloche />
      </header>
      {meta?.mintNotice ? (
        <p className="strip" role="note">
          <span className="wrap">{t.meta.usNotice}</span>
        </p>
      ) : null}
      <main id="main" className="wrap">
        {children}
      </main>
      <footer className="ftr">
        <Guilloche />
        <div className="wrap">
          <p className="ftr-credit">
            {t.meta.credit} · {t.app.builtOn}
          </p>
          <p className="ftr-disclaimer">{t.disclaimer.full}</p>
        </div>
      </footer>
    </>
  );
}

export function Status({ text, tone }: { text: string; tone?: "warn" | undefined }) {
  return (
    <p className={`status ${tone ?? ""}`} role="status">
      {text}
    </p>
  );
}
