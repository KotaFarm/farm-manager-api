import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ID_MESSAGE, ID_PATTERN, IdString } from '../../../common/utils/id.dto';

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const CLIENT_ID_MESSAGE = 'clientId must be 8–64 letters, digits, - or _';

/** One sale: what, how much, for how many rupees, to whom. */
export class CreateSaleDto {
  /** ISO date, e.g. "2026-12-01". */
  @IsDateString()
  saleDate!: string;

  /** Crop from the farm's crop list (GET /crops). Leave out for other goods. */
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  /** Kilograms sold, up to 2 decimals. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100000)
  quantityKg?: number;

  /** Total received, in rupees. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000000)
  amountInr!: number;

  /** Buyer from GET /customers. Leave out for walk-in sales. */
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `customerId ${ID_MESSAGE}` })
  customerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** Made by the phone when first saved; a retried send is kept only once. */
  @IsOptional()
  @Matches(CLIENT_ID, { message: CLIENT_ID_MESSAGE })
  clientId?: string;
}

/** Fix a mistake. Send only what changes; null clears an optional field. */
export class UpdateSaleDto {
  @IsOptional()
  @IsDateString()
  saleDate?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100000)
  quantityKg?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000000)
  amountInr?: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IdString()
  @Matches(ID_PATTERN, { message: `customerId ${ID_MESSAGE}` })
  customerId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

class DateRangeDto {
  /** Inclusive, ISO date. */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** Inclusive, ISO date. */
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class SaleQueryDto extends DateRangeDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @IsOptional()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  @IsOptional()
  @Matches(ID_PATTERN, { message: `customerId ${ID_MESSAGE}` })
  customerId?: string;
}

export const SALE_GROUPS = ['crop', 'month', 'customer'] as const;
export type SaleGroup = (typeof SALE_GROUPS)[number];

export class SaleReportQueryDto extends DateRangeDto {
  @IsIn(SALE_GROUPS)
  groupBy!: SaleGroup;
}

export class CreateCustomerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  /** Mobile number, as typed. */
  @IsOptional()
  @Matches(/^\+?[0-9 -]{6,20}$/, { message: 'phone must be digits' })
  phone?: string;

  /** Village or town, e.g. "Kota". */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  /** Made by the phone when first saved; a retried send is kept only once. */
  @IsOptional()
  @Matches(CLIENT_ID, { message: CLIENT_ID_MESSAGE })
  clientId?: string;
}

/** Send only what changes; null clears phone or location. */
export class UpdateCustomerDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(/^\+?[0-9 -]{6,20}$/, { message: 'phone must be digits' })
  phone?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120)
  location?: string | null;

  /** false hides the customer from pick lists; their sales stay. */
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
