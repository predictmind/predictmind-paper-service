import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from "class-validator";

/** Create an automated strategy bot on a paper account. */
export class CreateBotDto {
  @ApiProperty({ description: "Paper account the bot trades on" })
  @IsUUID()
  accountId!: string;

  @ApiProperty({ example: "SOL DAILY bot" })
  @IsString()
  name!: string;

  @ApiProperty({ example: "SOL" })
  @IsString()
  symbol!: string;

  @ApiProperty({ example: "15m" })
  @IsString()
  timeframe!: string;

  @ApiProperty({ example: "rule", description: "Engine strategy name" })
  @IsString()
  strategyName!: string;

  @ApiPropertyOptional({ description: "Numeric params for a prebuilt strategy" })
  @IsOptional()
  @IsObject()
  params?: Record<string, number>;

  @ApiPropertyOptional({ description: 'Rule spec for "rule" strategies (entry/exit)' })
  @IsOptional()
  @IsObject()
  rules?: Record<string, unknown>;

  @ApiPropertyOptional({ description: "Fraction of equity to deploy per BUY", default: 0.2 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(0.02)
  @Max(1)
  allocationPct?: number;
}

/** Enable or disable a bot. */
export class UpdateBotDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  enabled!: boolean;
}
