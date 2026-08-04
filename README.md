# predictmind-paper-service

PredictMind **paper** microservice — a virtual spot exchange for risk-free trading.

Part of the PredictMind platform (microservices architecture). Product and
architecture documentation lives in the private
[`predictmind/app`](https://github.com/predictmind/app) repository. Beginner-friendly
walkthroughs are in [`education/`](education/README.md).

## What it does

Runs an internal **virtual exchange**: opens virtual accounts ($10,000 starting
cash), accepts **market / limit / stop** orders, executes them against the live
price from the [market service](https://github.com/predictmind/predictmind-market-service)
(east-west call) with realistic **fees** and **slippage**, and tracks **positions**,
**cash/reserved balances**, and **realized/unrealized PnL**. Spot only — no
leverage, shorting, or derivatives.

## Tech stack

- NestJS + TypeScript
- Prisma → PostgreSQL (own `paper` schema)
- Reads prices from the market service via `MARKET_SERVICE_URL`
- Default port `3007` (overridable via `PORT`), routed by the gateway under `/api/v1/paper`

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/v1/paper/accounts` | Open a virtual account (`{ userId?, startingBalance? }`) |
| GET | `/api/v1/paper/accounts/:id` | Account balances + raw positions |
| GET | `/api/v1/paper/accounts/:id/portfolio` | Live portfolio: equity, unrealized PnL, allocation |
| POST | `/api/v1/paper/accounts/:id/orders` | Place an order (`{ symbol, side, type, quantity, limitPrice?, stopPrice?, strategyId? }`) |
| GET | `/api/v1/paper/accounts/:id/orders` | List orders (optional `?status=`) |
| GET | `/api/v1/paper/accounts/:id/trades` | Executed trade history |
| POST | `/api/v1/paper/accounts/:id/process` | Matching-engine tick: fill any OPEN orders now triggered |
| POST | `/api/v1/paper/orders/:orderId/cancel` | Cancel an OPEN order and release its reservation |
| GET | `/api/v1/health` | Health check |

Order sides: `BUY · SELL`. Types: `MARKET · LIMIT · STOP`. Statuses: `OPEN · FILLED · CANCELLED · REJECTED`.

## Getting started

```bash
cp .env.example .env          # set DATABASE_URL (schema=paper) and MARKET_SERVICE_URL
npm install                   # also runs `prisma generate`
npm run prisma:migrate        # create tables (needs Postgres)
npm run start:dev
```

Interactive API docs (Swagger UI): `http://localhost:3007/api/docs`.

### Run with Docker (recommended)

The whole stack (this service + Postgres + siblings) runs via the compose file in
[`predictmind-infra`](https://github.com/predictmind/predictmind-infra):

```bash
docker compose up --build postgres market paper
```

Inside the compose network the service reaches the database at host `postgres` and
the market service at `http://market:3003`. On a fresh database, apply the schema
before first use (`prisma migrate deploy` / `prisma db push`) — run it as a separate
deploy step, not inside the running container.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | — | PostgreSQL connection (uses `schema=paper`) |
| `MARKET_SERVICE_URL` | `http://localhost:3003` | Where to read the current price |
| `PRICE_TIMEFRAME` | `1h` | Which candle's close is "the current price" |
| `STARTING_BALANCE` | `10000` | Default virtual cash for a new account |
| `FEE_RATE` | `0.001` | Trading fee per fill (0.10%) |

## Quality & security

CI (lint + test + build), CodeQL code scanning, and Dependabot run on every push and PR.

## License

Proprietary — © PredictMind. All rights reserved.
