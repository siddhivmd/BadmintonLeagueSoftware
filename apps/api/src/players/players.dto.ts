import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Gender, PlayerBatch, PlayerCategory, PlayerGrade, PlayerStatus, SkillLevel } from '../generated/prisma/enums.js';
import { PartialType } from '@nestjs/swagger';
import { PaginationQueryDto } from '../common/http/pagination.js';
import { MOBILE_RULE } from '../owners/owners.dto.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : typeof value === 'string' ? value.trim() : value);

export class CreatePlayerDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsEnum(PlayerCategory) category: PlayerCategory;
  @IsEnum(PlayerBatch) batch: PlayerBatch;
  /** Bidding order of the main round: A+, then A, then B. */
  @IsOptional() @IsEnum(PlayerGrade) grade?: PlayerGrade | null;
  /** The team this player owns, if any. */
  @IsOptional() @IsUUID() ownTeamId?: string | null;
  /** null = use the category default */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(1) @Max(100_000_000) basePrice?: number | null;
  @IsOptional() @Transform(emptyToNull) @Matches(MOBILE_RULE, { message: 'mobile must be a valid phone number' }) mobile?: string | null;
  @IsOptional() @IsEnum(Gender) gender?: Gender | null;
  @IsOptional() @IsEnum(SkillLevel) skillLevel?: SkillLevel | null;
  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(80) city?: string | null;
  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(1000) notes?: string | null;
  /** Admins may withdraw or restore a player; SOLD/UNSOLD are set only by the auction. */
  @IsOptional() @IsIn(['AVAILABLE', 'WITHDRAWN']) status?: 'AVAILABLE' | 'WITHDRAWN';
}

export class UpdatePlayerDto extends PartialType(CreatePlayerDto) {}

export class BulkUpdatePlayersDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids: string[];
  @IsOptional() @IsEnum(PlayerCategory) category?: PlayerCategory;
  @IsOptional() @IsEnum(PlayerBatch) batch?: PlayerBatch;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(1) @Max(100_000_000) basePrice?: number | null;
}

export class ImportPlayersDto {
  @IsString() @MinLength(1) @MaxLength(500_000) csv: string;
}

export class ListPlayersQueryDto extends PaginationQueryDto {
  @IsOptional() @IsEnum(PlayerCategory) category?: PlayerCategory;
  @IsOptional() @IsEnum(PlayerBatch) batch?: PlayerBatch;
  @IsOptional() @IsEnum(PlayerStatus) status?: PlayerStatus;
  @IsOptional() @IsIn(['number', 'name', 'category', 'batch', 'status']) sort?: 'number' | 'name' | 'category' | 'batch' | 'status';
  @IsOptional() @IsIn(['asc', 'desc']) order?: 'asc' | 'desc';
  @IsOptional() @IsIn(['true', 'false']) missingPhoto?: 'true' | 'false';
}
