import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  OrderSide,
  OrderStatus,
  OrderType,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { MarketClientService } from "../market/market-client.service";
import { PlaceOrderDto } from "./dto";
import { applySlippage, feeFor, round8 } from "./pricing";

// A minimal Prisma transaction client type for our helpers.
type Tx = Prisma.TransactionClient;

@Injectable()
export class OrderService {
  private readonly feeRate: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly market: MarketClientService,
    private readonly config: ConfigService,
  ) {
    this.feeRate = Number(this.config.get<string>("FEE_RATE", "0.001"));
  }

  // ---- Public API -------------------------------------------------------

  /** Place an order. MARKET fills immediately; LIMIT/STOP are stored OPEN. */
  async place(accountId: string, dto: PlaceOrderDto) {
    const account = await this.prisma.paperAccount.findUnique({
      where: { id: accountId },
    });
    if (!account) throw new NotFoundException(`Account ${accountId} not found`);

    const symbol = dto.symbol.toUpperCase();

    if (dto.type === "LIMIT" && dto.limitPrice == null) {
      throw new BadRequestException("limitPrice is required for LIMIT orders");
    }
    if (dto.type === "STOP" && dto.stopPrice == null) {
      throw new BadRequestException("stopPrice is required for STOP orders");
    }

    if (dto.type === "MARKET") {
      const quote = await this.market.getCurrentPrice(symbol);
      return this.prisma.$transaction((tx) =>
        this.executeNewMarketOrder(tx, accountId, dto, symbol, quote),
      );
    }
    return this.prisma.$transaction((tx) =>
      this.acceptPendingOrder(tx, accountId, dto, symbol),
    );
  }

  /** List an account's orders, optionally filtered by status. */
  list(accountId: string, status?: string) {
    return this.prisma.paperOrder.findMany({
      where: {
        accountId,
        status: status ? (status.toUpperCase() as OrderStatus) : undefined,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
  }

  /** The trade (fill) history for an account. */
  trades(accountId: string) {
    return this.prisma.paperTrade.findMany({
      where: { accountId },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
  }

  /** Cancel an OPEN order and release whatever it had reserved. */
  async cancel(orderId: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.paperOrder.findUnique({ where: { id: orderId } });
      if (!order) throw new NotFoundException(`Order ${orderId} not found`);
      if (order.status !== "OPEN") {
        throw new BadRequestException(
          `Only OPEN orders can be cancelled (this one is ${order.status})`,
        );
      }
      await this.releaseReservation(tx, order);
      return tx.paperOrder.update({
        where: { id: orderId },
        data: { status: "CANCELLED" },
      });
    });
  }

  /**
   * Check every OPEN order for this account against the current price and fill
   * the ones whose trigger condition is now met. This is the "matching engine"
   * tick — call it on a schedule or on demand.
   */
  async processPending(accountId: string) {
    const open = await this.prisma.paperOrder.findMany({
      where: { accountId, status: "OPEN" },
    });
    const filled: string[] = [];
    for (const order of open) {
      const price = await this.market.getCurrentPrice(order.symbol);
      if (!this.isTriggered(order, price)) continue;
      await this.prisma.$transaction((tx) =>
        this.fillPendingOrder(tx, order.id, price),
      );
      filled.push(order.id);
    }
    return { checked: open.length, filled: filled.length, filledOrderIds: filled };
  }

  // ---- Trigger logic ----------------------------------------------------

  private isTriggered(
    order: { side: OrderSide; type: OrderType; limitPrice: Prisma.Decimal | null; stopPrice: Prisma.Decimal | null },
    price: number,
  ): boolean {
    if (order.type === "LIMIT") {
      const limit = Number(order.limitPrice);
      // Buy when it drops to/below the limit; sell when it rises to/above it.
      return order.side === "BUY" ? price <= limit : price >= limit;
    }
    if (order.type === "STOP") {
      const stop = Number(order.stopPrice);
      // Stop-buy triggers on the way up; stop-sell (stop-loss) on the way down.
      return order.side === "BUY" ? price >= stop : price <= stop;
    }
    return false;
  }

  // ---- MARKET order: validate cash/holdings, then fill now --------------

  private async executeNewMarketOrder(
    tx: Tx,
    accountId: string,
    dto: PlaceOrderDto,
    symbol: string,
    quote: number,
  ) {
    const qty = dto.quantity;
    const fillPrice = applySlippage(quote, dto.side, symbol);
    const tradeValue = fillPrice * qty;
    const fee = feeFor(tradeValue, this.feeRate);

    if (dto.side === "BUY") {
      const total = tradeValue + fee;
      const account = await tx.paperAccount.findUnique({ where: { id: accountId } });
      if (Number(account!.cashBalance) < total) {
        return this.rejectOrder(tx, accountId, dto, symbol, "insufficient cash");
      }
      const order = await this.createOrder(tx, accountId, dto, symbol, "OPEN");
      await tx.paperAccount.update({
        where: { id: accountId },
        data: { cashBalance: { decrement: round8(total) } },
      });
      await this.applyBuyToPosition(tx, accountId, symbol, qty, fillPrice);
      await this.recordFill(tx, order.id, accountId, symbol, dto.side, qty, fillPrice, fee, 0);
      return this.orderWithTrades(tx, order.id);
    }

    // SELL
    const available = await this.availableToSell(tx, accountId, symbol);
    if (available < qty) {
      return this.rejectOrder(tx, accountId, dto, symbol, "insufficient holdings (spot only, no shorting)");
    }
    const order = await this.createOrder(tx, accountId, dto, symbol, "OPEN");
    const realized = await this.applySellToPosition(tx, accountId, symbol, qty, fillPrice, fee);
    await tx.paperAccount.update({
      where: { id: accountId },
      data: { cashBalance: { increment: round8(tradeValue - fee) } },
    });
    await this.recordFill(tx, order.id, accountId, symbol, dto.side, qty, fillPrice, fee, realized);
    return this.orderWithTrades(tx, order.id);
  }

  private orderWithTrades(tx: Tx, orderId: string) {
    return tx.paperOrder.findUnique({ where: { id: orderId }, include: { trades: true } });
  }

  // ---- LIMIT/STOP order: reserve funds/holdings and store as OPEN -------

  private async acceptPendingOrder(
    tx: Tx,
    accountId: string,
    dto: PlaceOrderDto,
    symbol: string,
  ) {
    const qty = dto.quantity;
    const trigger = dto.type === "LIMIT" ? dto.limitPrice! : dto.stopPrice!;

    if (dto.side === "BUY") {
      // Reserve enough cash to cover the trade + fee, with a slippage buffer.
      const reserve = round8(trigger * qty * (1 + this.feeRate + 0.01));
      const account = await tx.paperAccount.findUnique({ where: { id: accountId } });
      if (Number(account!.cashBalance) < reserve) {
        return this.rejectOrder(tx, accountId, dto, symbol, "insufficient cash to reserve");
      }
      const order = await this.createOrder(tx, accountId, dto, symbol, "OPEN", reserve);
      await tx.paperAccount.update({
        where: { id: accountId },
        data: {
          cashBalance: { decrement: reserve },
          reservedBalance: { increment: reserve },
        },
      });
      return order;
    }

    // SELL: lock the coins so they can't be sold twice.
    const available = await this.availableToSell(tx, accountId, symbol);
    if (available < qty) {
      return this.rejectOrder(tx, accountId, dto, symbol, "insufficient holdings to reserve");
    }
    const order = await this.createOrder(tx, accountId, dto, symbol, "OPEN");
    await tx.paperPosition.update({
      where: { accountId_symbol: { accountId, symbol } },
      data: { reservedQuantity: { increment: qty } },
    });
    return order;
  }

  // ---- Fill an OPEN order once its trigger is met -----------------------

  private async fillPendingOrder(tx: Tx, orderId: string, quote: number) {
    const order = await tx.paperOrder.findUnique({ where: { id: orderId } });
    if (!order || order.status !== "OPEN") return order;

    const qty = Number(order.quantity);
    const fillPrice = applySlippage(quote, order.side, order.symbol);
    const tradeValue = fillPrice * qty;
    const fee = feeFor(tradeValue, this.feeRate);

    if (order.side === "BUY") {
      // Return the reservation to cash, then pay the real cost from cash.
      const reserved = Number(order.reservedAmount);
      await tx.paperAccount.update({
        where: { id: order.accountId },
        data: {
          reservedBalance: { decrement: round8(reserved) },
          cashBalance: { increment: round8(reserved - (tradeValue + fee)) },
        },
      });
      await this.applyBuyToPosition(tx, order.accountId, order.symbol, qty, fillPrice);
      return this.recordFill(tx, orderId, order.accountId, order.symbol, order.side, qty, fillPrice, fee, 0);
    }

    // SELL: release the reserved coins, reduce the position, credit cash.
    await tx.paperPosition.update({
      where: { accountId_symbol: { accountId: order.accountId, symbol: order.symbol } },
      data: { reservedQuantity: { decrement: qty } },
    });
    const realized = await this.applySellToPosition(tx, order.accountId, order.symbol, qty, fillPrice, fee);
    await tx.paperAccount.update({
      where: { id: order.accountId },
      data: { cashBalance: { increment: round8(tradeValue - fee) } },
    });
    return this.recordFill(tx, orderId, order.accountId, order.symbol, order.side, qty, fillPrice, fee, realized);
  }

  // ---- Small shared helpers ---------------------------------------------

  private createOrder(
    tx: Tx,
    accountId: string,
    dto: PlaceOrderDto,
    symbol: string,
    status: OrderStatus,
    reservedAmount = 0,
  ) {
    return tx.paperOrder.create({
      data: {
        accountId,
        symbol,
        side: dto.side as OrderSide,
        type: dto.type as OrderType,
        quantity: dto.quantity,
        limitPrice: dto.limitPrice ?? null,
        stopPrice: dto.stopPrice ?? null,
        status,
        reservedAmount,
        strategyId: dto.strategyId ?? null,
      },
    });
  }

  private async rejectOrder(
    tx: Tx,
    accountId: string,
    dto: PlaceOrderDto,
    symbol: string,
    reason: string,
  ) {
    return tx.paperOrder.create({
      data: {
        accountId,
        symbol,
        side: dto.side as OrderSide,
        type: dto.type as OrderType,
        quantity: dto.quantity,
        limitPrice: dto.limitPrice ?? null,
        stopPrice: dto.stopPrice ?? null,
        status: "REJECTED",
        rejectReason: reason,
        strategyId: dto.strategyId ?? null,
      },
    });
  }

  private async recordFill(
    tx: Tx,
    orderId: string,
    accountId: string,
    symbol: string,
    side: OrderSide,
    qty: number,
    price: number,
    fee: number,
    realizedPnl: number,
  ) {
    // Single place that finalizes an order: mark FILLED and stamp the fill.
    await tx.paperOrder.update({
      where: { id: orderId },
      data: {
        status: "FILLED",
        fee: round8(fee),
        filledPrice: round8(price),
        filledQuantity: qty,
      },
    });
    return tx.paperTrade.create({
      data: {
        accountId,
        orderId,
        symbol,
        side,
        quantity: qty,
        price: round8(price),
        fee: round8(fee),
        realizedPnl: round8(realizedPnl),
      },
    });
  }

  /** Coins free to sell = held minus what open sell orders already locked. */
  private async availableToSell(tx: Tx, accountId: string, symbol: string) {
    const pos = await tx.paperPosition.findUnique({
      where: { accountId_symbol: { accountId, symbol } },
    });
    if (!pos) return 0;
    return Number(pos.quantity) - Number(pos.reservedQuantity);
  }

  /** Add bought coins to the position, updating the weighted-average entry. */
  private async applyBuyToPosition(
    tx: Tx,
    accountId: string,
    symbol: string,
    qty: number,
    fillPrice: number,
  ) {
    const pos = await tx.paperPosition.findUnique({
      where: { accountId_symbol: { accountId, symbol } },
    });
    if (!pos) {
      await tx.paperPosition.create({
        data: { accountId, symbol, quantity: qty, avgEntryPrice: round8(fillPrice) },
      });
      return;
    }
    const oldQty = Number(pos.quantity);
    const oldAvg = Number(pos.avgEntryPrice);
    const newQty = oldQty + qty;
    const newAvg = newQty > 0 ? (oldQty * oldAvg + qty * fillPrice) / newQty : 0;
    await tx.paperPosition.update({
      where: { accountId_symbol: { accountId, symbol } },
      data: { quantity: round8(newQty), avgEntryPrice: round8(newAvg) },
    });
  }

  /** Remove sold coins, bank the realized profit/loss, return the trade PnL. */
  private async applySellToPosition(
    tx: Tx,
    accountId: string,
    symbol: string,
    qty: number,
    fillPrice: number,
    fee: number,
  ): Promise<number> {
    const pos = await tx.paperPosition.findUnique({
      where: { accountId_symbol: { accountId, symbol } },
    });
    const avg = Number(pos!.avgEntryPrice);
    const realized = (fillPrice - avg) * qty - fee;
    const newQty = Number(pos!.quantity) - qty;
    await tx.paperPosition.update({
      where: { accountId_symbol: { accountId, symbol } },
      data: {
        quantity: round8(newQty),
        avgEntryPrice: newQty <= 0 ? 0 : avg,
        realizedPnl: { increment: round8(realized) },
      },
    });
    return realized;
  }

  private async releaseReservation(tx: Tx, order: { accountId: string; symbol: string; side: OrderSide; quantity: Prisma.Decimal; reservedAmount: Prisma.Decimal }) {
    if (order.side === "BUY") {
      const reserved = Number(order.reservedAmount);
      await tx.paperAccount.update({
        where: { id: order.accountId },
        data: {
          reservedBalance: { decrement: round8(reserved) },
          cashBalance: { increment: round8(reserved) },
        },
      });
    } else {
      await tx.paperPosition.update({
        where: { accountId_symbol: { accountId: order.accountId, symbol: order.symbol } },
        data: { reservedQuantity: { decrement: Number(order.quantity) } },
      });
    }
  }
}
