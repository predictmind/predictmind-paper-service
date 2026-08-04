# 9. Strategy Bots — Hands-Free Live Testing

So far a person had to place every paper order by hand. A **strategy bot** does it
for you: on a timer it asks "what does my strategy say right now?" and then **buys
or sells automatically** on its virtual account. That turns paper trading into a
true **forward-test** — the strategy trades the live market by itself, even with no
browser open, so you can watch how it *actually* behaves before risking real money.

## The idea in one picture

```text
   every 60s (a "tick")
        │
        ▼
  ┌───────────────┐  "current signal?"   ┌──────────────────────┐
  │  bot runner   │ ───────────────────▶ │ backtest service      │
  │ (this service)│  BUY / SELL / HOLD   │ POST /backtests/signal│
  └──────┬────────┘ ◀─────────────────── └──────────────────────┘
         │ if BUY & we're flat  → place a MARKET BUY
         │ if SELL & we hold    → place a MARKET SELL
         ▼
   our own order engine (accounts, positions, fills)
```

The bot itself has **no trading logic** — it borrows the brain (the strategy engine)
from the **backtest service** via one HTTP call. That's on purpose: a strategy must
mean the *same thing* whether you backtest it or trade it live. One source of truth,
no drift.

## What we store: the `StrategyBot` table

A new table in `prisma/schema.prisma`:

```prisma
model StrategyBot {
  id            String   @id @default(uuid()) @db.Uuid
  accountId     String   @db.Uuid          // which paper account it trades on
  symbol        String                     // e.g. "SOL"
  timeframe     String                     // e.g. "15m"
  strategyName  String                     // engine strategy ("rule", "sma_crossover"...)
  params        Json?                      // numbers for a prebuilt strategy
  rules         Json?                      // the entry/exit spec for a "rule" strategy
  allocationPct Decimal @default(0.2)      // how much of equity to deploy per BUY
  enabled       Boolean @default(true)
  lastSignal    String?                    // what it saw last
  lastAction    String?                    // what it did last ("BOUGHT 0.1 @ 123")
  lastError     String?                    // any error from the last tick
  lastRunAt     DateTime?
  ...
}
```

- **Why store the strategy on the bot?** So the runner is stateless — it can restart
  and every bot keeps trading its own strategy.
- **Why `allocationPct` (a fraction) instead of a fixed amount?** So a growing (or
  shrinking) account bets proportionally — 20% of equity, not a rigid $2,000.
- **`lastSignal/lastAction/lastError`** are a tiny built-in diary so a person can
  glance at the bot and see what it's doing and why.

> **Applying the table.** Like the rest of this service, we don't use migration
> files; we apply the schema with `prisma db push` (dev) against the `paper` schema.
> So after pulling this change: `npx prisma db push` once creates
> `paper_strategy_bots`. (The running container can't do this itself — schema
> changes are a deploy step, exactly as in lesson 8.)

## The tick: turning a signal into a trade (`bots.service.ts`)

For one bot, a **tick** does four things:

```ts
const res = await backtest.getSignal({ symbol, timeframe, strategyName, params, rules });
const held = await heldQuantity(accountId, symbol);      // coins we can sell

if (res.signal === "BUY" && held <= 0)  action = await enter(bot, res.price);
else if (res.signal === "SELL" && held > 0) action = await exit(bot, held);
else action = "hold";
```

- **Enter (buy):** size the trade from the account — deploy `allocationPct × equity`,
  but never more than **98% of free cash** (leaving room for the fee), then convert
  to a coin quantity (`budget ÷ price`) and place a **MARKET** buy.
- **Exit (sell):** sell the **whole** free holding of that coin.
- **Only act on a change:** buy only when *flat*, sell only when *holding*. So the
  bot won't keep buying more while a "BUY" signal persists — it takes the position
  once and waits for the exit. Simple and safe (spot-only, one position per coin).
- Every tick updates `lastSignal/lastAction/lastRunAt` (and `lastError` if the
  backtest call or an order failed) so failures are visible, never silent.

## The runner: the heartbeat (`bot-runner.service.ts`)

A tiny background loop makes it "live":

```ts
onModuleInit() {
  if (config.get("BOT_AUTORUN","true") === "false") return;   // off in tests
  const tickMs = Number(config.get("BOT_TICK_MS","60000"));    // every 60s
  this.timer = setInterval(() => this.tickOnce(), tickMs);
}
```

- **Why a plain `setInterval`, not a cron library?** We only need "every N seconds."
  A `setInterval` in Nest's lifecycle (`onModuleInit` / `onModuleDestroy` to clean
  up) does exactly that with **zero new dependencies** — fewer moving parts to break
  or update. If we later needed calendar schedules ("every weekday 9am"), a cron
  package like `@nestjs/schedule` would be the upgrade.
- **Overlap guard:** a `running` flag skips a new sweep if the previous one is still
  going, so a slow tick can't stack up.
- **`BOT_AUTORUN=false`** disables the loop entirely — important so **tests** and CI
  don't start trading in the background.

## The endpoints (`bots.controller.ts`, under `/paper/bots`)

| Method | Path | Does |
| --- | --- | --- |
| POST | `/paper/bots` | Create a bot on an account |
| GET | `/paper/bots?accountId=` | List bots |
| GET | `/paper/bots/:id` | One bot (with its diary) |
| PATCH | `/paper/bots/:id` | Enable/disable |
| DELETE | `/paper/bots/:id` | Remove |
| POST | `/paper/bots/:id/tick` | **Run it once now** (don't wait for the timer) |

The **`/tick`** endpoint is handy for the website's "Run now" button and for testing:
you can force a decision immediately instead of waiting up to a minute.

## Honesty notes

- The bot trades **spot only** — it can buy and later sell; it never bets on prices
  falling. In a downtrend a good strategy simply stays in cash (signal HOLD/SELL).
- Live forward-testing is **slow by nature** (real time), which is the whole point:
  it's the honest check that a backtest's edge survives on new, unseen prices.
- Sizing uses the latest price at fill time; a fast-moving market can fill a hair
  away from the signal price (just like real life) — that's realistic, not a bug.

Next: the [glossary](10-glossary.md).
