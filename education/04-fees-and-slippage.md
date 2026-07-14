# 4. Fees and Slippage (Making It Feel Real)

If our pretend exchange let you buy and sell at the exact screen price with no
costs, every strategy would look better than it really is. Then you'd trust a
strategy that actually **loses** money once real-world costs bite. To keep our
simulation **honest**, we add the two costs that every real trade has: a **fee**
and **slippage**. All the maths lives in one tiny, dependency-free file:
`src/paper/pricing.ts`.

> **Why a separate file with no NestJS and no database?** Because these are **pure
> functions**: same input → same output, no side effects. Pure functions are the
> easiest kind of code to *test* and to *trust*. We can check `applySlippage` and
> `feeFor` with simple examples and never worry about databases. (Our
> `pricing.spec.ts` does exactly that.)

## Cost 1: the fee

A real exchange charges a small cut on every trade — that's how it earns money. We
use a default of **0.10%** (`0.001` as a fraction), configurable via `FEE_RATE`.

```ts
export function feeFor(tradeValue: number, feeRate: number): number {
  return tradeValue * feeRate;
}
```

- **What:** the fee is simply the trade's total value times the rate. Buy $6,260 of
  BTC → fee is `6260 × 0.001 = $6.26`.
- **Why a fraction, not a percent?** Because `value × 0.001` is the direct maths.
  Storing "0.10%" as `0.001` avoids dividing by 100 everywhere (and forgetting to,
  which is a classic bug).

## Cost 2: slippage

**Slippage** is the gap between the price you *see* and the price you *get*. In a
real market:
- prices move between the moment you decide and the moment you trade, and
- there's a **spread** — buyers pay a touch more, sellers get a touch less.

Big, popular coins (BTC) barely slip; small, thinly-traded coins slip a lot.

```ts
const SLIPPAGE_BY_SYMBOL = { BTC: 0.0002, ETH: 0.0003, /* ... */ };
const DEFAULT_SLIPPAGE = 0.005; // 0.50% for anything unlisted / low-liquidity

export function slippageFor(symbol: string): number {
  return SLIPPAGE_BY_SYMBOL[symbol.toUpperCase()] ?? DEFAULT_SLIPPAGE;
}
```

- **What:** look up a per-coin slippage fraction; unknown coins get the bigger
  **default** (0.50%), because we should *assume the worst* for coins we don't know.
- **`?? DEFAULT_SLIPPAGE`** reads as "the looked-up value, or the default if it's
  missing". The numbers mirror the design doc (BTC 0.02%, ETH 0.03%, low-liquidity
  0.50%).

Now apply it in the right direction:

```ts
export function applySlippage(price, side, symbol): number {
  const s = slippageFor(symbol);
  return side === "BUY" ? price * (1 + s) : price * (1 - s);
}
```

- **A BUY pays MORE:** `price × (1 + slippage)`. You cross the spread upward.
- **A SELL gets LESS:** `price × (1 − slippage)`. You cross it downward.
- **Why this direction?** Slippage should always work *against* you a little — that's
  the pessimistic, realistic assumption. Never in your favour.

**Worked example (from our live test):** BTC quote was **$62,608.01**.
- Buy 0.1 → fills at `62608.01 × 1.0002 = 62,620.53`. You paid ~$12.52 more than the
  screen price — that's the slippage cost baked in.
- Sell 0.05 → fills at `62608.01 × 0.9998 = 62,595.49`. You got a little less.

## The tidy-up helper

```ts
export function round8(n: number): number {
  return Math.round(n * 1e8) / 1e8;
}
```

- **What:** rounds a number to 8 decimal places (`1e8` is `100,000,000`).
- **Why:** JavaScript maths can leave long trailing decimals
  (`6260.8000000001`). Before we store a value we round it to 8 places so the
  database holds clean, tidy `Decimal`s. Eight places is plenty for crypto amounts.

## How these get used

When an order executes, the order service does exactly this recipe:

1. `quote = market.getCurrentPrice(symbol)` (from [lesson 3](03-reading-the-price.md)).
2. `fillPrice = applySlippage(quote, side, symbol)`.
3. `tradeValue = fillPrice × quantity`.
4. `fee = feeFor(tradeValue, feeRate)`.
5. A **buy** costs `tradeValue + fee`; a **sell** returns `tradeValue − fee`.

That recipe is the bridge from "a price on screen" to "money actually moving in your
account", which is the whole of [lesson 6](06-orders-and-execution.md).

Next: the wallet and portfolio — [05-accounts-and-portfolio.md](05-accounts-and-portfolio.md).
