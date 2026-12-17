import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsNumber,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { DateRangeDto, PagedListDto } from '../../../common/utils/query.dto';
import { PhotoInput } from '../../plantings/dto/planting.dto';
import { EXPENSE_FILE_TYPES, type ExpenseFileContentType } from '../../uploads/uploads.service';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../expense-categories';

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const CLIENT_ID_MESSAGE = 'clientId must be 8–64 letters, digits, - or _';

/** Money spent on the farm: how much, on what, with a photo of the bill. */
export class CreateExpenseDto {
  /** The farm day it was spent (ISO date, e.g. "2026-12-11"). */
  @IsDateString()
  spentOn!: string;

  /** Rupees, up to 2 decimals. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100000000)
  amountInr!: number;

  /** One of EXPENSE_CATEGORIES (labour, seeds, fuel, repair, tools, salary, building, other…). */
  @IsIn(EXPENSE_CATEGORIES)
  category!: ExpenseCategory;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** false: still to pay. Default true (paid). */
  @IsOptional()
  @IsBoolean()
  paid?: boolean;

  /** The bill: PDF invoices or photos (POST /expenses/upload; older apps' photos came from POST /uploads/photo). `caption` = the file's name. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => PhotoInput)
  photos?: PhotoInput[];

  /** Made by the phone when first saved; a retried send is kept only once. */
  @IsOptional()
  @Matches(CLIENT_ID, { message: CLIENT_ID_MESSAGE })
  clientId?: string;
}

/** Fix a mistake. Send only what changes; null clears the note. Photos are added after the bill's own. */
export class UpdateExpenseDto {
  @IsOptional()
  @IsDateString()
  spentOn?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100000000)
  amountInr?: number;

  @IsOptional()
  @IsIn(EXPENSE_CATEGORIES)
  category?: ExpenseCategory;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  paid?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => PhotoInput)
  photos?: PhotoInput[];
}

export class ExpenseQueryDto extends PagedListDto {
  @IsOptional()
  @IsIn(EXPENSE_CATEGORIES)
  category?: ExpenseCategory;
}

/** Spreadsheet download: every expense in the days asked for (all time without them). */
export class ExpenseExportQueryDto extends DateRangeDto {
  @IsOptional()
  @IsIn(EXPENSE_CATEGORIES)
  category?: ExpenseCategory;
}

export const EXPENSE_GROUPS = ['category', 'month'] as const;
export type ExpenseGroup = (typeof EXPENSE_GROUPS)[number];

export class ExpenseReportQueryDto extends DateRangeDto {
  @IsIn(EXPENSE_GROUPS)
  groupBy!: ExpenseGroup;
}

/** Which file is being uploaded as a bill. */
export class ExpenseUploadDto {
  /** application/pdf, or a photo (image/jpeg, png, webp, heic). */
  @IsIn(Object.keys(EXPENSE_FILE_TYPES))
  contentType!: ExpenseFileContentType;
}
