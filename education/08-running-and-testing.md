# 8. Running and Testing It

Code that never runs is just a story. Here's how we package the paper service in
**Docker**, the order that makes it work, a **real end-to-end test** we ran, and a
genuine bug we hit and fixed along the way.

## Docker in one breath

**Docker** packs the app and everything it needs into a sealed lunchbox (an
**image**) that runs the same anywhere. Our `Dockerfile` uses **two stages**:

```dockerfile
FROM node:20-alpine AS builder      # big kitchen: install everything, compile
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm install
COPY . .
RUN npm run build

FROM node:20-alpine AS runner       # small lunchbox: only what's needed to run
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm install --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/dist ./dist
EXPOSE 3007
USER node
CMD ["node", "dist/main.js"]
```

- **Two stages** keep the shipped image small: the **builder** has the compilers and
  dev tools; the **runner** copies only the finished `dist` and the production
  packages. Less to ship, less to attack.
- **`COPY prisma`** + copying `node_modules/.prisma` from the builder gives the
  runner the generated Prisma client without re-running scripts (`--ignore-scripts`).
- **`USER node`** — run as a normal, non-root user. Safer if anyone ever broke in.
  Every PredictMind service follows this exact standard.

## The order that matters

You **cannot** start the service against an empty database. The correct order is:

1. **Bring up the database** (PostgreSQL).
2. **Apply the schema** to the `paper` schema: `npx prisma db push` (dev) or
   `prisma migrate deploy` (production) — creates the four tables.
3. **Bring up the market service** (we read prices from it).
4. **Then** start the paper service.

Inside Docker, addresses are **service names**, not `localhost`: the paper service
reaches the database at host `postgres` and the market service at
`http://market:3003`.

> **How we applied the schema (and why from outside the container).** The running
> container is non-root and its slim runner image doesn't even include the Prisma
> CLI, so it *can't* run migrations itself. That's on purpose: schema changes are a
> **deploy step**, not something each running copy does. We ran `prisma db push`
> against the database's exposed port (`localhost:5432`) with the `paper` schema
> URL, and it created `paper_accounts`, `paper_orders`, `paper_positions`, and
> `paper_trades`.

## 🐞 A real bug we hit: the missing service URL

The very first live buy failed with:

```json
{ "message": "Could not get price for BTC: fetch failed", "statusCode": 503 }
```

**What happened:** inside the container, `MARKET_SERVICE_URL` wasn't set, so the
code fell back to its default `http://localhost:3003`. But inside a container,
`localhost` means *the container itself* — and the paper service isn't the market
service! So the price call went nowhere.

**The fix (in `predictmind-infra/docker-compose.yml`):** tell the paper container
the real address of its neighbour, and wait for it to start:

```yaml
paper:
  environment:
    MARKET_SERVICE_URL: http://market:3003   # ← the service name, not localhost
    PRICE_TIMEFRAME: 1h
  depends_on:
    market:
      condition: service_started
```

After rebuilding, the buy worked. **Lesson worth keeping:** in a container,
`localhost` is a trap for service-to-service calls — always use the service name,
and always pass that address in as configuration. (Every east-west call in
PredictMind — news→ai, strategy→backtest, paper→market — learned this same lesson.)

## The real end-to-end test ✅

With postgres + market + paper up, we drove the full life of a trade on BTC (live
price **$62,608**):

| Step | Result |
| --- | --- |
| `POST /paper/accounts` | New account, cash **$10,000**, equity **$10,000** |
| `POST .../orders` BUY 0.1 MARKET | Filled at **$62,620.53** (0.02% slippage), fee **$6.26** |
| `GET .../portfolio` | Holdings $6,260.80, equity **$9,992.49**, unrealized PnL **−$1.25** (the slippage), BTC = 62.7% allocation |
| `POST .../orders` SELL 0.05 MARKET | Filled at **$62,595.49**, realized PnL **−$4.38** (slippage + fees) |
| `POST .../orders` LIMIT BUY 0.02 @ $65,000 | `OPEN`, reserved **$1,314.30** |
| `POST .../orders` LIMIT BUY 0.02 @ $50,000 | `OPEN` (price hadn't dropped that far) |
| `POST .../process` | Checked 2, **filled 1** (the $65k limit; $50k stayed open) |
| `POST /paper/orders/:id/cancel` | $50k order **CANCELLED**, its reservation returned |
| final `GET .../portfolio` | quantity **0.07** (0.1 − 0.05 + 0.02), reserved back to **0**, equity **$9,987.23** |

Every number reconciles: slippage and fees quietly eat a little on each trade
(exactly the point of simulating them), reservations lock and release correctly,
and the matching engine fires only the orders whose trigger was met.

## The unit tests (no database, no network)

Two spec files guard the tricky bits without needing Docker:

- **`pricing.spec.ts`** — checks the pure maths: a BUY fills above the quote, a SELL
  below it, fees are the right fraction, and rounding behaves. Pure functions are a
  joy to test.
- **`order.service.spec.ts`** — hands the order service a **fake** Prisma
  (`$transaction` just runs the callback with a mock) and a **fake** market client,
  then checks the important decisions: a market buy with enough cash records a
  trade; a buy without enough cash is **REJECTED** and writes **no** trade; a sell
  with no holdings is **REJECTED** (spot-only). We assert on *what the service tried
  to do*, which is possible only because of dependency injection.

Run them with `npm test`. All **8 tests pass**. In our workflow the Docker image
build compiles the TypeScript, and CI runs lint + tests in a clean runner — so we
never depend on a hand-made local setup to prove it works.

Next: the [glossary](09-glossary.md) for any word that tripped you up.
