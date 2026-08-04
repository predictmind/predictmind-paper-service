# 10. Glossary — Every Tricky Word

A dictionary for this service. Trading words first, then the coding words.

## Trading words

- **Account / wallet** — your box of cash and coins. Starts with $10,000 pretend
  dollars.

- **Allocation** — how your equity is split, as a percentage: e.g. 60% BTC, 40%
  cash.

- **Ask / bid / spread** — in a real market, the lowest price a seller will take
  (ask) is a little above the highest a buyer will pay (bid); the gap is the
  **spread**. We imitate its effect with **slippage**.

- **Average entry price** — the weighted-average price you paid for the coins you
  currently hold. Used to measure profit or loss.

- **Equity** — your account's total worth right now = cash + reserved + value of all
  holdings at the current price.

- **Fee** — the exchange's cut on each trade (we use 0.10%).

- **Fill** — the moment an order executes; the resulting record is a **trade**.

- **Leverage** — borrowing to trade bigger than your cash. **Not allowed** here
  (too risky).

- **Limit order** — an order that only trades at your target price or better (buy
  when cheap enough, sell when high enough).

- **Market order** — an order that trades immediately at the current price.

- **Paper trading** — practising trading with fake money at real prices, to test
  ideas risk-free.

- **PnL (Profit and Loss)** — how much you've made or lost.
  - **Realized** — locked in because you sold.
  - **Unrealized** — only on paper, because you still hold the coin and its price
    keeps moving.

- **Position** — how much of one coin you hold, plus your average entry price.

- **Reservation / reserved balance / reserved quantity** — cash or coins set aside
  for an open order so they can't be spent or sold twice.

- **Shorting** — betting a price will fall by selling coins you don't own. **Not
  allowed** here (spot only).

- **Slippage** — the small, unfavourable gap between the price you saw and the price
  you got. Buys pay a bit more; sells get a bit less.

- **Spot trading** — buying a coin with cash and owning it; you can only sell what
  you hold. The only kind PredictMind V1 does.

- **Stop order** — an order that triggers once the price crosses a level (e.g. a
  stop-loss that sells if the price falls too far).

- **Total return %** — how far your equity has moved from your starting balance.

- **Virtual exchange** — our own tiny, pretend stock exchange that matches orders
  and keeps balances, using live prices but fake money.

- **Strategy bot** — an automated trader tied to one account: on a timer it checks a
  strategy's current signal and buys/sells for you (hands-free forward-testing).

- **Signal** — a strategy's current instruction for the latest candle: **BUY**,
  **SELL**, or **HOLD**. The bot fetches it from the backtest service.

- **Tick** — one run of a bot: fetch the signal, then maybe place an order.

- **Allocation % (bot)** — the fraction of the account's equity a bot deploys on each
  BUY (e.g. 0.2 = 20%).

- **Forward-test** — testing a strategy on *new, live* prices going forward (paper
  trading), as opposed to a backtest on past prices.

## Coding words

- **Atomicity** — "all or nothing". Inside a database **transaction**, either every
  write happens or none does, so money code can never half-finish.

- **DTO (Data Transfer Object)** — a class describing incoming data, with validation
  decorators that reject bad input automatically.

- **East-west call** — one of our services calling another inside our private
  network (paper → market), versus north-south (a person → us via the gateway).

- **Decimal (vs Float)** — an exact number type for money. Floats are approximate
  and would slowly corrupt balances, so we never use them for money.

- **Dependency Injection (DI)** — the app hands a class the helpers it needs
  (database, price reader, config) instead of the class building them. Makes testing
  with fakes easy.

- **Enum** — a fixed list of allowed values for a field (e.g. `OrderStatus` is
  `OPEN | FILLED | CANCELLED | REJECTED`).

- **Environment variable** — a setting read from outside the code (like
  `MARKET_SERVICE_URL`), so the same code works on a laptop and in Docker.

- **fetch** — the built-in function for making an HTTP request to another service.

- **Image / container (Docker)** — the sealed lunchbox of the app (image) and a
  running copy of it (container).

- **`localhost` trap** — inside a container, `localhost` means the container itself,
  not other services. Always call neighbours by their service name.

- **Matching engine** — the part that checks open orders against the current price
  and fills the ones whose trigger is met (`processPending`).

- **Migration / `db push`** — turning `schema.prisma` into real tables. Run as a
  separate deploy step, not inside the running app container.

- **NotFoundException / BadRequestException / ServiceUnavailableException** — NestJS
  helpers that turn a problem into the right HTTP reply (404 / 400 / 503).

- **Prisma** — our database translator: describe tables in `schema.prisma`, get safe
  TypeScript functions to read/write them.

- **Pure function** — a function whose output depends only on its input, with no
  side effects (like the fee/slippage helpers). Easiest kind to test.

- **Reservation buffer** — the small extra cash we lock for an open buy so there's
  enough when it fills despite slippage; leftovers return to cash.

- **round8** — helper that rounds a number to 8 decimal places before storing, to
  keep the database tidy.

- **Transaction (`$transaction`)** — a bundle of database writes that all succeed or
  all get undone together. See *Atomicity*.

- **UUID** — a random, globally-unique id (e.g. `cf04f206-…`) used instead of
  counting numbers.

- **Validation** — checking incoming data is safe and correct at the door (DTOs) and
  meaningful in context (services).

Back to the [README index](README.md).
