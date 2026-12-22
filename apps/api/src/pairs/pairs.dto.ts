import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : typeof value === 'string' ? value.trim() : value);

export class CreatePairDto {
  /** Staff choose the team; owners always pair their own players. */
  @IsOptional() @IsUUID() ownerId?: string;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(2) @IsUUID('all', { each: true }) playerIds: string[];
  @IsOptional() @Transform(emptyToNull) @IsString() @MaxLength(60) name?: string | null;
}

export class AutoPairDto {
  @IsOptional() @IsUUID() ownerId?: string;
}

export class ListPairsQueryDto {
  @IsOptional() @IsUUID() ownerId?: string;
}
