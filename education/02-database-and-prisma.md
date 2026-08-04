# 2. The Database and Prisma

A **database** is an organised box of drawers that remembers information even after
the program stops. **Prisma** is our translator: we describe the drawers in
`schema.prisma`, and Prisma builds the real tables and gives our TypeScript safe
functions to read and write them.

Like every PredictMind service, we keep our drawers on our **own shelf** — a
PostgreSQL *schema* named `paper` — so we never collide with the auth, market, or
strategy tables.

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")   // ...?schema=paper
}
```

## The most important decision: money is `Decimal`, never `Float`

Before the tables, one rule that shapes everything: **every money and quantity
field is a `Decimal`, not a `Float`.**

- A **Float** is how computers usually store decimals, but it's *approximate*. On a
  computer `0.1 + 0.2` is `0.30000000000000004`, not `0.3`. Tiny, but we add and
  subtract balances thousands of times — those tiny errors would pile up and slowly
  **corrupt someone's balance**. Unacceptable for money.
- A **Decimal** stores the exact number, like a careful accountant. Slower, but
  correct. For money, correct always wins.

```prisma
cashBalance  Decimal @db.Decimal(18, 8)  // 18 digits total, 8 after the dot
quantity     Decimal @db.Decimal(28, 12) // coins can have many decimals (e.g. 0.00012345 BTC)
```

> **Note on a trade-off we made honestly:** we *store* money as exact `Decimal`,
> but inside the calculation code we convert to normal numbers (`Number(...)`) to do
> the arithmetic, then store the result back as `Decimal` (rounded to 8 places by a
> helper called `round8`). Pure-Decimal maths would be even more precise, but it
> makes the code much harder for a beginner to read. For a *paper* simulation this
> is a fair balance of accuracy and clarity — and we're honest that it's a choice.
> A real-money exchange would do all maths in Decimal.

## Four tables and how they relate

```text
 PaperAccount ──< PaperOrder ──< PaperTrade
      │
      └──< PaperPosition
