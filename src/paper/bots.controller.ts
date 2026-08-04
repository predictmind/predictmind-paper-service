import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { BotsService } from "./bots.service";
import { CreateBotDto, UpdateBotDto } from "./bots.dto";

@ApiTags("bots")
@Controller("paper/bots")
export class BotsController {
  constructor(private readonly bots: BotsService) {}

  @Post()
  @ApiOperation({ summary: "Create an automated strategy bot on a paper account" })
  create(@Body() dto: CreateBotDto) {
    return this.bots.create(dto);
  }

  @Get()
  @ApiOperation({ summary: "List strategy bots (optional ?accountId=)" })
  list(@Query("accountId") accountId?: string) {
    return this.bots.list(accountId);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get one strategy bot" })
  get(@Param("id") id: string) {
    return this.bots.get(id);
  }

  @Patch(":id")
  @ApiOperation({ summary: "Enable or disable a bot" })
  setEnabled(@Param("id") id: string, @Body() dto: UpdateBotDto) {
    return this.bots.setEnabled(id, dto.enabled);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Delete a bot" })
  remove(@Param("id") id: string) {
    return this.bots.remove(id);
  }

  @Post(":id/tick")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Run this bot once now (evaluate signal + maybe trade)" })
  tick(@Param("id") id: string) {
    return this.bots.tick(id);
  }
}
