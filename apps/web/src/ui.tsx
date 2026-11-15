import { createContext, useContext } from "react";
import type { Meta } from "./api";
import { messages, type Lang } from "./i18n";

export interface Ui {
  lang: Lang;
  t: ReturnType<typeof messages>;
  meta: Meta | null;
  setLang: (l: Lang) => void;
}

export const UiContext = createContext<Ui | null>(null);

export function useUi(): Ui {
  const ui = useContext(UiContext);
  if (!ui) throw new Error("UiContext missing");
  return ui;
}

/** Explorer link built from the explorer base the API reports (config/limits.json web.source_explorer). */
export function useExplorer() {
  const { meta } = useUi();
  const base = meta?.explorer ?? null;
  return {
    block: (b: string) => (base ? `${base}/block/${b}` : null),
    token: (a: string) => (base ? `${base}/token/${a}` : null),
  };
}
