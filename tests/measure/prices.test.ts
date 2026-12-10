// P16b: price age buckets from a frozen /v1/tokens shape (no live data).
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ES module script without types
import { priceAges } from "../../scripts/measure/prices.mjs";

const NOW = Date.parse("2026-12-09T23:00:00Z") / 1000;
const at = (ageS: number) => new Date((NOW - ageS) * 1000).toISOString();
const tok = (symbol: string, ageS: number | null, source = "gecko") =>
  ({ symbol, priceAsOf: ageS === null ? null : at(ageS), priceStale: ageS === null ? null : ageS > 3600, priceSource: ageS === null ? null : source });

describe("priceAges", () => {
  it("buckets by age with the edges inclusive below, counts stale and sources, leaves unpriced tokens out", () => {
    const r = priceAges([tok("NVDAc", 0), tok("AAPLc", 3600, "onchain"), tok("TSLAc", 3601), tok("A", 21_600), tok("B", 86_400), tok("C", 86_401), tok("D", null)], NOW);
    expect(r).toMatchObject({ tokens: 7, priced: 6, buckets: { upTo1h: 2, from1hTo6h: 2, from6hTo24h: 1, over24h: 1 }, stale: 4, sources: { gecko: 5, onchain: 1 }, oldestS: 86_401 });
    expect(r.list.map((x: { symbol: string }) => x.symbol)).toEqual(["NVDAc", "AAPLc", "TSLAc", "A", "B", "C"]);
  });
});
