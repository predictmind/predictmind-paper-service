import { applySlippage, feeFor, round8, slippageFor } from "./pricing";

describe("pricing helpers", () => {
  it("a BUY pays more than the quote, a SELL receives less", () => {
    const buy = applySlippage(100, "BUY", "BTC");
    const sell = applySlippage(100, "SELL", "BTC");
    expect(buy).toBeGreaterThan(100);
    expect(sell).toBeLessThan(100);
    // BTC slippage is 0.02% -> 100.02 / 99.98
    expect(round8(buy)).toBe(100.02);
    expect(round8(sell)).toBe(99.98);
  });

  it("unknown symbols use the higher default slippage", () => {
    expect(slippageFor("WHATCOIN")).toBe(0.005);
    expect(slippageFor("BTC")).toBe(0.0002);
  });

  it("fee is a fraction of the trade value", () => {
    expect(feeFor(1000, 0.001)).toBe(1);
    expect(feeFor(250, 0.001)).toBe(0.25);
  });

  it("round8 keeps eight decimals", () => {
    expect(round8(1.123456789)).toBe(1.12345679);
  });
});
