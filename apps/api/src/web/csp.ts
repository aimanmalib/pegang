// Content-Security-Policy for HTML pages (PRD 4.14: no third-party scripts). The directives live in
// config/limits.json `web.csp`; the RPC origins the pass flow talks to are added to connect-src at start.

export type CspDirectives = Record<string, string[]>;

/** Origin of an http(s) URL, or null for anything else. */
function origin(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** One header value: directives in config order, each RPC origin appended once to connect-src. */
export function cspHeader(directives: CspDirectives, rpcUrls: (string | undefined)[] = []): string {
  const d: CspDirectives = Object.fromEntries(Object.entries(directives).map(([k, v]) => [k, [...v]]));
  const connect = (d["connect-src"] ??= ["'self'"]);
  for (const url of rpcUrls) {
    const o = url ? origin(url) : null;
    if (o && !connect.includes(o)) connect.push(o);
  }
  return Object.entries(d)
    .map(([k, v]) => (v.length ? `${k} ${v.join(" ")}` : k))
    .join("; ");
}
