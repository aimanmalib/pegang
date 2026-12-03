// Display formatting only. Exact values stay available in each Source note.
import { LOCALE, type Lang } from "./i18n";

const SCALE_18 = 10n ** 18n;

/** Decimal text of an integer at 1e18 scale (multipliers), trimmed to `dp` places. */
export function fromWad(v: string, dp = 9): string {
  const n = BigInt(v);
  const whole = n / SCALE_18;
  const frac = (n % SCALE_18).toString().padStart(18, "0").slice(0, dp).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function num(lang: Lang, v: number | string, maxDp = 4, minDp = 0): string {
  return new Intl.NumberFormat(LOCALE[lang], { maximumFractionDigits: maxDp, minimumFractionDigits: minDp }).format(Number(v));
}

export function usd(lang: Lang, v: number): string {
  return new Intl.NumberFormat(LOCALE[lang], { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(v);
}

export function pct(lang: Lang, v: number): string {
  return new Intl.NumberFormat(LOCALE[lang], { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(v);
}

export function date(lang: Lang, v: number | string): string {
  const d = typeof v === "number" ? new Date(v * 1000) : new Date(v);
  return new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: "medium", timeZone: "UTC" }).format(d);
}

export function dateTime(lang: Lang, v: number | string): string {
  const d = typeof v === "number" ? new Date(v * 1000) : new Date(v);
  return `${new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: "medium", timeStyle: "short", hourCycle: "h23", timeZone: "UTC" }).format(d)} UTC`;
}

/** Token amount from raw base units (8 decimals on B20 tokens). */
export function fromRaw(raw: string, decimals = 8): string {
  const n = BigInt(raw);
  const s = 10n ** BigInt(decimals);
  const frac = (n % s).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${n / s}.${frac}` : (n / s).toString();
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const isWallet = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v.trim());

/** Day, month and time in UTC without the year or zone (used where a heading already names UTC). */
export function shortTime(lang: Lang, v: number): string {
  return new Intl.DateTimeFormat(LOCALE[lang], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }).format(new Date(v * 1000));
}

/** Whole hours and the remaining minutes of a span in seconds, rounded to the nearest minute. */
export function span(seconds: number): { h: number; m: number } {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  return { h: Math.floor(minutes / 60), m: minutes % 60 };
}
