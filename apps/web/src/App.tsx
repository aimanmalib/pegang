import { useState } from "react";
import { messages, type Lang } from "./i18n";

// Scaffold page only. The designed pages arrive with docs/DESIGN.md.
export function App() {
  const [lang, setLang] = useState<Lang>("en");
  const t = messages(lang);
  return (
    <main lang={lang}>
      <h1>{t.app.name}</h1>
      <p>{t.app.tagline}</p>
      <button type="button" onClick={() => setLang(lang === "en" ? "ms" : "en")}>
        {t.nav.language}: {t.nav.languageName}
      </button>
      <footer>
        <p>{t.disclaimer.full}</p>
      </footer>
    </main>
  );
}
