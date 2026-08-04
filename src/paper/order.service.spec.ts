import { OrderService } from "./order.service";
import { OrderSideDto, OrderTypeDto } from "./dto";

// Build a fake transaction client whose methods are jest mocks.
function makeTx(account: { cashBalance: number; reservedBalance?: number }, position: unknown = null) {
  return {
    paperAccount: {
      findUnique: jest.fn().mockResolvedValue({ id: "acc1", reservedBalance: 0, ...account }),
      update: jest.fn().mockResolvedValue({}),
    },
    paperOrder: {
      create: jest.fn().mockResolvedValue({ id: "o1" }),
      update: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockResolvedValue({ id: "o1", status: "FILLED", trades: [] }),
    },
    paperPosition: {
      findUnique: jest.fn().mockResolvedValue(position),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
    paperTrade: {
      create: jest.fn().mockResolvedValue({ id: "t1" }),
    },
  };
}

function makeService(tx: ReturnType<typeof makeTx>, price: number, accountExists = true) {
  const prisma = {
    paperAccount: { findUnique: jest.fn().mockResolvedValue(accountExists ? { id: "acc1" } : null) },
    $transaction: jest.fn((cb: (t: unknown) => unknown) => cb(tx)),
  };
  const market = { getCurrentPrice: jest.fn().mockResolvedValue(price) };
  const config = { get: jest.fn().mockReturnValue("0.001") };
  return new OrderService(prisma as never, market as never, config as never);
}

const buyMarket = {
  symbol: "BTC",
  side: OrderSideDto.BUY,
  type: OrderTypeDto.MARKET,
  quantity: 1,
};

describe("OrderService.place (MARKET)", () => {
  it("fills a BUY when there is enough cash and creates a trade", async () => {
    const tx = makeTx({ cashBalance: 10000 });
    const svc = makeService(tx, 100);

    await svc.place("acc1", buyMarket as never);

    // cash decremented by ~100.12 (price 100 + 0.02% slippage + 0.1% fee)
    expect(tx.paperAccount.update).toHaveBeenCalled();
    // a position was opened and a trade recorded
    expect(tx.paperPosition.create).toHaveBeenCalled();
    expect(tx.paperTrade.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ side: "BUY", quantity: 1 }) }),
    );
  });

  it("rejects a BUY when cash is insufficient (no trade)", async () => {
    const tx = makeTx({ cashBalance: 1 });
    const svc = makeService(tx, 100);

    await svc.place("acc1", buyMarket as never);

    expect(tx.paperOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "REJECTED" }) }),
    );
    expect(tx.paperTrade.create).not.toHaveBeenCalled();
  });

  it("rejects a SELL with no holdings (spot only, no shorting)", async () => {
    const tx = makeTx({ cashBalance: 10000 }, null); // no position
    const svc = makeService(tx, 100);

    await svc.place("acc1", { ...buyMarket, side: OrderSideDto.SELL } as never);

    expect(tx.paperOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "REJECTED" }) }),
    );
    expect(tx.paperTrade.create).not.toHaveBeenCalled();
  });
});
