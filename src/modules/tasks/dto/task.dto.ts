import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PhotoInput } from '../../plantings/dto/planting.dto';

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const CLIENT_ID_MESSAGE = 'clientId must be 8–64 letters, digits, - or _';

/** At most this many people on one task. */
export const MAX_ASSIGNEES = 20;
/** At most this many photos when marking a task done. */
export const MAX_DONE_PHOTOS = 5;

/** A task an Owner gives to one or more Managers, or a Manager writes for themselves. */
export class CreateTaskDto {
  /** What to do, e.g. "Fix the drip line in Field 2". */
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  /**
   * Who it is for: user ids from the `assignees` list of GET /tasks. Any one
   * of them can mark it done. Left out: the writer. Not an Owner: only their
   * own id.
   */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ASSIGNEES)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  assigneeIds?: string[];

  /** Optional day it should be done by, e.g. "2026-12-10". */
  @IsOptional()
  @IsDateString()
  dueOn?: string;

  /** Set by phones so a retry never makes a second task. */
  @IsOptional()
  @Matches(CLIENT_ID, { message: CLIENT_ID_MESSAGE })
  clientId?: string;
}

/** Send only what changes; null clears. */
export class UpdateTaskDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ASSIGNEES)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  assigneeIds?: string[];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  dueOn?: string | null;

  /** true: mark a done task open again (its done day, note and photos are removed). */
  @IsOptional()
  @IsBoolean()
  reopen?: boolean;
}

/** Marking a task done. */
export class CompleteTaskDto {
  /** The day the work was done, e.g. "2026-12-06". Not after today. */
  @IsDateString()
  doneOn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  /** Photos of the finished work (at least one), uploaded with POST /uploads/photo. */
  @IsArray()
  @ArrayMinSize(1, { message: 'Add a photo of the finished work.' })
  @ArrayMaxSize(MAX_DONE_PHOTOS)
  @ValidateNested({ each: true })
  @Type(() => PhotoInput)
  photos!: PhotoInput[];
}
