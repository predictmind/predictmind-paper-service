# 5. Accounts and Portfolio

Before you can trade you need a **wallet**, and while you trade you want to see
**how you're doing**. Both live in `src/paper/account.service.ts`. This service is
handed three helpers when it's built (**dependency injection**): the database
(`prisma`), the price reader (`market`), and the settings reader (`config`).

## Opening an account

```ts
async create(dto: CreateAccountDto) {
  const starting =
    dto.startingBalance ?? Number(this.config.get("STARTING_BALANCE", "10000"));
  return this.prisma.paperAccount.create({
    data: {
      userId: dto.userId ?? null,
      initialBalance: starting,
      cashBalance: starting,
    },
  });
}
```

- **What:** make a new account row with a starting balance. Both `initialBalance`
  (remember where we began) and `cashBalance` (what's spendable) start equal.
- **`dto.startingBalance ?? config...`** — use the amount the caller asked for, or
  fall back to the `STARTING_BALANCE` setting (default **$10,000**, straight from
  the design doc). This is the "admin-configurable balance" the doc mentions.
- **`userId ?? null`** — an account may belong to a person, or be an anonymous
  sandbox (e.g. one the system opens to test a strategy). Optional on purpose.

## Reading the raw account

```ts
async getAccount(id) {
  const account = await this.prisma.paperAccount.findUnique({
    where: { id },
    include: { positions: true },
  });
  if (!account) throw new NotFoundException(`Account ${id} not found`);
  return account;
}
```

- Fetches the account and its raw positions, or throws a clean **404** if the id is
  wrong. We reuse this helper wherever we need "get it or 404", so the behaviour is
  consistent everywhere.

## The portfolio snapshot — the interesting one

The raw account shows stored numbers. The **portfolio** answers the real question:
*"what is my account worth right now, and am I up or down?"* To know that, we must
**re-price every holding at the live price**.

```ts
async getPortfolio(id) {
  const account = await this.getAccount(id);
  const cash = Number(account.cashBalance);
  const reserved = Number(account.reservedBalance);

  let holdingsValue = 0, unrealizedPnl = 0;
  const positions = [];
  for (const p of account.positions) {
    const qty = Number(p.quantity);
    if (qty <= 0) continue;                          // skip empty positions
    const price = await this.market.getCurrentPrice(p.symbol);
    const marketValue = qty * price;
    const avgEntry = Number(p.avgEntryPrice);
    const positionPnl = (price - avgEntry) * qty;    // unrealized
    holdingsValue += marketValue;
    unrealizedPnl  += positionPnl;
    positions.push({ symbol: p.symbol, quantity: qty, avgEntryPrice: avgEntry,
                     currentPrice: price, marketValue, unrealizedPnl: positionPnl,
                     realizedPnl: Number(p.realizedPnl) });
  }

  const equity = cash + reserved + holdingsValue;
  for (const p of positions) p.allocationPct = equity > 0 ? (p.marketValue / equity) * 100 : 0;

  return { cashBalance: cash, reservedBalance: reserved, holdingsValue, equity,
           unrealizedPnl, totalReturnPct: ((equity - initial) / initial) * 100, positions };
}
```

Let's unpack the important ideas.

- **Unrealized PnL** — for each coin you hold, `(currentPrice − avgEntryPrice) ×
  quantity`. If you bought 0.1 BTC at $62,620 and it's now $62,608, that's
  `(62608 − 62620) × 0.1 = −$1.25`. It's **unrealized** because you still hold the
  coin — the number keeps changing until you sell. Nothing is locked in yet.
- **`marketValue`** — what a holding is worth *now* = `quantity × currentPrice`.
- **Equity** — the account's total worth = `cash + reserved + holdingsValue`. Notice
  we **include reserved cash**: money locked in an open buy order is still yours, so
  it must count. Forgetting it would make equity look smaller than it is.
- **`allocationPct`** — each holding's share of total equity. We can only compute
  it **after** we know total equity, which is why there's a second little loop. This
  answers "how much of my portfolio is in BTC vs cash?" — useful later for risk
  limits (the design doc caps a single coin at a % of the portfolio).
- **`totalReturnPct`** — how far equity has moved from where you started. The single
  headline number: "+2.3%" or "−5%".

> **Why re-price live instead of storing equity?** Because prices change every
> second. A stored equity would be stale the moment we saved it. Computing it *on
> read* from the current price is always correct. The cost is a few price lookups
> per portfolio view — cheap and worth it.

> **Design note — the equity curve.** The design doc also wants an **equity curve**
> (equity sampled every minute, to draw a chart and measure risk over time). That's
> a natural next story (a scheduled snapshot into a `portfolio_snapshots` table).
> This first slice gives the *live* snapshot; the historical curve builds on top of
> it.

Next: the engine that moves the money — [06-orders-and-execution.md](06-orders-and-execution.md).
