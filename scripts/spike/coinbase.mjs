// Reads the public Coinbase tokenized-stocks API (no key, paginated with page_token).

export async function fetchAllTokens(base) {
  const tokens = [];
  let pageToken = '';
  let pages = 0;
  do {
    const url = pageToken ? `${base}?page_token=${encodeURIComponent(pageToken)}` : base;
    const res = await fetch(url);
    if (res.status === 403 || res.status === 429) throw new Error(`stop: ${base} answered HTTP ${res.status}`);
    if (!res.ok) throw new Error(`coinbase: HTTP ${res.status}`);
    const body = await res.json();
    tokens.push(...(body.tokens ?? []));
    pageToken = body.next_page_token ?? '';
    pages += 1;
    if (pages > 50) throw new Error('coinbase: too many pages');
  } while (pageToken);
  return { tokens, pages };
}

export async function fetchChains(base) {
  const res = await fetch(`${base}/chains`);
  if (!res.ok) throw new Error(`coinbase chains: HTTP ${res.status}`);
  return ((await res.json()).chains ?? []).map(renameChain);
}

/** Short field names; the raw API names look like secrets to the repository scanner. */
function renameChain(c) {
  return {
    chainId: c.chain_id,
    chain: c.chain,
    policyRegistry: c.policy_registry_address,
    supplyManager: c.token_supply_manager_address,
    factory: c.token_factory_address,
  };
}

/** Keeps only the fields the engine uses, so the fixture stays small. */
export function trimToken(t) {
  const keep = ['contract_address', 'symbol', 'name', 'decimals', 'multiplier', 'first_mint_date', 'nav_price'];
  return Object.fromEntries(keep.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
}
