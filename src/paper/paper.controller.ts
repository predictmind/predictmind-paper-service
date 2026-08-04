import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { AccountService } from "./account.service";
import { CreateAccountDto, PlaceOrderDto } from "./dto";
import { OrderService } from "./order.service";

@ApiTags("paper")
@Controller("paper")
export class PaperController {
  constructor(
    private readonly accounts: AccountService,
    private readonly orders: OrderService,
  ) {}

  // ---- Accounts / wallet ----

  @Post("accounts")
  @ApiOperation({ summary: "Open a new virtual account with starting cash" })
  createAccount(@Body() dto: CreateAccountDto) {
    return this.accounts.create(dto);
  }

  @Get("accounts/:id")
  @ApiOperation({ summary: "Get an account (balances + raw positions)" })
  getAccount(@Param("id") id: string) {
    return this.accounts.getAccount(id);
  }

  @Get("accounts/:id/portfolio")
  @ApiOperation({ summary: "Portfolio snapshot: equity, PnL, allocation (live-priced)" })
  getPortfolio(@Param("id") id: string) {
    return this.accounts.getPortfolio(id);
  }

  // ---- Orders / trades ----

  @Post("accounts/:id/orders")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Place an order (MARKET fills now; LIMIT/STOP wait)" })
  placeOrder(@Param("id") id: string, @Body() dto: PlaceOrderDto) {
    return this.orders.place(id, dto);
  }

  @Get("accounts/:id/orders")
  @ApiOperation({ summary: "List an account's orders (optional ?status=)" })
  listOrders(@Param("id") id: string, @Query("status") status?: string) {
    return this.orders.list(id, status);
  }

  @Get("accounts/:id/trades")
  @ApiOperation({ summary: "An account's executed trade history" })
  listTrades(@Param("id") id: string) {
    return this.orders.trades(id);
  }

  @Post("accounts/:id/process")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Matching-engine tick: fill any OPEN orders now triggered" })
  processPending(@Param("id") id: string) {
    return this.orders.processPending(id);
  }

  @Post("orders/:orderId/cancel")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Cancel an OPEN order and release its reservation" })
  cancelOrder(@Param("orderId") orderId: string) {
    return this.orders.cancel(orderId);
  }
}
