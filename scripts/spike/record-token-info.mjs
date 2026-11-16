// Records GeckoTerminal token info (holder count) for the tokens in evidence/fixtures/positions.json into
// evidence/fixtures/token-info.json, for the offline preview and the club page tests. One request per token,
// stops on HTTP 403/429 (house rule D11). Run: node scripts/spike/record-token-info.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const mainnet = JSON.parse(readFileSync('config/mainnet.json', 'utf8'));
const positions = JSON.parse(readFileSync('evidence/fixtures/positions.json', 'utf8'));
const tokens = [...new Set(positions.holders.map((h) => h.token.toLowerCase()))];
const out = { measuredAt: new Date().toISOString(), source: `${mainnet.geckoTerminalApi}/networks/base/tokens/<address>/info`, tokens: {} };
for (const t of tokens) {
  const res = await fetch(`${mainnet.geckoTerminalApi}/networks/base/tokens/${t}/info`, { headers: { accept: 'application/json' } });
  if (res.status === 403 || res.status === 429) throw new Error(`geckoterminal refused: HTTP ${res.status}`);
  if (!res.ok) continue;
  const a = (await res.json()).data.attributes;
  out.tokens[t] = { body: { data: { attributes: { address: a.address, symbol: a.symbol, holders: a.holders } } } };
}
writeFileSync('evidence/fixtures/token-info.json', JSON.stringify(out, null, 2) + '\n');
console.log(`recorded ${Object.keys(out.tokens).length} of ${tokens.length} tokens`);
