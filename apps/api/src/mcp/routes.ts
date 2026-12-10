// Public read-only MCP server (KP29, ADR 0042): POST /mcp, Streamable HTTP without sessions (a new server and transport per
// request, JSON answers). Exactly four tools, each answered by the /v1 route it names through app.inject, so an MCP answer is
// the /v1 answer byte for byte and the /v1 minute limit, the wallet lookup limit and the Tanya Pegang day limits all apply to
// the caller's own client IP. No tool writes, signs or sends a transaction. Tool texts live in content/api/mcp.json.
// Counting (KP28): one mcp_calls per tools/call answered below 400; tools/list and initialize count nothing. The inner /v1
// requests carry x-pegang-client: mcp so they are not counted a second time as v1_calls_program.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { UsageCounter } from "../usage/counter.js";
import { contentDir } from "../v1/docs.js";
import { minuteLimiter } from "../wallet/lookup.js";
import type { X402Gate } from "../x402/gate.js";

export const MCP_TOOLS = ["wallet_units", "token_multiplier", "notices", "ask"] as const;
export type McpToolName = (typeof MCP_TOOLS)[number];

interface ToolText {
  title: string;
  route: string;
  description: string;
  args: Record<string, string>;
}
export interface McpTexts {
  name: string;
  version: string;
  instructions: string;
  tools: Record<McpToolName, ToolText>;
}

export const mcpTexts = (dir = contentDir()): McpTexts => JSON.parse(readFileSync(join(dir, "api", "mcp.json"), "utf8")) as McpTexts;

export interface McpDeps {
  texts: McpTexts;
  /** Requests per client IP per minute on POST /mcp itself (limits.json api.per_ip_per_minute). */
  perMinute: number;
  ip: (req: FastifyRequest) => string;
  nowS: () => number;
  /** Origin the /v1/ask route accepts; null when Tanya Pegang is off (the ask tool then answers the /v1 404). */
  askOrigin: string | null;
  usage?: UsageCounter | undefined;
  /** Optional x402 past the free limit (ADR 0064): a POST /mcp past it is offered payment (HTTP 402) instead of 429. */
  x402?: X402Gate | undefined;
}

/** Headers passed on to the inner /v1 request: the ones the client IP resolver and the usage counter read. */
const PASS_ON = ["x-forwarded-for", "cf-connecting-ip", "cf-ipcountry", "x-pegang-measure"] as const;

interface Inner {
  method: "GET" | "POST";
  url: string;
  body?: unknown;
}

function innerRequest(name: McpToolName, a: Record<string, unknown>): Inner {
  switch (name) {
    case "wallet_units":
      return { method: "GET", url: `/v1/wallet/${encodeURIComponent(String(a.address))}` };
    case "token_multiplier":
      return { method: "GET", url: `/v1/multiplier/${encodeURIComponent(String(a.symbol))}` };
    case "notices":
      return { method: "GET", url: `/v1/notices?since=${encodeURIComponent(String(a.since ?? 0))}` };
    case "ask":
      return { method: "POST", url: "/v1/ask", body: a.lang === undefined ? { question: a.question } : { question: a.question, lang: a.lang } };
  }
}

const SHAPES = {
  wallet_units: (t: ToolText) => ({ address: z.string().describe(t.args.address ?? "") }),
  token_multiplier: (t: ToolText) => ({ symbol: z.string().describe(t.args.symbol ?? "") }),
  notices: (t: ToolText) => ({ since: z.union([z.number().int(), z.string()]).optional().describe(t.args.since ?? "") }),
  ask: (t: ToolText) => ({ question: z.string().describe(t.args.question ?? ""), lang: z.enum(["en", "ms"]).optional().describe(t.args.lang ?? "") }),
} satisfies Record<McpToolName, (t: ToolText) => z.ZodRawShape>;

export function registerMcpRoutes(app: FastifyInstance, d: McpDeps): void {
  const limited = minuteLimiter(d.perMinute, () => d.nowS() * 1000);

  const server = (req: FastifyRequest): McpServer => {
    const s = new McpServer({ name: d.texts.name, version: d.texts.version }, { instructions: d.texts.instructions });
    const headers: Record<string, string> = { "x-pegang-client": "mcp", ...(d.x402?.paid(req) ? d.x402.innerHeader() : {}) };
    for (const h of PASS_ON) {
      const v = req.headers[h];
      if (typeof v === "string") headers[h] = v;
    }
    for (const name of MCP_TOOLS) {
      const t = d.texts.tools[name];
      s.registerTool(name, { title: t.title, description: t.description, inputSchema: SHAPES[name](t), annotations: { readOnlyHint: true, openWorldHint: false } }, async (args: Record<string, unknown>) => {
        const inner = innerRequest(name, args);
        const res = await app.inject({
          method: inner.method,
          url: inner.url,
          remoteAddress: req.socket.remoteAddress ?? "",
          headers: inner.method === "POST" ? { ...headers, "content-type": "application/json", ...(d.askOrigin ? { origin: d.askOrigin } : {}) } : headers,
          ...(inner.body === undefined ? {} : { payload: JSON.stringify(inner.body) }),
        });
        if (res.statusCode < 400) d.usage?.add("mcp_calls", { ip: d.ip(req), headers: req.headers });
        return { content: [{ type: "text" as const, text: res.body }], ...(res.statusCode >= 400 ? { isError: true } : {}) };
      });
    }
    return s;
  };

  // The minute limit runs as an onRequest hook, before the x402 hook (registered later), so a request past it can be offered payment.
  app.addHook("onRequest", async (req, reply) => {
    if (req.method !== "POST" || req.url.split("?")[0] !== "/mcp") return;
    const r = limited(d.ip(req));
    if (r.ok) return;
    reply.header("retry-after", String(r.retryAfterS));
    if (d.x402?.offer(req)) return;
    return reply.code(429).send({ jsonrpc: "2.0", error: { code: -32000, message: "limited" }, id: null });
  });

  app.post("/mcp", async (req, reply) => {
    const s = server(req);
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true }) // no sessionIdGenerator = stateless;
    // A paid call is not hijacked: the x402 middleware holds the raw answer and settles after a 2xx before it is sent.
    const paid = d.x402?.paid(req) === true;
    if (!paid) reply.hijack();
    reply.raw.on("close", () => {
      void transport.close();
      void s.close();
    });
    reply.raw.setHeader("cache-control", "no-store");
    await s.connect(transport);
    await transport.handleRequest(req.raw, reply.raw, req.body);
    return reply;
  });

  // Stateless server: no stream to open and no session to end.
  const notAllowed = async (_req: FastifyRequest, reply: import("fastify").FastifyReply) =>
    reply.code(405).header("allow", "POST").send({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);
}
