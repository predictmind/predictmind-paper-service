# 3. Reading the Price (the Market Client)

To buy or sell at a fair price, the exchange must know **what the coin costs right
now**. The paper service doesn't collect prices itself — that's the **market
service's** job. So we phone it. The little helper that makes that call lives in
`src/market/market-client.service.ts`.

## East-west, again

Just like the strategy service phones the backtest service, the paper service
phones the market service. This is an **east-west** call: one of *our* services
quietly talking to another inside our private Docker network, no person involved.

```text
paper service ──"what's BTC worth?"──▶ market service
              ◀──── "$62,608" ────────
```

## What counts as "the current price"?

The market service stores **candles** — one bar per time period (a 1-hour candle, a
4-hour candle, etc.). Each candle has an **open, high, low, and close** price. We
treat **the close of the latest candle** as "the current price". We ask for a short
timeframe (default **1h**) so that close is recent.

> **Is that perfect?** No — the true "right now" price sits *between* candle closes.
> But for a paper simulation on candle data it's plenty accurate, and it's simple
> and honest. A fancier version could pull a live tick or a bid/ask spread; the
> design doc lists that as a future upgrade. We picked the simple, good-enough
> option on purpose.

## The code, piece by piece

```ts
async getCurrentPrice(symbol: string): Promise<number> {
  const baseUrl = this.config.get("MARKET_SERVICE_URL", "http://localhost:3003");
  const timeframe = this.config.get("PRICE_TIMEFRAME", "1h");
  const url = `${baseUrl}/api/v1/market/latest?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`market service returned ${res.status}`);
    const candle = await res.json();
    const price = Number(candle.close);
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error(`no valid price for ${symbol}`);
    }
    return price;
  } catch (error) {
    this.logger.error(`Price lookup failed for ${symbol}: ${message}`);
    throw new ServiceUnavailableException(`Could not get price for ${symbol}: ${message}`);
  } finally {
    clearTimeout(timer);
  }
}
```

- **`baseUrl` from config.** On your laptop the market service is at
  `http://localhost:3003`; inside Docker it's `http://market:3003` (the container's
  name). We read it from an environment variable so the same code works in both
  places. (Forgetting to set this in Docker caused a real bug — see
  [lesson 8](08-running-and-testing.md).)
- **`encodeURIComponent(symbol)`** — makes the symbol safe to drop into a URL. It's
  a small safety habit: never paste raw input straight into a web address.
- **`AbortController` + `setTimeout(10_000)`** — a **10-second timeout**. If the
  market service hangs, we give up instead of freezing forever. `10_000` is just
  `10000` (the `_` is a comma for humans) = 10,000 milliseconds.
- **`if (!res.ok)`** — `res.ok` is true only for success codes (200–299). Anything
  else means the market service answered with an error, so we throw.
- **`Number(candle.close)` + the `Number.isFinite` check** — the price arrives as
  text or a number; we convert it and **refuse nonsense** (not-a-number, zero, or
  negative). We never want to execute a trade at a bad price. This is *defensive
  programming*: check the data before you trust it.
- **`catch` → `ServiceUnavailableException`** — if anything fails we turn it into a
  tidy **503 Service Unavailable** with a clear message, instead of a scary raw
  crash. 503 honestly says "the thing I depend on isn't answering."
- **`finally → clearTimeout`** — we always cancel the timer, success or failure, so
  no stray timers pile up.

> **Why is this its own tiny class?** Because "how we get the price" might change
> (a different endpoint, a cache, a real tick feed). Keeping it in one small helper
> means the rest of the code just calls `getCurrentPrice("BTC")` and doesn't care
> *how*. If the source changes, we edit one file. That's the **single
> responsibility** idea.

Next: why a trade costs a little money — [04-fees-and-slippage.md](04-fees-and-slippage.md).
