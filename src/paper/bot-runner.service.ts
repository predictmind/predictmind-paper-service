import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BotsService } from "./bots.service";

/**
 * Background runner that ticks every enabled strategy bot on a fixed interval —
 * this is what makes forward-testing "live": even with no browser open, each bot
 * periodically re-checks its signal and trades. We use a plain interval (via the
 * Nest lifecycle) rather than a cron dependency to keep the service lean.
 *
 * Controlled by env:
 *   BOT_AUTORUN=false  → disable the loop (e.g. in tests)
 *   BOT_TICK_MS=60000  → how often to tick (default 60s)
 */
@Injectable()
export class BotRunnerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BotRunnerService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly bots: BotsService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>("BOT_AUTORUN", "true") === "false") {
      this.logger.log("Bot auto-run disabled (BOT_AUTORUN=false)");
      return;
    }
    const tickMs = Number(this.config.get<string>("BOT_TICK_MS", "60000"));
    this.timer = setInterval(() => void this.tickOnce(), tickMs);
    this.logger.log(`Strategy bot runner started (every ${tickMs}ms)`);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One scheduled sweep of all enabled bots, guarded against overlap. */
  private async tickOnce(): Promise<void> {
    if (this.running) return; // skip if the previous sweep is still going
    this.running = true;
    try {
      const results = await this.bots.runAll();
      const acted = results.filter((r) => r.action.startsWith("BOUGHT") || r.action.startsWith("SOLD"));
      if (acted.length > 0) {
        this.logger.log(`Bot sweep: ${acted.length} action(s) — ${acted.map((a) => a.action).join("; ")}`);
      }
    } catch (e) {
      this.logger.error(`Bot sweep failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      this.running = false;
    }
  }
}
