// Pass routes (PRD 4.8, 4.9): flow config and eligibility for /pass, the public pass view behind /p/<address>, ERC-721
// metadata at /api/pass/<id>.json, the share card PNG and chain counts at /v1/stats. With no contracts configured the
// routes answer "not live" instead of failing.
import type { FastifyInstance, FastifyReply } from "fastify";
import { isAddress } from "viem";
import type { Hex } from "../engine/types.js";
import type { PassReader } from "./chain.js";
import { memo } from "./chain.js";
import { renderCard, renderPreview, type CardPalette, type CardText } from "./card.js";
import type { RecordedCounts } from "../web/record.js";
import type { SepoliaStats, UsageSummary } from "../web/stats-types.js";
import { builderSuffix, chainStats, eligibility, passView, type Candidate, type PassView } from "./view.js";

export interface PassLimits {
  cache_s: number;
  max_tokens: number;
  card_symbols_max: number;
  card_cache_entries: number;
  card_width: number;
  card_height: number;
  preview_symbols: string[];
  card_palette: CardPalette;
}

export interface PassDeps {
  reader: PassReader | null;
  candidates: () => Candidate[];
  dividendEvents: (token: Hex, sinceS: number) => number;
  internal: Hex[];
  builderCode: string;
  limits: PassLimits;
  publicUrl: string;
  cardText: Record<"en" | "ms", CardText & { dateLocale: string }>;
  /** Agent record counts (web/record.ts) served at /v1/stats in both modes; the onchain notice count is noticesOnchain. */
  recorded?: () => RecordedCounts;
  /** Off chain usage counts (usage/counter.ts), served at /v1/stats as `usage`, apart from every chain count. */
  usage?: (() => UsageSummary) | undefined;
  /** Base Sepolia (testnet) counts (sepolia/stats.ts), served at /v1/stats as `sepolia` in both modes. */
  sepolia?: (() => SepoliaStats) | undefined;
  mintAllowed: (req: { socket: { remoteAddress?: string | undefined }; headers: Record<string, string | string[] | undefined> }) => boolean;
}

const notLive = (reply: FastifyReply) => reply.code(404).send({ error: "not_live" });
const noStore = (reply: FastifyReply) => reply.header("cache-control", "no-store");
const symbolsOf = (c: Candidate[]) => Object.fromEntries(c.map((x) => [x.address.toLowerCase(), x.symbol]));

export function registerPassRoutes(app: FastifyInstance, d: PassDeps): void {
  const view = (a: Hex) => (d.reader ? passView(d.reader, symbolsOf(d.candidates()), d.dividendEvents, a) : Promise.resolve(null));
  const cards = memo<Buffer>(d.limits.cache_s, d.limits.card_cache_entries);

  app.get("/api/pass/config", async (req, reply) => {
    noStore(reply);
    if (!d.reader) return { live: false };
    const { chainId, agent, pass, rpc } = d.reader.contracts;
    return { live: true, chainId, agent, pass, rpc, dataSuffix: builderSuffix(d.builderCode), maxTokens: d.limits.max_tokens, mintAllowed: d.mintAllowed(req) };
  });

  app.get<{ Params: { address: string } }>("/api/pass/eligible/:address", async (req, reply) => {
    noStore(reply);
    const a = req.params.address;
    if (!isAddress(a, { strict: false })) return reply.code(400).send({ error: "invalid_address" });
    if (!d.reader) return notLive(reply);
    return eligibility(d.reader, d.candidates(), a as Hex, d.limits.max_tokens);
  });

  app.get<{ Params: { address: string } }>("/api/p/:address", async (req, reply) => {
    noStore(reply);
    const a = req.params.address;
    if (!isAddress(a, { strict: false })) return reply.code(400).send({ error: "invalid_address" });
    if (!d.reader) return notLive(reply);
    const v = await view(a as Hex);
    return v ? { pass: v } : reply.code(404).send({ error: "no_pass" });
  });

  app.get<{ Params: { file: string } }>("/api/pass/:file", async (req, reply) => {
    const m = /^(\d{1,12})\.json$/.exec(req.params.file);
    if (!m) return reply.code(404).send({ error: "not_found" });
    if (!d.reader) return notLive(reply);
    const owner = await d.reader.ownerOf(BigInt(m[1] as string));
    const v = owner ? await view(owner) : null;
    if (!v) return reply.code(404).send({ error: "no_pass" });
    return {
      name: `Pegang Holder Pass #${v.id}`,
      description: d.cardText.en.disclaimer,
      image: `${d.publicUrl}/card/p/${v.address}.png`,
      external_url: `${d.publicUrl}/p/${v.address}`,
      attributes: [
        { trait_type: "Clubs", value: v.clubs.length },
        { trait_type: "Receipts", value: v.receipts },
        { display_type: "date", trait_type: "Pass since", value: v.since },
      ],
    };
  });

  app.get<{ Params: { file: string }; Querystring: { lang?: string } }>("/card/p/:file", async (req, reply) => {
    const m = /^(0x[0-9a-fA-F]{40})\.png$/.exec(req.params.file);
    if (!m) return reply.code(404).send({ error: "not_found" });
    if (!d.reader) return notLive(reply);
    const lang = req.query.lang === "ms" ? "ms" : "en";
    const v = await view(m[1] as Hex);
    if (!v) return reply.code(404).send({ error: "no_pass" });
    const text = d.cardText[lang];
    const date = new Date(v.since * 1000).toLocaleDateString(text.dateLocale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const key = `${lang}:${v.address}:${v.id}:${v.clubs.map((c) => c.symbol).join(",")}:${v.dividendEvents}:${v.block}`;
    const png = await cards(key, () =>
      renderCard(v, text, d.limits.card_palette, { width: d.limits.card_width, height: d.limits.card_height }, d.limits.card_symbols_max, date),
    );
    return reply.header("content-type", "image/png").header("cache-control", `public, max-age=${d.limits.cache_s}`).send(png);
  });

  // No-chain mode (PRD 3.3): a preview card with example symbols and no proof line. Gone once the contracts are configured.
  app.get<{ Querystring: { lang?: string } }>("/card/preview.png", async (req, reply) => {
    if (d.reader) return reply.code(404).send({ error: "not_found" });
    const lang = req.query.lang === "ms" ? "ms" : "en";
    const size = { width: d.limits.card_width, height: d.limits.card_height };
    const png = await cards(`preview:${lang}`, () => renderPreview(d.cardText[lang], d.limits.preview_symbols, d.limits.card_palette, size, d.limits.card_symbols_max));
    return reply.header("content-type", "image/png").header("cache-control", `public, max-age=${d.limits.cache_s}`).send(png);
  });

  app.get("/v1/stats", async (_req, reply) => {
    noStore(reply);
    const recorded = d.recorded ? d.recorded() : {};
    const extra = { ...(d.usage ? { usage: d.usage() } : {}), ...(d.sepolia ? { sepolia: d.sepolia() } : {}) };
    if (!d.reader) return { live: false, ...recorded, ...extra };
    return { live: true, ...recorded, ...(await chainStats(d.reader, d.candidates(), d.internal)), ...extra };
  });
}

export type { PassView };