```

- One **account** has many **orders**, many **trades**, and many **positions**
  (one per coin). The `──<` means "has many".

### The enums (fixed word-lists)

```prisma
enum OrderSide   { BUY  SELL }
enum OrderType   { MARKET  LIMIT  STOP }
enum OrderStatus { OPEN  FILLED  CANCELLED  REJECTED }
```

An **enum** is a short list of the *only* allowed values for a field. `side` can
never accidentally be `"byu"`; the database refuses anything off the list. This
kills a whole class of typo bugs.

### PaperAccount — the wallet

```prisma
model PaperAccount {
  id              String  @id @default(uuid()) @db.Uuid
  userId          String? @db.Uuid
  currency        String  @default("USD")
  initialBalance  Decimal @default(10000) @db.Decimal(18, 8)
  cashBalance     Decimal @default(10000) @db.Decimal(18, 8) // spendable now
  reservedBalance Decimal @default(0)     @db.Decimal(18, 8) // locked by open BUY orders
  ...
}
```

- **`cashBalance`** — money you can spend right now.
- **`reservedBalance`** — money that is *set aside* for orders you placed but that
  haven't filled yet. Why split them? Read the next paragraph — it's the key idea.
- **`initialBalance`** — what you started with, so we can compute total return later.

> **The reservation idea (very important).** Say you have $10,000 and you place a
> limit order to buy $3,000 of BTC *if the price drops*. That order is waiting, not
> filled. But we must **not** let you also spend that same $3,000 on something else
> — or you could "spend" the same money twice. So we **move** $3,000 from
> `cashBalance` into `reservedBalance`. It's still your money (it counts toward
> equity), but it's **locked** until the order fills or is cancelled. Real
> exchanges do exactly this.

### PaperPosition — what you hold

```prisma
model PaperPosition {
  accountId        String  @db.Uuid
  symbol           String
  quantity         Decimal @default(0) @db.Decimal(28, 12) // total held (incl. reserved)
  reservedQuantity Decimal @default(0) @db.Decimal(28, 12) // locked by open SELL orders
  avgEntryPrice    Decimal @default(0) @db.Decimal(18, 8)
  realizedPnl      Decimal @default(0) @db.Decimal(18, 8)

  @@unique([accountId, symbol])
  @@map("paper_positions")
}
```

- **`quantity`** — how many coins you own.
- **`reservedQuantity`** — coins locked by open **sell** orders (the mirror of
  reservedBalance, but for coins instead of cash). You can only sell what's *not*
  already promised to another open order.
- **`avgEntryPrice`** — the *average* price you paid for what you hold. If you buy
  0.1 BTC at $60k and later 0.1 BTC at $62k, your average entry is $61k. We'll see
  the weighted-average maths in [lesson 6](06-orders-and-execution.md). This is the
  number we compare against to know if you're up or down.
- **`realizedPnl`** — profit/loss you've **locked in** by selling, added up over
  time.
- **`@@unique([accountId, symbol])`** — a database rule: an account can have **only
  one** position row per coin. So "my BTC" is always a single row we update, never
  two rows that disagree. This makes the code simpler and safer.

### PaperOrder — the instruction

```prisma
model PaperOrder {
  accountId      String       @db.Uuid
  symbol         String
  side           OrderSide
  type           OrderType
  quantity       Decimal      @db.Decimal(28, 12)
  limitPrice     Decimal?     @db.Decimal(18, 8)
  stopPrice      Decimal?     @db.Decimal(18, 8)
  status         OrderStatus  @default(OPEN)
  reservedAmount Decimal      @default(0) @db.Decimal(18, 8) // cash locked for an open BUY
  filledPrice    Decimal?     @db.Decimal(18, 8)
  filledQuantity Decimal?     @db.Decimal(28, 12)
  fee            Decimal      @default(0) @db.Decimal(18, 8)
  rejectReason   String?
  strategyId     String?      @db.Uuid
  ...
  @@index([accountId, status])
}
```

- **`limitPrice?` / `stopPrice?`** — the `?` means "optional". A market order needs
  neither; a limit order needs a limit price; a stop order needs a stop price.
- **`status`** — where the order is in its life: `OPEN` (waiting), `FILLED` (done),
  `CANCELLED` (you called it off), `REJECTED` (it failed a check, e.g. not enough
  cash). We keep rejected orders **on purpose** — the `rejectReason` tells you *why*
  it failed, which is great for debugging and for honesty.
- **`reservedAmount`** — for an open buy, how much cash this order locked (so we can
  give it back exactly if you cancel).
- **`filledPrice` / `filledQuantity` / `fee`** — filled in once the order executes.
- **`strategyId?`** — an optional link back to the strategy that placed the order,
  so later we can measure "how is *this strategy* doing in paper trading?".
- **`@@index([accountId, status])`** — a fast lookup path for "give me this
  account's OPEN orders", which the matching engine asks for constantly.

### PaperTrade — what actually happened

```prisma
model PaperTrade {
  accountId   String  @db.Uuid
  orderId     String  @db.Uuid
  symbol      String
  side        OrderSide
  quantity    Decimal @db.Decimal(28, 12)
  price       Decimal @db.Decimal(18, 8) // execution price (after slippage)
  fee         Decimal @db.Decimal(18, 8)
  realizedPnl Decimal @default(0) @db.Decimal(18, 8) // for SELLs
  ...
}
```

- A **trade** is the permanent receipt of an execution: what filled, at what price,
  what fee, and (for sells) how much profit/loss it locked in. Orders can change
  status; trades are **history** and never change. This separation (mutable orders
  vs immutable trades) is how real exchanges keep an audit trail.

## How these tables get created

Prisma turns this file into real tables with `prisma db push` (dev) or
`prisma migrate deploy` (production). The tables must exist **before** the service
uses them — see the ordering story in [lesson 8](08-running-and-testing.md), where
we also explain why we run this from *outside* the container.

Next: how we find out the current price — [03-reading-the-price.md](03-reading-the-price.md).
