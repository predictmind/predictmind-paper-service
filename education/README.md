# 📚 PredictMind Paper Trading Service — Learn It Like You're 10

This service is the platform's **pretend stock exchange**. It lets you (or an AI
strategy) buy and sell crypto with **fake money** against **real, live prices** —
so you can find out whether a trading idea makes or loses money **without risking a
single real dollar**. That's what "paper trading" means: trading on paper, not for
real.

These notes are your textbook. Read them in order. For every important piece of
code they answer four questions:

1. **What** does it do?
2. **How** do you write it?
3. **Why** did we build it this way?
4. **Was there a better option** — and why didn't we use it?

By the end you should be able to rebuild this whole service yourself and *explain*
every choice, not just copy it.

> New to *server, API, database, Prisma, module, DTO, Docker, environment
> variables*? The **auth** and **market** service notes teach those from scratch.
> This folder assumes you've met them and focuses on the **virtual exchange**:
> money, orders, trades, and profit/loss.

## What this service does

```text
   You / a strategy                 paper service (port 3007)
   ┌──────────────┐  "buy 0.1 BTC" ┌─────────────────────────────────────┐
   │  place order │ ─────────────▶ │ validate → price → fill → update      │
   └──────────────┘                │ account, position, order, trade       │
                                   └───────────────┬─────────────────────┬─┘
                        asks market service for the│current price        │saves
                        (east-west call)           ▼                     ▼
                                   ┌────────────────────┐        ┌──────────────┐
                                   │  market service    │        │  Database    │
                                   │ /market/latest     │        │  (paper)     │
                                   └────────────────────┘        └──────────────┘
```

1. Opens a **virtual account** with a starting balance (default **$10,000**).
2. Accepts **orders** — buy/sell, as **market** (now), **limit**, or **stop**.
3. **Executes** them against the live price, charging a **fee** and adding
   **slippage** so results feel real.
4. Tracks your **positions** (what you hold), your **cash**, and your **profit and
   loss** (PnL) — both realized (locked in) and unrealized (on paper).

## Read in order

| # | File | What you'll learn |
| --- | --- | --- |
| 1 | [01-what-is-paper-trading.md](01-what-is-paper-trading.md) | Paper trading, a virtual exchange, spot-only, and why we simulate |
| 2 | [02-database-and-prisma.md](02-database-and-prisma.md) | The 4 tables (account, position, order, trade), why money is `Decimal`, reservations |
| 3 | [03-reading-the-price.md](03-reading-the-price.md) | The market client: getting the current price with an east-west call + timeout |
| 4 | [04-fees-and-slippage.md](04-fees-and-slippage.md) | Why real trades cost money, the fee and slippage maths, pure helper functions |
| 5 | [05-accounts-and-portfolio.md](05-accounts-and-portfolio.md) | Opening a wallet, equity, allocation, and unrealized PnL |
| 6 | [06-orders-and-execution.md](06-orders-and-execution.md) | The heart: market/limit/stop, reservations, the matching engine, PnL, transactions |
| 7 | [07-controller-and-startup.md](07-controller-and-startup.md) | The routes, DTO validation, and turning the service on |
| 8 | [08-running-and-testing.md](08-running-and-testing.md) | Docker, applying the schema, a real end-to-end test, and a compose bug we fixed |
| 9 | [09-strategy-bots.md](09-strategy-bots.md) | Hands-free live testing: a bot polls the strategy signal and auto-trades your virtual account |
| 10 | [10-glossary.md](10-glossary.md) | A dictionary of every tricky word |

Start with [01-what-is-paper-trading.md](01-what-is-paper-trading.md). 🚀
