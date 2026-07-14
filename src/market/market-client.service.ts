import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

/** The shape of a candle as returned by the market service's /latest endpoint. */
interface LatestCandle {
  symbol: string;
  timeframe: string;
  close: number | string;
  openTime?: string;
  closeTime?: string;
}

/**
 * Reads the current price of a coin from the market service (east-west call).
 * The paper exchange executes orders against this price. We treat the close of
 * the latest candle (of PRICE_TIMEFRAME) as "the current market price".
 */
@Injectable()
export class MarketClientService {
  private readonly logger = new Logger(MarketClientService.name);

  constructor(private readonly config: ConfigService) {}

  async getCurrentPrice(symbol: string): Promise<number> {
    const baseUrl = this.config.get<string>(
      "MARKET_SERVICE_URL",
      "http://localhost:3003",
    );
    const timeframe = this.config.get<string>("PRICE_TIMEFRAME", "1h");
    const url = `${baseUrl}/api/v1/market/latest?symbol=${encodeURIComponent(
      symbol,
    )}&timeframe=${encodeURIComponent(timeframe)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`market service returned ${res.status}`);
      }
      const candle = (await res.json()) as LatestCandle;
      const price = Number(candle.close);
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error(`no valid price for ${symbol}`);
      }
      return price;
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      this.logger.error(`Price lookup failed for ${symbol}: ${message}`);
      throw new ServiceUnavailableException(
        `Could not get price for ${symbol}: ${message}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
