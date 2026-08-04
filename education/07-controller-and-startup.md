# 7. The Controller, DTOs, and Startup

The services from lessons 5 and 6 know *how* to do things. The **controller**
(`src/paper/paper.controller.ts`) is the set of **doors** people knock on to ask
for them. It holds no logic — each door just calls the right service method.

## The doors

```ts
@ApiTags("paper")
@Controller("paper")
export class PaperController {
  constructor(
    private readonly accounts: AccountService,
    private readonly orders: OrderService,
  ) {}

  @Post("accounts")               createAccount(@Body() dto) { return this.accounts.create(dto); }
  @Get("accounts/:id")            getAccount(@Param("id") id) { return this.accounts.getAccount(id); }
  @Get("accounts/:id/portfolio")  getPortfolio(@Param("id") id) { return this.accounts.getPortfolio(id); }

  @Post("accounts/:id/orders")    placeOrder(@Param("id") id, @Body() dto) { return this.orders.place(id, dto); }
  @Get("accounts/:id/orders")     listOrders(@Param("id") id, @Query("status") status?) { return this.orders.list(id, status); }
  @Get("accounts/:id/trades")     listTrades(@Param("id") id) { return this.orders.trades(id); }
  @Post("accounts/:id/process")   processPending(@Param("id") id) { return this.orders.processPending(id); }

  @Post("orders/:orderId/cancel") cancelOrder(@Param("orderId") orderId) { return this.orders.cancel(orderId); }
}
```

- **`@Controller("paper")`** — every door lives under `/paper`. With the global
  `api/v1` prefix, the full address is `/api/v1/paper/...`.
- **`@Post` / `@Get`** — which knock (HTTP method) opens the door. `@Post` is for
  "do something / create something"; `@Get` is for "just read".
- **`@Param("id")`** grabs the id from the URL; **`@Body()`** grabs the JSON sent;
  **`@Query("status")`** grabs `?status=` from the address.
- **Two resource groups.** Account-scoped things hang off `accounts/:id/...`, while
  cancelling hangs off `orders/:orderId/cancel` — because you cancel an *order* by
  its own id, no account needed. Grouping URLs by the "thing" they act on is a
  common, tidy REST habit.
- **`@HttpCode(HttpStatus.OK)`** on the POST actions (in the real file) makes them
  reply a plain **200** instead of the default **201 Created**, because placing an
  order or ticking the engine isn't always "creating" something.

> **The controller is deliberately dumb.** No maths, no database — it only wires a
> URL to a service method. That separation means we can test the *logic* (the
> services) without pretending to be a web server, and we can change URLs without
> touching the logic.

## DTOs — checking the mail at the door

A **DTO** (Data Transfer Object) describes the shape of incoming data.
`class-validator` decorators make NestJS **reject bad input automatically** before
any logic runs. From `src/paper/dto.ts`:

```ts
export class PlaceOrderDto {
  @IsString() symbol!: string;
  @IsEnum(OrderSideDto) side!: OrderSideDto;   // must be BUY or SELL
  @IsEnum(OrderTypeDto) type!: OrderTypeDto;   // MARKET | LIMIT | STOP

  @Transform(({ value }) => Number(value)) @IsNumber() @IsPositive()
  quantity!: number;                            // must be a positive number

  @IsOptional() @Transform(({ value }) => Number(value)) @IsNumber() @IsPositive()
  limitPrice?: number;

  @IsOptional() @Transform(({ value }) => Number(value)) @IsNumber() @IsPositive()
  stopPrice?: number;

  @IsOptional() @IsUUID() strategyId?: string;
}
```

- **`@IsEnum`** — `side` and `type` must be one of the allowed words. Send
  `"buyy"` and you get an instant **400 Bad Request**, never a weird failure deep
  inside.
- **`@IsPositive`** — you can't buy `-5` or `0` BTC. Silly or malicious numbers are
  stopped at the entrance.
- **`@Transform(Number(value))`** — if a value arrives as text (`"0.1"`), turn it
  into a real number first, then validate. Forgiving to callers, strict about types.
- **`@IsOptional`** — limit/stop prices may be absent (a market order has neither).
  The *combination* rule ("a LIMIT must have a limitPrice") is checked in the
  service — see [lesson 6](06-orders-and-execution.md) — because a decorator can't
  easily say "required *only when* type is LIMIT".

> **Why validate twice (DTO *and* service)?** The DTO checks each field on its own
> ("is it a positive number?"). The service checks the *relationships and the
> world* ("does this account exist? is there enough cash? does a LIMIT have its
> price?"). Both layers matter: cheap field checks at the door, meaningful business
> checks inside.

## Turning the service on — `main.ts`

```ts
const app = await NestFactory.create(AppModule);
app.setGlobalPrefix("api/v1");
app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
// swagger docs at /api/docs ...
const port = process.env.PORT ?? 3007;
await app.listen(port);
```

- **`setGlobalPrefix("api/v1")`** — puts `api/v1` in front of every route, so we can
  ship an `api/v2` later without breaking today's callers.
- **`ValidationPipe({ whitelist: true, transform: true })`** — switches the DTO
  checks on for the whole app. **`whitelist`** silently drops any extra fields a
  caller sneaks in (only declared fields survive — a nice safety net).
  **`transform`** runs those `@Transform` conversions and hands us real DTO objects.
- **Swagger at `/api/docs`** — auto-generated, clickable documentation of every
  route so you can poke the service from a browser (see
  [lesson 8](08-running-and-testing.md)).
- **`process.env.PORT ?? 3007`** — listen on the port from the environment, or 3007
  by default. Every PredictMind service reads its port this way so Docker can wire
  them together.

## How the pieces are wired (modules)

```ts
@Module({
  controllers: [PaperController],
  providers: [AccountService, OrderService, MarketClientService],
})
export class PaperModule {}
```

`PaperModule` bundles the controller and its three workers. `AppModule` then pulls
together the global `ConfigModule` (settings), the global `PrismaModule` (database),
the `PaperModule` (our feature), and a tiny `HealthController` at
`/api/v1/health` that just answers "I'm ok" so Docker can check the service is
alive.

Next: running and testing it for real — [08-running-and-testing.md](08-running-and-testing.md).
