import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/swagger';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const MONEY_MAX = 100_000_000;

export class IncrementTierDto {
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(MONEY_MAX)
  upTo: number | null;

  @IsInt()
  @Min(1)
  @Max(MONEY_MAX)
  step: number;
}

export class CreateAuctionDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) venue?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString() scheduledAt?: string | null;

  @IsOptional() @IsInt() @Min(1) @Max(50) expectedOwners?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1000) expectedPlayers?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) expectedElite?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) expectedNormal?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) expectedBatchA?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) expectedBatchB?: number;

  @IsOptional() @IsInt() @Min(1) @Max(MONEY_MAX) defaultPurse?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MONEY_MAX) eliteBasePrice?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MONEY_MAX) normalBasePrice?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => IncrementTierDto)
  bidIncrements?: IncrementTierDto[];

  @IsOptional() @IsInt() @Min(5) @Max(600) countdownSeconds?: number;
  @IsOptional() @IsInt() @Min(0) @Max(120) extensionSeconds?: number;

  @IsOptional() @IsInt() @Min(0) @Max(20) maxElitePerOwner?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) batchAPerOwner?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) maxPlayersPerOwner?: number;
  @IsOptional() @IsInt() @Min(1) @Max(50) maxPairsPerOwner?: number;
  @IsOptional() @IsBoolean() enforcePurseReserve?: boolean;
  @IsOptional() @IsBoolean() unsoldSecondRound?: boolean;
  /** CLASSIC: Elite then Normal, drawn by the auctioneer. OWNERS_CHOOSE: owners take turns choosing lots. */
  @IsOptional() @IsIn(['CLASSIC', 'OWNERS_CHOOSE']) mode?: 'CLASSIC' | 'OWNERS_CHOOSE';
  /** true: owners bid aloud and staff enter the bids (no clock). false: owners bid on their own devices. */
  @IsOptional() @IsBoolean() roomBidding?: boolean;
  /** CLASSIC only: share out Elite players with a random wheel instead of bidding. */
  @IsOptional() @IsBoolean() eliteWheel?: boolean;
  @IsOptional() @IsBoolean() autoPairing?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(MONEY_MAX) registrationFee?: number;
}

/** Every field optional. Rule fields are rejected once the auction has started. */
export class AuctionSettingsDto extends PartialType(CreateAuctionDto) {}
