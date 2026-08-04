import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

/** The current-signal response from the backtest service. */
export interface SignalResponse {
  symbol: string;
  timeframe: string;
  signal: "BUY" | "SELL" | "HOLD" | string;
  price: number;
  time: string;
  candleCount: number;
}

export interface SignalRequest {
  symbol: string;
  timeframe: string;
  strategy: string;
  params?: Record<string, number>;
  rules?: Record<string, unknown>;
  limit?: number;
}

/**
 * Asks the backtest service for the CURRENT signal of a strategy (east-west
 * call). The bot runner uses this each tick to decide whether to buy or sell.
 * The backtest engine is the single source of truth for strategy logic, so we
 * never re-implement indicators here.
 */
@Injectable()
export class BacktestClientService {
  private readonly logger = new Logger(BacktestClientService.name);

  constructor(private readonly config: ConfigService) {}

  async getSignal(req: SignalRequest): Promise<SignalResponse> {
    const baseUrl = this.config.get<string>(
      "BACKTEST_SERVICE_URL",
      "http://localhost:3006",
    );
    const url = `${baseUrl}/api/v1/backtests/signal`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`backtest service returned ${res.status}`);
      return (await res.json()) as SignalResponse;
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      this.logger.error(`Signal lookup failed for ${req.symbol}: ${message}`);
      throw new ServiceUnavailableException(`Could not get signal: ${message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
