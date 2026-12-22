import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, NotEquals } from 'class-validator';

export class StartAuctionDto {
  /** Admins may start despite readiness errors; the errors are recorded in the audit log. */
  @IsOptional() @IsBoolean() overrideErrors?: boolean;
}

export class OpenLotDto {
  /** Only in the Elite round; Normal and unsold-round players are drawn at random. */
  @IsOptional() @IsUUID() playerId?: string;
}

export class BidDto {
  /** Must equal the next bid amount shown to the bidder, so two people never bid past each other (unless `jump`). */
  @IsInt() @Min(1) @Max(100_000_000) amount: number;
  /** Staff bidding on behalf of a team. Owners always bid for their own team. */
  @IsOptional() @IsUUID() ownerId?: string;
  /** Staff only: a raise called out in the hall that is higher than the next step. */
  @IsOptional() @IsBoolean() jump?: boolean;
}

export class UndoSaleDto {
  @IsString() @Length(3, 300) reason: string;
}

export class AdjustPurseDto {
  @IsUUID() ownerId: string;
  /** Positive adds money, negative removes it. */
  @IsInt() @NotEquals(0) @Min(-100_000_000) @Max(100_000_000) amount: number;
  @IsString() @Length(3, 300) reason: string;
}

export class LedgerQueryDto {
  @IsOptional() @IsUUID() ownerId?: string;
}

/** OWNERS_CHOOSE: the owner whose turn it is (or staff for them) chooses the next lot. */
export class ChooseLotDto {
  @IsIn(['ELITE', 'NORMAL', 'PAIR']) pick: 'ELITE' | 'NORMAL' | 'PAIR';
  /** PAIR only: the two players to offer together. */
  @IsOptional() @IsArray() @ArrayMinSize(2) @ArrayMaxSize(2) @IsUUID('all', { each: true }) playerIds?: string[];
}
