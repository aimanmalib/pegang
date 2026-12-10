// Optional x402 payment past the free limit (J2j, ADR 0064). The free minute limits on GET /v1/* and POST /mcp stay as they are.
// A request inside them never reaches the payment code. One past them is marked by the limiter hook (offer), and the x402 hook
// registered after it answers HTTP 402 with the terms, or verifies the payment the request carries. The official middleware
// (@x402/fastify) then settles it only after a 2xx answer and answers 502 when the facilitator fails, for paid requests alone.
//
// The MCP route answers its tools through app.inject. When the outer POST /mcp was paid, its inner /v1 requests carry a header with
// a secret made at start (innerHeader), so the /v1 limiter lets them through instead of asking for a second payment.
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  FacilitatorResponseError,
  HTTPFacilitatorClient,
  x402HTTPResourceServer,
  x402ResourceServer,
  type FacilitatorClient,
  type HTTPRequestContext,
} from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { paymentMiddlewareFromHTTPServer } from "@x402/fastify";
import { fillX402, type X402Config, type X402Texts } from "./config.js";

export const INNER_HEADER = "x-pegang-inner-paid";

export interface X402Gate {
  /** Called by a limiter for a request past the free limit: true = the x402 hook answers it (402 or a verified payment). */
  offer(req: FastifyRequest): boolean;
  /** True for an inner MCP request whose outer request was paid. */
  paidInner(req: FastifyRequest): boolean;
  /** Header for the inner requests of a paid MCP call. */
  innerHeader(): Record<string, string>;
  /** True when this request carries a verified payment. */
  paid(req: FastifyRequest): boolean;
}

export interface X402Deps {
  config: X402Config;
  texts: X402Texts;
  /** Free requests per client IP per minute (limits.json api.per_ip_per_minute), named in the 402 text. */
  freePerMinute: number;
  publicUrl: string;
  /** Tests pass a stand-in; production talks to config.facilitatorUrl. */
  facilitator?: FacilitatorClient;
  /** Called once per settled payment with the payer; the caller leaves out project wallets and measurement requests. */
  onSettled?: (payer: string | undefined, req: FastifyRequest) => void;
}

type WithX402 = FastifyRequest & { x402Context?: unknown };

/** Any facilitator failure (network error, timeout, bad answer) becomes a FacilitatorResponseError, which the middleware answers
 * with 502 for that paid request; without this a network error would be a 500. */
export function facilitatorErrorsAs502(
  c: FacilitatorClient,
): FacilitatorClient {
  const wrap =
    <A extends unknown[], R>(f: (...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      try {
        return await f(...a);
      } catch (e) {
        if (e instanceof FacilitatorResponseError) throw e;
        throw new FacilitatorResponseError(
          `facilitator: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    };
  return {
    verify: wrap(c.verify.bind(c)),
    settle: wrap(c.settle.bind(c)),
    getSupported: wrap(c.getSupported.bind(c)),
  };
}

export function x402Gate(): X402Gate & { over: WeakSet<FastifyRequest> } {
  const over = new WeakSet<FastifyRequest>();
  const secret = randomBytes(24).toString("hex");
  const secretBuf = Buffer.from(secret);
  return {
    over,
    offer(req) {
      over.add(req);
      return true;
    },
    paidInner(req) {
      const v = req.headers[INNER_HEADER];
      if (typeof v !== "string" || v.length !== secret.length) return false;
      return timingSafeEqual(Buffer.from(v), secretBuf);
    },
    innerHeader: () => ({ [INNER_HEADER]: secret }),
    paid: (req) => (req as WithX402).x402Context !== undefined,
  };
}

/** The resource server asks for payment only on the routes below and only for requests the limiter marked. */
class PastFreeLimit extends x402HTTPResourceServer {
  constructor(
    server: x402ResourceServer,
    routes: ConstructorParameters<typeof x402HTTPResourceServer>[1],
    private readonly marked: (ctx: HTTPRequestContext) => boolean,
  ) {
    super(server, routes);
  }
  override requiresPayment(ctx: HTTPRequestContext): boolean {
    return this.marked(ctx) && super.requiresPayment(ctx);
  }
}

/** Registers the payment hooks. Call after the /v1 and /mcp limiter hooks, so they run first. */
export function registerX402(
  app: FastifyInstance,
  gate: ReturnType<typeof x402Gate>,
  d: X402Deps,
): void {
  const c = d.config;
  const vars = {
    free: d.freePerMinute,
    usd: c.priceUsd,
    network: c.networkName,
  };
  const network = c.network as `${string}:${string}`;
  const server = new x402ResourceServer(
    facilitatorErrorsAs502(
      d.facilitator ?? new HTTPFacilitatorClient({ url: c.facilitatorUrl }),
    ),
  ).register(network, new ExactEvmScheme());
  const settledFor = new WeakMap<object, FastifyRequest>();
  server.onAfterSettle(async (ctx) => {
    const req = settledFor.get(ctx.paymentPayload as object);
    if (req && ctx.result.success) d.onSettled?.(ctx.result.payer, req);
  });
  const option = {
    accepts: [
      {
        scheme: "exact",
        price: `$${c.priceUsd}`,
        network,
        payTo: c.payTo,
        maxTimeoutSeconds: c.maxTimeoutS,
      },
    ],
    description: fillX402(d.texts.description, vars),
    mimeType: "application/json",
    unpaidResponseBody: () => ({
      contentType: "application/json",
      body: {
        error: "payment_required",
        message: fillX402(d.texts.unpaid, vars),
        freePerMinute: d.freePerMinute,
        priceUsd: c.priceUsd,
        network: c.network,
        networkName: c.networkName,
        testnet: c.testnet,
      },
    }),
  };
  const routes = {
    "GET /v1/*": { ...option, resource: `${d.publicUrl}/v1` },
    "POST /mcp": { ...option, resource: `${d.publicUrl}/mcp` },
  };
  const requestOf = (ctx: HTTPRequestContext) =>
    (ctx.adapter as unknown as { request?: FastifyRequest }).request;
  const http = new PastFreeLimit(server, routes, (ctx) => {
    const req = requestOf(ctx);
    return req !== undefined && gate.over.has(req);
  });
  // The facilitator is asked for its supported kinds at start; a failure there is retried on the next paid request and never
  // touches a free one, because requiresPayment is false for every request the limiter did not mark.
  paymentMiddlewareFromHTTPServer(app, http);
  // Remember which request a verified payment belongs to, so the settle hook can count it with the request's exclusions.
  app.addHook("preHandler", async (req) => {
    const ctx = (req as WithX402).x402Context as
      { paymentPayload?: object } | undefined;
    if (ctx?.paymentPayload) settledFor.set(ctx.paymentPayload, req);
  });
}
