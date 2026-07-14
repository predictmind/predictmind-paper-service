# 6. Orders and Execution (the Heart of the Exchange)

This is the most important file: `src/paper/order.service.ts`. It turns an
*instruction* ("buy 0.1 BTC") into real *movements* of money and coins, correctly
and safely. Take your time here — everything else exists to support this.

## The three kinds of order

| Type | Meaning | Everyday analogy |
| --- | --- | --- |
| **MARKET** | Buy/sell **right now** at whatever the price is | "Just get it, I don't care about a few cents" |
| **LIMIT** | Only trade when the price is **at least as good** as my target | "Buy, but only if it drops to $60k" |
| **STOP** | Trade once the price **crosses** a trigger | "If it falls to $58k, sell me out" (a stop-loss) |

- A **market** order fills immediately.
- A **limit** or **stop** order **waits**. We store it as `OPEN` and check it later
  (the "matching engine", below).

## First, a word on `$transaction` (why nothing half-happens)

Executing a buy touches several tables: subtract cash, add to the position, create
the order, create the trade. If the program crashed **between** those steps, you
could lose money without getting coins — a disaster. So every execution runs inside
a **database transaction**:

```ts
return this.prisma.$transaction((tx) => this.executeNewMarketOrder(tx, ...));
```

- A **transaction** means "**all of these writes happen, or none of them do**". If
  anything throws partway, the database undoes everything. This is called
  **atomicity** — the writes act as one indivisible unit. For money code this isn't
  optional; it's the whole game.
- Inside, we use `tx` (the transaction handle) for every write, not the normal
  `prisma`, so they all belong to the same all-or-nothing bundle.

> **One careful detail:** we fetch the price from the market service **before**
> opening the transaction, never inside it. A transaction holds database locks;
> making a slow network call while holding locks is a classic performance trap. Get
> the price first, then do the fast DB writes together.

## Placing an order

```ts
async place(accountId, dto) {
  const account = await this.prisma.paperAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new NotFoundException(...);

  if (dto.type === "LIMIT" && dto.limitPrice == null) throw new BadRequestException("limitPrice is required...");
  if (dto.type === "STOP"  && dto.stopPrice  == null) throw new BadRequestException("stopPrice is required...");

  if (dto.type === "MARKET") {
    const quote = await this.market.getCurrentPrice(symbol);          // price first
    return this.prisma.$transaction((tx) => this.executeNewMarketOrder(tx, accountId, dto, symbol, quote));
  }
  return this.prisma.$transaction((tx) => this.acceptPendingOrder(tx, accountId, dto, symbol));
}
```

- Check the account exists, and that the order **has the price it needs** (a limit
  order without a limit price makes no sense → **400 Bad Request**). This is
  validation *beyond* the DTO checks, based on the *combination* of fields.
- Market → execute now. Limit/Stop → accept and reserve.

## Executing a MARKET order

### Buying

```ts
const fillPrice = applySlippage(quote, "BUY", symbol);
const tradeValue = fillPrice * qty;
const fee = feeFor(tradeValue, this.feeRate);
const total = tradeValue + fee;

if (Number(account.cashBalance) < total) {
  return this.rejectOrder(tx, ..., "insufficient cash");   // status REJECTED
}
// 1) create the order (OPEN), 2) take the cash, 3) add to the position, 4) record the fill
```

- **The cash check** is the safety gate: you can't spend money you don't have. If
  you can't afford it, we don't crash — we save the order as **REJECTED** with a
  reason. Honest and traceable.
- Then, atomically: create the order, `decrement` cash by `total`, update the
  position, and write the trade + flip the order to `FILLED`.

**Weighted-average entry price** (in `applyBuyToPosition`):

```ts
const newQty = oldQty + qty;
const newAvg = (oldQty * oldAvg + qty * fillPrice) / newQty;
```

- **Why average?** If you buy 0.1 BTC at $60k then 0.1 at $62k, you hold 0.2 BTC and
  your *average* cost is $61k. We track that average so we can tell profit from loss
  later. It's a weighted average — bigger buys pull the average toward their price.
- If it's your first buy of that coin, there's no old row, so we just create the
  position at `fillPrice`.

### Selling

```ts
const available = position.quantity - position.reservedQuantity;
if (available < qty) return this.rejectOrder(tx, ..., "insufficient holdings (spot only, no shorting)");

const fillPrice = applySlippage(quote, "SELL", symbol);   // gets a bit less
const proceeds = fillPrice * qty;
const fee = feeFor(proceeds, this.feeRate);
// cash += proceeds - fee; reduce position; bank realized PnL
```

- **The spot-only gate:** you can only sell coins you actually **have and haven't
  already promised** to another open sell order (`quantity − reservedQuantity`). No
  shorting, ever. This is the rule from [lesson 1](01-what-is-paper-trading.md),
  enforced right here.
