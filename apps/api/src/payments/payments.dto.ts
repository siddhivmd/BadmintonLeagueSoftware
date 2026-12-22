import { Transform } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import { PaymentMethod } from '../generated/prisma/enums.js';

const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : typeof value === 'string' ? value.trim() : value);

export class RecordPaymentDto {
  @IsUUID() ownerId: string;
  @IsInt() @Min(1) @Max(10_000_000) amount: number;
  @IsEnum(PaymentMethod) method: PaymentMethod;
  /** Receipt number or UPI transaction id. Card numbers are refused. */
  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(80) reference?: string | null;
  /** Defaults to now. */
  @IsOptional() @IsDateString() paidAt?: string;
  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(300) note?: string | null;
}

export class VoidPaymentDto {
  @IsString() @Length(3, 300) reason: string;
}
