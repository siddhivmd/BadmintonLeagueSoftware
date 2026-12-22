import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsEnum, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { OmitType, PartialType, PickType } from '@nestjs/swagger';
import { TshirtSize } from '../generated/prisma/enums.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : typeof value === 'string' ? value.trim() : value);
export const MOBILE_RULE = /^[+\d][\d\s-]{5,19}$/;

export class CreateOwnerDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) name: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(80) teamName: string;
  @Transform(lower) @IsEmail() @MaxLength(254) email: string;
  @IsOptional() @Transform(emptyToNull) @Matches(MOBILE_RULE, { message: 'mobile must be a valid phone number' }) mobile?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) purse?: number;
  @IsOptional() @IsEnum(TshirtSize) tshirtSize?: TshirtSize | null;
  @IsOptional() @IsInt() @Min(0) @Max(20) tshirtQty?: number;
  /** Only with the owner's agreement: WhatsApp requires opt-in before business messages. */
  @IsOptional() @IsBoolean() whatsappOptIn?: boolean;
  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(1000) notes?: string | null;
}

/** Email is the login and cannot be changed here. */
export class UpdateOwnerDto extends PartialType(OmitType(CreateOwnerDto, ['email'] as const)) {}

/** What an owner may change about themself. Team name, purse and notes stay with the admin. */
export class OwnerSelfUpdateDto extends PartialType(PickType(CreateOwnerDto, ['mobile', 'tshirtSize', 'tshirtQty', 'whatsappOptIn'] as const)) {}
