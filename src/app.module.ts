import { Module } from "@nestjs/common";
import { HealthController } from "./health/health.controller";
import { PaperController } from "./paper/paper.controller";

@Module({
  imports: [],
  controllers: [HealthController, PaperController],
  providers: [],
})
export class AppModule {}