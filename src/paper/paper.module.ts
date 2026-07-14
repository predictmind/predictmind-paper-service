import { Module } from "@nestjs/common";
import { MarketClientService } from "../market/market-client.service";
import { AccountService } from "./account.service";
import { OrderService } from "./order.service";
import { PaperController } from "./paper.controller";

@Module({
  controllers: [PaperController],
  providers: [AccountService, OrderService, MarketClientService],
})
export class PaperModule {}
