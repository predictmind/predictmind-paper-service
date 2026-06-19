import { Controller, Get } from "@nestjs/common";

// Paper trading: virtual exchange and portfolio
@Controller("paper")
export class PaperController {
  @Get()
  info(): { service: string; description: string } {
    return {
      service: "paper",
      description: "Paper trading: virtual exchange and portfolio",
    };
  }
}