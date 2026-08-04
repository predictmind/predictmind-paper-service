import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { BacktestClientService } from "../market/backtest-client.service";
import { MarketClientService } from "../market/market-client.service";
import { AccountService } from "./account.service";
import { OrderService } from "./order.service";
import { OrderSideDto, OrderTypeDto, PlaceOrderDto } from "./dto";
import { CreateBotDto } from "./bots.dto";

export interface TickResult {
  botId: string;
  symbol: string;
  signal: string;
  action: string;
  price?: number;
  error?: string;
}

@Injectable()
export class BotsService {
  private readonly logger = new Logger(BotsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly backtest: BacktestClientService,
    private readonly market: MarketClientService,
    private readonly accounts: AccountService,
    private readonly orders: OrderService,
  ) {}

  // ---- CRUD ----

  async create(dto: CreateBotDto) {
    // Fail fast if the account doesn't exist.
    await this.accounts.getAccount(dto.accountId);
    return this.prisma.strategyBot.create({
      data: {
        accountId: dto.accountId,
        name: dto.name,
        symbol: dto.symbol.toUpperCase(),
        timeframe: dto.timeframe,
        strategyName: dto.strategyName,
        params: (dto.params ?? undefined) as Prisma.InputJsonValue | undefined,
        rules: (dto.rules ?? undefined) as Prisma.InputJsonValue | undefined,
        allocationPct: dto.allocationPct ?? 0.2,
      },
    });
  }

  list(accountId?: string) {
    return this.prisma.strategyBot.findMany({
      where: accountId ? { accountId } : undefined,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
  }

  async get(id: string) {
    const bot = await this.prisma.strategyBot.findUnique({ where: { id } });
    if (!bot) throw new NotFoundException(`Bot ${id} not found`);
    return bot;
  }

  async setEnabled(id: string, enabled: boolean) {
    await this.get(id);
    return this.prisma.strategyBot.update({ where: { id }, data: { enabled } });
  }

  async remove(id: string) {
    await this.get(id);
    await this.prisma.strategyBot.delete({ where: { id } });
    return { deleted: true };
  }

  // ---- The tick: signal -> order ----

  /** Run one bot once: get its signal and buy (flat) or sell (holding). */
  async tick(id: string): Promise<TickResult> {
    const bot = await this.get(id);
    if (!bot.enabled) {
      return { botId: bot.id, symbol: bot.symbol, signal: "-", action: "skipped (disabled)" };
    }
    return this.runBot(bot);
  }

  /** Scheduler entry point: tick every enabled bot. */
  async runAll(): Promise<TickResult[]> {
    const bots = await this.prisma.strategyBot.findMany({ where: { enabled: true } });
    const results: TickResult[] = [];
    for (const bot of bots) {
      try {
        results.push(await this.runBot(bot));
      } catch (e) {
        const msg = e instanceof Error ? e.message : "unknown error";
        results.push({ botId: bot.id, symbol: bot.symbol, signal: "-", action: "error", error: msg });
      }
    }
    return results;
  }

  private async runBot(bot: {
    id: string;
    accountId: string;
    symbol: string;
    timeframe: string;
    strategyName: string;
    params: Prisma.JsonValue;
    rules: Prisma.JsonValue;
    allocationPct: Prisma.Decimal;
  }): Promise<TickResult> {
    let signal = "HOLD";
    let action = "hold";
    let price: number | undefined;
    let error: string | undefined;

    try {
      const res = await this.backtest.getSignal({
        symbol: bot.symbol,
        timeframe: bot.timeframe,
        strategy: bot.strategyName,
        params: (bot.params ?? undefined) as Record<string, number> | undefined,
        rules: (bot.rules ?? undefined) as Record<string, unknown> | undefined,
        limit: 400,
      });
      signal = res.signal;
      price = res.price;

      const held = await this.heldQuantity(bot.accountId, bot.symbol);

      if (signal === "BUY" && held <= 0) {
        action = await this.enter(bot, price);
      } else if (signal === "SELL" && held > 0) {
        action = await this.exit(bot, held);
      } else {
        action = `hold (signal ${signal}, held ${held})`;
      }
    } catch (e) {
      error = e instanceof Error ? e.message : "unknown error";
      action = "error";
    }

    await this.prisma.strategyBot.update({
      where: { id: bot.id },
      data: { lastSignal: signal, lastAction: action, lastError: error ?? null, lastRunAt: new Date() },
    });
    return { botId: bot.id, symbol: bot.symbol, signal, action, price, error };
  }

  /** Coins currently free to sell for this account+symbol. */
  private async heldQuantity(accountId: string, symbol: string): Promise<number> {
    const pos = await this.prisma.paperPosition.findUnique({
      where: { accountId_symbol: { accountId, symbol } },
    });
    if (!pos) return 0;
    return Number(pos.quantity) - Number(pos.reservedQuantity);
  }

  /** Size a BUY from the account's equity × allocation, capped by free cash. */
  private async enter(
    bot: { accountId: string; symbol: string; id: string; allocationPct: Prisma.Decimal },
    signalPrice?: number,
  ): Promise<string> {
    const portfolio = await this.accounts.getPortfolio(bot.accountId);
    const equity = Number(portfolio.equity);
    const cash = Number(portfolio.cashBalance);
    const alloc = Number(bot.allocationPct);
    const price = signalPrice ?? (await this.market.getCurrentPrice(bot.symbol));

    // Deploy alloc × equity, but never more than 98% of cash (fee headroom).
    const budget = Math.min(equity * alloc, cash * 0.98);
    if (budget <= 0 || price <= 0) return `skip buy (no budget: cash ${cash.toFixed(2)})`;
    const qty = Math.floor((budget / price) * 1e6) / 1e6; // floor to 6 dp
    if (qty <= 0) return `skip buy (qty rounds to 0 at price ${price})`;

    const order = await this.placeMarket(bot, OrderSideDto.BUY, qty);
    if (order?.status === "REJECTED") return `buy rejected (${order.rejectReason ?? "unknown"})`;
    return `BOUGHT ${qty} ${bot.symbol} @ ~${price.toFixed(4)}`;
  }

  /** Sell the whole free holding. */
  private async exit(
    bot: { accountId: string; symbol: string; id: string },
    held: number,
  ): Promise<string> {
    const qty = Math.floor(held * 1e6) / 1e6;
    if (qty <= 0) return "skip sell (nothing free to sell)";
    const order = await this.placeMarket(bot, OrderSideDto.SELL, qty);
    if (order?.status === "REJECTED") return `sell rejected (${order.rejectReason ?? "unknown"})`;
    return `SOLD ${qty} ${bot.symbol}`;
  }

  private placeMarket(
    bot: { accountId: string; id: string; symbol: string },
    side: OrderSideDto,
    quantity: number,
  ) {
    const dto: PlaceOrderDto = {
      symbol: bot.symbol,
      side,
      type: OrderTypeDto.MARKET,
      quantity,
      strategyId: bot.id,
    };
    return this.orders.place(bot.accountId, dto);
  }
}
