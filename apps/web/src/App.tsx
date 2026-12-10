import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { Meta } from "./api";
import { Shell, Status } from "./components/Shell";
import { fill, initialLang, messages, saveLang, type Lang } from "./i18n";
import { Ask } from "./pages/Ask";
import { Bankr } from "./pages/Bankr";
import { Docs } from "./pages/Docs";
import { Home } from "./pages/Home";
import { Notice } from "./pages/Notice";
import { PassPublic } from "./pages/PassPublic";
import { About, Feed, NotFound, Stats, Tokens } from "./pages/Lists";
import { Token } from "./pages/Token";
import { Club } from "./pages/Club";
import { Wallet } from "./pages/Wallet";
import { WeeklyIndex, WeeklyReport } from "./pages/Weekly";
import { usePath } from "./router";
import { miniappReady } from "./miniapp";
import { UiContext } from "./ui";

const Pass = lazy(() => import("./pages/Pass"));
const Inbox = lazy(() => import("./pages/Inbox"));

function route(path: string, t: ReturnType<typeof messages>) {
  const [, head, arg] = path.split("/");
  const a = arg ? decodeURIComponent(arg) : "";
  switch (head) {
    case "":
      return { page: <Home />, title: t.home.title };
    case "w":
      return { page: <Wallet key={a} address={a} />, title: fill(t.wallet.title, { address: a.slice(0, 6) + "…" + a.slice(-4) }) };
    case "t":
      return { page: <Token key={a} symbol={a} />, title: fill(t.token.title, { symbol: a }) };
    case "c":
      return { page: <Club key={a} symbol={a} />, title: fill(t.club.title, { symbol: a }) };
    case "tokens":
      return { page: <Tokens />, title: t.tokens.title };
    case "feed":
      return { page: <Feed />, title: t.feed.title };
    case "n":
      return { page: <Notice key={a} id={a} />, title: fill(t.notices.pageTitle, { id: a }) };
    case "weekly":
      return a
        ? { page: <WeeklyReport key={a} date={a} />, title: fill(t.weekly.pageTitle, { date: a }) }
        : { page: <WeeklyIndex />, title: t.weekly.title };
    case "stats":
      return { page: <Stats />, title: t.stats.title };
    case "pass":
      return { page: <Suspense fallback={<Status text={t.meta.loading} />}><Pass /></Suspense>, title: t.pass.title };
    case "inbox":
      return { page: <Suspense fallback={<Status text={t.meta.loading} />}><Inbox /></Suspense>, title: t.inbox.title };
    case "p":
      return { page: <PassPublic key={a} address={a} />, title: fill(t.passPage.title, { n: "" }).trim() };
    case "about":
      return { page: <About />, title: t.about.title };
    case "ask":
      return { page: <Ask />, title: t.askPage.title };
    case "docs":
      return { page: <Docs />, title: t.apiDocs.title };
    case "bankr":
      return { page: <Bankr />, title: t.bankrPage.title };
    default:
      return { page: <NotFound />, title: t.app.name };
  }
}

export function App() {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [meta, setMeta] = useState<Meta | null>(null);
  const path = usePath();
  const t = messages(lang);

  useEffect(() => {
    fetch("/api/meta")
      .then((r) => (r.ok ? (r.json() as Promise<Meta>) : null))
      .then(setMeta)
      .catch(() => setMeta(null));
  }, []);
  useEffect(() => saveLang(lang), [lang]);
  useEffect(() => miniappReady(meta?.miniapp), [meta]);

  const ui = useMemo(() => ({ lang, t, meta, setLang: setLangState }), [lang, t, meta]);
  const { page, title } = route(path, t);
  useEffect(() => {
    document.title = title === t.app.name ? title : `${title} · ${t.app.name}`;
  }, [title, t]);

  return (
    <UiContext.Provider value={ui}>
      <Shell path={path}>{page}</Shell>
    </UiContext.Provider>
  );
}
