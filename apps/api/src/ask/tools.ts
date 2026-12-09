// Read-only tools for Tanya Pegang (PRD 4.6.5): wallet_position, token_info, token_events, explain. Each returns JSON text
// cut to a configured length plus the URLs of what it read: explain the snippet sources, token_info the token page
// (/t/<symbol>), token_events the token page and each notice page (/n/<id>) in its result. The URLs come from the data the
// tool returned, never from the model's text.
import { isAddress } from "viem";
import type { KbEntry } from "./kb.js";
import { searchKb } from "./kb.js";
import type { ToolSpec } from "./llm.js";

export interface ToolDeps {
  wallet: (address: string) => Promise<unknown>;
  token: (symbol: string) => unknown;
  events: (symbol: string) => unknown;
  kb: KbEntry[];
  kbTop: number;
  maxChars: number;
  /** Public site origin for the token and notice page URLs, without a trailing slash. */
  siteUrl: string;
}

const obj = (props: Record<string, string>) => ({
  type: "object",
  properties: Object.fromEntries(Object.entries(props).map(([k, d]) => [k, { type: "string", description: d }])),
  required: Object.keys(props),
});

export const TOOL_SPECS: ToolSpec[] = [
  { type: "function", function: { name: "wallet_position", description: "Share-equivalent units, dividend units and prices per token for one Base wallet address, with block numbers.", parameters: obj({ address: "0x wallet address" }) } },
  { type: "function", function: { name: "token_info", description: "Current multiplier, pending update, pool and reference price for one token.", parameters: obj({ symbol: "token symbol such as NVDAc, or its 0x address" }) } },
  { type: "function", function: { name: "token_events", description: "Multiplier changes and agent notices for one token, newest first.", parameters: obj({ symbol: "token symbol such as NVDAc" }) } },
  { type: "function", function: { name: "explain", description: "Knowledge snippets with source URLs about tokenized stocks and how Pegang works.", parameters: obj({ topic: "what to explain, in a few words" }) } },
];

export interface ToolOutcome {
  text: string;
  sources: string[];
}

const json = (v: unknown, max: number) => {
  const s = JSON.stringify(v ?? null, (_k, x: unknown) => (typeof x === "bigint" ? x.toString() : x));
  return s.length > max ? `${s.slice(0, max)}…` : s;
};

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);

/** /t/<symbol> for a tool result that names a token, then /n/<id> for each notice id in it. */
export function pageSources(siteUrl: string, result: unknown): string[] {
  const r = record(result);
  if (!r || typeof r.symbol !== "string" || r.symbol === "") return [];
  const out = [`${siteUrl}/t/${encodeURIComponent(r.symbol)}`];
  const notices = Array.isArray(r.notices) ? r.notices : [];
  for (const n of notices) {
    const id = record(n)?.id;
    if (typeof id === "number" && Number.isInteger(id) && id > 0) out.push(`${siteUrl}/n/${id}`);
  }
  return out;
}

export async function runTool(d: ToolDeps, name: string, rawArgs: string): Promise<ToolOutcome> {
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(rawArgs || "{}") as Record<string, unknown>;
  } catch {
    return { text: json({ error: "invalid_arguments" }, d.maxChars), sources: [] };
  }
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string).trim().slice(0, 100) : "");
  try {
    switch (name) {
      case "wallet_position": {
        const a = str("address");
        if (!isAddress(a, { strict: false })) return { text: json({ error: "invalid_address" }, d.maxChars), sources: [] };
        return { text: json(await d.wallet(a), d.maxChars), sources: [] };
      }
      case "token_info":
      case "token_events": {
        const v = (name === "token_info" ? d.token : d.events)(str("symbol"));
        const sources = pageSources(d.siteUrl, v);
        // The page URLs ride in the result so the answer can link them instead of naming the tool.
        const r = record(v);
        return { text: json(r ? { pages: sources, ...r } : { error: "unknown_token" }, d.maxChars), sources };
      }
      case "explain": {
        const hits = searchKb(d.kb, str("topic"), d.kbTop);
        return { text: json(hits.map((h) => ({ title: h.title, source: h.source, text: h.body })), d.maxChars), sources: hits.map((h) => h.source) };
      }
      default:
        return { text: json({ error: "unknown_tool" }, d.maxChars), sources: [] };
    }
  } catch {
    return { text: json({ error: "unavailable" }, d.maxChars), sources: [] };
  }
}
