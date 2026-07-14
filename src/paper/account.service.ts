import { Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { MarketClientService } from "../market/market-client.service";
import { CreateAccountDto } from "./dto";
import { round8 } from "./pricing";

@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly market: MarketClientService,
    private readonly config: ConfigService,
  ) {}

  /** Open a new virtual account with a starting cash balance. */
  async create(dto: CreateAccountDto) {
    const starting =
      dto.startingBalance ??
      Number(this.config.get<string>("STARTING_BALANCE", "10000"));
    return this.prisma.paperAccount.create({
      data: {
        userId: dto.userId ?? null,
        initialBalance: starting,
        cashBalance: starting,
      },
    });
  }

  /** Fetch an account or throw a clean 404. */
  async getAccount(id: string) {
    const account = await this.prisma.paperAccount.findUnique({
      where: { id },
      include: { positions: true },
    });
    if (!account) throw new NotFoundException(`Account ${id} not found`);
    return account;
  }

  /**
   * A full portfolio snapshot: cash, every holding priced at the current
   * market price, unrealized PnL, total equity and each position's share.
   */
  async getPortfolio(id: string) {
    const account = await this.getAccount(id);
    const cash = Number(account.cashBalance);
    const reserved = Number(account.reservedBalance);

    const positions = [];
    let holdingsValue = 0;
    let unrealizedPnl = 0;

    for (const p of account.positions) {
      const qty = Number(p.quantity);
      if (qty <= 0) continue;
      const price = await this.market.getCurrentPrice(p.symbol);
      const marketValue = qty * price;
      const avgEntry = Number(p.avgEntryPrice);
      const positionPnl = (price - avgEntry) * qty;
      holdingsValue += marketValue;
      unrealizedPnl += positionPnl;
      positions.push({
        symbol: p.symbol,
        quantity: qty,
        avgEntryPrice: round8(avgEntry),
        currentPrice: round8(price),
        marketValue: round8(marketValue),
        unrealizedPnl: round8(positionPnl),
        realizedPnl: Number(p.realizedPnl),
      });
    }

    const equity = cash + reserved + holdingsValue;
    // Add each position's allocation now that we know total equity.
    for (const p of positions) {
      (p as { allocationPct?: number }).allocationPct =
        equity > 0 ? round8((p.marketValue / equity) * 100) : 0;
    }

    return {
      accountId: account.id,
      currency: account.currency,
      cashBalance: round8(cash),
      reservedBalance: round8(reserved),
      holdingsValue: round8(holdingsValue),
      equity: round8(equity),
      initialBalance: Number(account.initialBalance),
      unrealizedPnl: round8(unrealizedPnl),
      totalReturnPct:
        Number(account.initialBalance) > 0
          ? round8(
              ((equity - Number(account.initialBalance)) /
                Number(account.initialBalance)) *
                100,
            )
          : 0,
      positions,
    };
  }
}
