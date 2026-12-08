// Home page live notice strip (JR4): reads /feed.json (JSON Feed 1.1) in the browser, unfolds the day groups, keeps the
// newest `count` notices, and reads again every refresh_s (limits.json web.liveStrip via /api/meta). A failed read keeps
// the last list and asks again after retry_s.
import { useEffect, useState } from "react";
import { CLIENT_HEADERS, type NoticeItem } from "./api";
import { LOCALE, type Lang } from "./i18n";

export interface LivePolicy {
  count: number;
  refresh_s: number;
  retry_s: number;
}

interface FeedJson {
  items?: { _pegang?: (NoticeItem & { group?: undefined }) | { group: { notices: NoticeItem[] } } }[];
}

/** Every notice in a /feed.json body (single entries and the notices inside day groups), newest first, at most `count`. */
export function latestFromFeed(feed: FeedJson | null, count: number): NoticeItem[] {
  const all: NoticeItem[] = [];
  for (const item of feed?.items ?? []) {
    const p = item._pegang;
    if (!p) continue;
    if ("group" in p && p.group) all.push(...p.group.notices);
    else all.push(p as NoticeItem);
  }
  const seen = new Set<number>();
  return all
    .filter((n) => typeof n.id === "number" && !seen.has(n.id) && seen.add(n.id))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)
    .slice(0, Math.max(0, count));
}

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** "3 hours ago" in the page language, from an ISO time and the current time in ms. Under a minute reads as "now". */
export function ago(lang: Lang, iso: string, nowMs: number): string {
  const s = Math.round((Date.parse(iso) - nowMs) / 1000);
  const fmt = new Intl.RelativeTimeFormat(LOCALE[lang], { numeric: "auto" });
  for (const [unit, size] of STEPS) if (Math.abs(s) >= size) return fmt.format(Math.trunc(s / size), unit);
  return fmt.format(0, "second");
}

export type LiveState =
  | { state: "loading" }
  | { state: "ok"; notices: NoticeItem[]; stale: boolean }
  | { state: "error" };

/** Reads /feed.json now and again on a timer; `again()` reads at once. Returns the state and the clock used for relative times. */
export function useLiveFeed(policy: LivePolicy | null): { live: LiveState; now: number; again: () => void } {
  const [live, setLive] = useState<LiveState>({ state: "loading" });
  const [now, setNow] = useState(() => Date.now());
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!policy) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      fetch("/feed.json", { headers: { ...CLIENT_HEADERS, accept: "application/feed+json, application/json" } })
        .then((r) => (r.ok ? (r.json() as Promise<FeedJson>) : Promise.reject(new Error(String(r.status)))))
        .then((body) => {
          if (!on) return;
          setLive({ state: "ok", notices: latestFromFeed(body, policy.count), stale: false });
          setNow(Date.now());
          timer = setTimeout(read, policy.refresh_s * 1000);
        })
        .catch(() => {
          if (!on) return;
          setLive((prev) => (prev.state === "ok" ? { ...prev, stale: true } : { state: "error" }));
          setNow(Date.now());
          timer = setTimeout(read, policy.retry_s * 1000);
        });
    };
    read();
    return () => {
      on = false;
      if (timer) clearTimeout(timer);
    };
  }, [policy?.count, policy?.refresh_s, policy?.retry_s, round]);
  return { live, now, again: () => setRound((n) => n + 1) };
}
