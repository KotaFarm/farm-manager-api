import { IsDateString, IsOptional } from 'class-validator';

export class FarmHealthQueryDto {
  /** Monday the report's week starts on (ISO date). Leave out for the latest. */
  @IsOptional()
  @IsDateString()
  week?: string;
}
