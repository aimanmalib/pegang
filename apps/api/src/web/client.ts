// Who is asking (house rule): `cf-connecting-ip` and `cf-ipcountry` are trusted only when the request reached us through
// Cloudflare. The socket peer must be a local proxy, and the hop that proxy saw (last X-Forwarded-For entry) must be in a
// Cloudflare range. Otherwise the socket peer is the client and the country is unknown.
import { BlockList, isIP } from "node:net";

export interface TrustConfig {
  proxy_cidrs: string[];
  cloudflare_cidrs: string[];
  blocked_mint_countries: string[];
}

function blockList(cidrs: string[]): BlockList {
  const list = new BlockList();
  for (const c of cidrs) {
    const [net = "", bits = ""] = c.split("/");
    const type = isIP(net) === 6 ? "ipv6" : "ipv4";
    list.addSubnet(net, Number(bits), type);
  }
  return list;
}

const bare = (ip: string) => (ip.startsWith("::ffff:") ? ip.slice(7) : ip);

function within(list: BlockList, ip: string): boolean {
  const v = bare(ip);
  const type = isIP(v);
  return type !== 0 && list.check(v, type === 6 ? "ipv6" : "ipv4");
}

export interface ClientInfo {
  ip: string;
  country: string | null;
  viaCloudflare: boolean;
}

type Headers = Record<string, string | string[] | undefined>;
const header = (h: Headers, k: string) => {
  const v = h[k];
  return (Array.isArray(v) ? v[0] : v)?.trim() || null;
};

export function clientResolver(trust: TrustConfig) {
  const proxies = blockList(trust.proxy_cidrs);
  const cloudflare = blockList(trust.cloudflare_cidrs);
  return (socketIp: string, headers: Headers): ClientInfo => {
    const peer = bare(socketIp);
    let hop: string | null = null;
    if (within(proxies, peer)) {
      const xff = header(headers, "x-forwarded-for");
      hop = xff ? (xff.split(",").pop()?.trim() ?? null) : null;
    }
    const edge = hop ?? peer;
    if (within(cloudflare, edge)) {
      const ip = header(headers, "cf-connecting-ip");
      const country = header(headers, "cf-ipcountry");
      if (ip && isIP(ip)) return { ip, country: country ? country.toUpperCase() : null, viaCloudflare: true };
    }
    return { ip: hop && isIP(hop) ? hop : peer, country: null, viaCloudflare: false };
  };
}

export function mintBlocked(country: string | null, trust: TrustConfig, usBlockMint: boolean): boolean {
  return usBlockMint && country !== null && trust.blocked_mint_countries.includes(country);
}
