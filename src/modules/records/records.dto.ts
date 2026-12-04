import { IsDateString, IsOptional } from 'class-validator';

export class RecordsQueryDto {
  /**
   * The `at` of the last copy this phone saved. Answers only what changed
   * since (plus what was deleted); left out, or too old, the whole copy
   * comes back with `full: true`.
   */
  @IsOptional()
  @IsDateString()
  since?: string;
}
