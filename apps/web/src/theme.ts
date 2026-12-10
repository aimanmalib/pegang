// Colour theme (J4f). public/theme.js sets <html data-theme> before the first paint from the saved choice or the device
// setting; this module reads it back, follows the device while nothing is saved, and saves the header switch.
import { useEffect, useState } from "react";

export type Theme = "light" | "dark";
const STORE_KEY = "pegang.theme";
const QUERY = "(prefers-color-scheme: dark)";

export function saved(): Theme | null {
  try {
    const v = window.localStorage.getItem(STORE_KEY);
    return v === "dark" || v === "light" ? v : null;
  } catch {
    return null;
  }
}

export function current(): Theme {
  const v = document.documentElement.getAttribute("data-theme");
  if (v === "dark" || v === "light") return v;
  return window.matchMedia?.(QUERY).matches ? "dark" : "light";
}

function apply(t: Theme): void {
  document.documentElement.setAttribute("data-theme", t);
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => current());
  useEffect(() => {
    apply(theme);
    const mq = window.matchMedia?.(QUERY);
    if (!mq) return;
    const follow = (e: MediaQueryListEvent) => {
      if (saved()) return;
      setTheme(e.matches ? "dark" : "light");
    };
    mq.addEventListener("change", follow);
    return () => mq.removeEventListener("change", follow);
  }, [theme]);
  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    try {
      window.localStorage.setItem(STORE_KEY, next);
    } catch {
      /* storage blocked: the choice lasts for this page only */
    }
    setTheme(next);
  };
  return [theme, toggle];
}
