// Pure helpers for the exchange simulation: fees and slippage.
// Kept separate (no NestJS, no database) so they are trivial to unit-test and
// easy to reason about.

/** Per-symbol slippage as a fraction of price. Bigger, less liquid coins slip
 *  more. Values mirror the design doc (§10). Unknown symbols use the default. */
const SLIPPAGE_BY_SYMBOL: Record<string, number> = {
  BTC: 0.0002, // 0.02%
  ETH: 0.0003, // 0.03%
  BNB: 0.0004,
  SOL: 0.0005,
  XRP: 0.0005,
  DOGE: 0.0008,
  ADA: 0.0006,
  AVAX: 0.0006,
  DOT: 0.0006,
  MATIC: 0.0006,
};
const DEFAULT_SLIPPAGE = 0.005; // 0.50% for anything unlisted / low-liquidity

export function slippageFor(symbol: string): number {
  return SLIPPAGE_BY_SYMBOL[symbol.toUpperCase()] ?? DEFAULT_SLIPPAGE;
}

/**
 * The price an order actually fills at, after slippage.
 * A BUY pays slightly MORE than the quote; a SELL receives slightly LESS —
 * because you cross the spread in the worse direction, like a real market.
 */
export function applySlippage(
  price: number,
  side: "BUY" | "SELL",
  symbol: string,
): number {
  const s = slippageFor(symbol);
  return side === "BUY" ? price * (1 + s) : price * (1 - s);
}

/** Trading fee for a given trade value (price * quantity). */
export function feeFor(tradeValue: number, feeRate: number): number {
  return tradeValue * feeRate;
}

/** Round money to 8 decimals to keep stored Decimals tidy. */
export function round8(n: number): number {
  return Math.round(n * 1e8) / 1e8;
}
