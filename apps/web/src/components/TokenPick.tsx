// Checkbox list of held tokens for the pass flows (/pass on Base mainnet and on Base Sepolia), with the selected count.
import type { Hex } from "viem";
import { fill } from "../i18n";
import { useUi } from "../ui";

export function TokenPick({ tokens, chosen, onChange, disabled }: { tokens: { address: Hex; symbol: string }[]; chosen: Set<Hex>; onChange: (next: Set<Hex>) => void; disabled: boolean }) {
  const { t } = useUi();
  const toggle = (a: Hex) => {
    const next = new Set(chosen);
    if (next.has(a)) next.delete(a);
    else next.add(a);
    onChange(next);
  };
  return (
    <>
      <fieldset className="token-pick" disabled={disabled}>
        <legend className="sr-only">{t.pass.choose}</legend>
        {tokens.map((x) => (
          <label key={x.address} className="pick">
            <input type="checkbox" checked={chosen.has(x.address)} onChange={() => toggle(x.address)} />
            <span className="box" aria-hidden="true" />
            <span className="mono">{x.symbol}</span>
          </label>
        ))}
      </fieldset>
      <p className="muted">{fill(t.pass.selected, { n: tokens.filter((x) => chosen.has(x.address)).length })}</p>
    </>
  );
}
