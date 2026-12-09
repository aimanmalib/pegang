import type { WalletView } from "./api";
import { short } from "./format";

/**
 * Symbol for the wallet page "Follow" button (ADR 0052): the holding with the largest share-equivalent value;
 * when no holding has a price, the first one in the list. Null when the wallet holds no monitored token.
 */
export function followSymbol(view: WalletView): string | null {
  const first = view.tokens[0];
  if (!first) return null;
  let pick = first;
  let best: number | null = null;
  for (const p of view.tokens) {
    if (p.valueUsd !== null && (best === null || p.valueUsd > best)) {
      best = p.valueUsd;
      pick = p;
    }
  }
  return view.symbols[pick.token.toLowerCase()]?.symbol ?? short(pick.token);
}
