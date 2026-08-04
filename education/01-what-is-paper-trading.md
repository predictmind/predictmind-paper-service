# 1. What is Paper Trading?

Imagine you want to learn to ride a bike, but you're scared of falling and getting
hurt. So first you practise on a bike with **training wheels** in an empty car
park. You do all the real moves — pedal, steer, brake — but you can't really hurt
yourself. Once you're good, *then* you ride on the road.

**Paper trading** is training wheels for buying and selling crypto. You make real
trading decisions, at real market prices, and you see real profit and loss — but
with **pretend money**. If your idea is bad and "loses" $2,000, you've lost nothing
real. You just learned the idea was bad, for free.

The name comes from the old days when people practised trading by writing their
imaginary buys and sells **on paper** instead of using real cash.

## Why does PredictMind need this?

PredictMind's whole job is to **invent trading strategies** (that's the strategy +
backtest services) and find the good ones. But a backtest only tells you how a
strategy *would have* done on **past** data. Before trusting a strategy with real
money, we want to watch it trade **forward, on live prices**, in a safe sandbox.

This service is that sandbox — the design docs call it the **Virtual Exchange**.
A real exchange (like Binance) is a giant computer that matches buyers with sellers
and keeps everyone's balances. We build a tiny, honest copy of one, just for
ourselves.

> **Why not connect to a real exchange right away?** Real trading means real money,
> real risk, real legal rules, and real security worries. PredictMind V1 is about
> *proving the ideas work first*. Connecting to real exchanges (Binance, Coinbase…)
> is a **V2** idea, written down in the design doc's "future expansion" section. We
> deliberately kept V1 risk-free.

## The one big rule: spot only

There are many ways to trade. We allow only the simplest and safest one, called
**spot trading**:

- **Spot** = you buy a coin with cash and you own it. You can only sell what you
  actually hold. If you have $100 you can buy $100 of BTC — no more.
- We do **not** allow **shorting** (betting a price will fall), **leverage**
  (borrowing money to bet bigger), or **derivatives** (futures/options). Those can
  lose you *more* than you put in — the opposite of safe.

This rule shows up directly in the code: when you try to **sell**, the service
checks you actually own enough coins first, and refuses if you don't. There is no
way to go negative on a coin. We'll see that check in
[lesson 6](06-orders-and-execution.md).

## The words you'll meet (quick tour)

Real exchanges have their own vocabulary. Here's the kid-friendly version; the
[glossary](09-glossary.md) has the rest.

- **Account / wallet** — your box of money and coins. Starts with $10,000 pretend
  dollars.
- **Order** — an *instruction*: "buy 0.1 BTC" or "sell 2 ETH". An order is a
  request; it hasn't happened yet.
- **Trade (fill)** — what actually happened when an order executes. One order can
  become one trade (or, in fancier systems, several).
- **Position** — how much of a coin you currently hold, and the average price you
  paid. "I hold 0.3 BTC bought at an average of $60,000."
- **Market / Limit / Stop** — three *kinds* of order (buy now vs buy at a target
  price vs buy/sell when a trigger is hit). [Lesson 6](06-orders-and-execution.md)
  explains each.
- **Fee** — a small charge the exchange takes on every trade (we use 0.10%).
- **Slippage** — the small gap between the price you *saw* and the price you
  *actually got*. Real markets move and have a spread; we imitate that.
- **PnL** — "Profit aNd Loss". How much you've made or lost.
  - **Realized** PnL = locked in, because you already sold.
  - **Unrealized** PnL = only on paper, because you still hold the coin and its
    price keeps moving.
- **Equity** — the total value of your account right now = cash + the current worth
  of every coin you hold.

## The shape of what we built

The service is a small **NestJS** program (same toolkit as the auth/market/strategy
services) with a **PostgreSQL** database (through **Prisma**). It offers these
doors (endpoints), all under `/api/v1/paper`:

| You want to… | You call… |
| --- | --- |
| Open a virtual account | `POST /paper/accounts` |
| See balances + holdings | `GET /paper/accounts/:id` |
| See a full portfolio (equity, PnL) | `GET /paper/accounts/:id/portfolio` |
| Place an order | `POST /paper/accounts/:id/orders` |
| List your orders | `GET /paper/accounts/:id/orders` |
| See your trade history | `GET /paper/accounts/:id/trades` |
| Fill any waiting orders now due | `POST /paper/accounts/:id/process` |
| Cancel a waiting order | `POST /paper/orders/:orderId/cancel` |

It runs on **port 3007** and reads the current price from the **market service**.

Next: how we store all of this safely — [02-database-and-prisma.md](02-database-and-prisma.md).
