import { Module } from "@nestjs/common";
import { BacktestClientService } from "../market/backtest-client.service";
import { MarketClientService } from "../market/market-client.service";
import { AccountService } from "./account.service";
import { BotRunnerService } from "./bot-runner.service";
import { BotsController } from "./bots.controller";
import { BotsService } from "./bots.service";
import { OrderService } from "./order.service";
import { PaperController } from "./paper.controller";

@Module({
  controllers: [PaperController, BotsController],
  providers: [
    AccountService,
    OrderService,
    MarketClientService,
    BacktestClientService,
    BotsService,
    BotRunnerService,
  ],
})
export class PaperModule {}
