import { PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : typeof value === 'string' ? value.trim() : value);

export class CreatePrizeDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(80) title: string;
  /** 1 = first prize. Defaults to the end of the list. */
  @IsOptional() @IsInt() @Min(1) @Max(100) position?: number;
  /** Prize money in whole rupees; null for trophies only. */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(0) @Max(100_000_000) amount?: number | null;
  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(500) description?: string | null;
}

export class UpdatePrizeDto extends PartialType(CreatePrizeDto) {}

export class AwardPrizeDto {
  /** The winning team; null takes the award back. */
  @ValidateIf((_, v) => v !== null) @IsUUID() ownerId: string | null;
}