- **Realized PnL** (in `applySellToPosition`):

  ```ts
  const realized = (fillPrice - avgEntryPrice) * qty - fee;
  ```

  You sold `qty` coins for `fillPrice` each; they had cost you `avgEntryPrice` each;
  the difference (minus the sell fee) is profit or loss you've now **locked in**. We
  add it to the position's `realizedPnl` running total. Selling doesn't change your
  average entry price (the coins you keep still cost what they cost); if you sell
  everything, we reset the average to 0.

  > In our live test, selling 0.05 BTC at 62,595 that we'd bought at 62,620 gave
  > `(62595 − 62620) × 0.05 − 3.13 fee = −$4.38`. A small, honest loss — exactly the
  > slippage + fee cost of a quick in-and-out. That's the simulation being truthful.

## Accepting a LIMIT / STOP order (reservations)

A waiting order must **set money or coins aside** so you can't use them twice (the
reservation idea from [lesson 2](02-database-and-prisma.md)).

```ts
// BUY: lock enough cash (trade + fee + a slippage buffer)
const reserve = trigger * qty * (1 + feeRate + 0.01);
if (cash < reserve) return reject(...);
cash -= reserve; reservedBalance += reserve;           // move cash → reserved
// store the order OPEN with reservedAmount = reserve

// SELL: lock the coins
if (quantity - reservedQuantity < qty) return reject(...);
reservedQuantity += qty;                               // lock coins, store order OPEN
```

- For a **buy** we lock cash based on the trigger price, plus the fee and a small
  1% cushion for slippage, so there's enough when it fills. We remember the exact
  `reservedAmount` on the order so cancelling can refund it precisely.
- For a **sell** we lock the coins by bumping `reservedQuantity`.

## The matching engine: `processPending`

Waiting orders need someone to check "is it time yet?". That's `processPending` —
one **tick** of a matching engine:

```ts
async processPending(accountId) {
  const open = await prisma.paperOrder.findMany({ where: { accountId, status: "OPEN" } });
  for (const order of open) {
    const price = await this.market.getCurrentPrice(order.symbol);
    if (!this.isTriggered(order, price)) continue;
    await prisma.$transaction((tx) => this.fillPendingOrder(tx, order.id, price));
  }
  return { checked, filled, filledOrderIds };
}
```

**When is an order triggered?**

```ts
LIMIT BUY : price <= limitPrice   // buy once it's cheap enough
LIMIT SELL: price >= limitPrice   // sell once it's high enough
STOP  BUY : price >= stopPrice    // buy on the way up (breakout)
STOP  SELL: price <= stopPrice    // sell on the way down (stop-loss)
```

- Read each one as plain English: a limit **buy** only fires when the price has
  dropped **to or below** your target; a stop **sell** (a stop-loss) fires when the
  price falls **to or below** your danger line.
- In our live test, a limit buy at **$65,000** fired immediately (price $62,608 is
  ≤ $65,000), while a limit buy at **$50,000** correctly stayed `OPEN` (the price
  hadn't dropped that far).

**Filling a waiting buy** cleanly reuses the reservation:

```ts
// return the reserved cash, then pay the real cost from cash
reservedBalance -= reservedAmount;
cashBalance     += reservedAmount - (tradeValue + fee);
```

- We hand the reserved cash back and immediately pay the true cost; any leftover
  (because we reserved a cushion) returns to spendable cash. A waiting **sell**
  releases its `reservedQuantity`, then runs the same sell maths as a market sell.

> **Who calls `processPending` in real life?** A scheduler (a timer that ticks every
> minute), or the strategy/monitoring service after each new candle. We exposed it
> as an endpoint so it's easy to trigger and test now; wiring a timer is a small
> follow-up. Building the *engine* first and the *trigger* later is deliberate —
> the hard, careful logic is done and proven.

## Cancelling

```ts
async cancel(orderId) {
  // only OPEN orders can be cancelled
  await this.releaseReservation(tx, order);   // give cash or coins back
  return tx.paperOrder.update({ where: { id: orderId }, data: { status: "CANCELLED" } });
}
```

- You can only cancel an `OPEN` order (a filled one already happened). Cancelling
  **releases the reservation**: a buy's reserved cash returns to `cashBalance`; a
  sell's reserved coins return to available. In our test, cancelling the $50,000
  order put its reserved cash straight back — reserved dropped to 0.

## Why so many small private helpers?

`createOrder`, `rejectOrder`, `recordFill`, `applyBuyToPosition`,
`applySellToPosition`, `releaseReservation`… We split the work into small,
well-named steps so each does **one** thing and reads like a sentence. The buy and
sell paths, market and pending, all share these bricks. Small pieces are easier to
get right, to test, and to change — and they keep the big methods readable.

Next: the doors and startup — [07-controller-and-startup.md](07-controller-and-startup.md).
