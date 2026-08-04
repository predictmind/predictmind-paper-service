import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
} from "class-validator";

export enum OrderSideDto {
  BUY = "BUY",
  SELL = "SELL",
}

export enum OrderTypeDto {
  MARKET = "MARKET",
  LIMIT = "LIMIT",
  STOP = "STOP",
}

export class CreateAccountDto {
  @ApiPropertyOptional({ description: "Owner user id (optional)" })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ description: "Starting virtual cash (USD)", default: 10000 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @IsPositive()
  startingBalance?: number;
}

export class PlaceOrderDto {
  @ApiProperty({ example: "BTC" })
  @IsString()
  symbol!: string;

  @ApiProperty({ enum: OrderSideDto, example: "BUY" })
  @IsEnum(OrderSideDto)
  side!: OrderSideDto;

  @ApiProperty({ enum: OrderTypeDto, example: "MARKET" })
  @IsEnum(OrderTypeDto)
  type!: OrderTypeDto;

  @ApiProperty({ description: "How many units of the coin", example: 0.05 })
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @IsPositive()
  quantity!: number;

  @ApiPropertyOptional({ description: "Required for LIMIT orders" })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @IsPositive()
  limitPrice?: number;

  @ApiPropertyOptional({ description: "Required for STOP orders" })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @IsPositive()
  stopPrice?: number;

  @ApiPropertyOptional({ description: "Strategy that placed this order (optional)" })
  @IsOptional()
  @IsUUID()
  strategyId?: string;
}
