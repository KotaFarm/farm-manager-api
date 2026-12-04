import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';

const asBool = ({ value }: { value: unknown }) => value === true || value === 'true' || value === '1';

/**
 * "Show hidden (turned-off) entries too", for every list that hides them:
 * crops, customers, fields (zones) and work types. `all=true` is the name
 * to use; `includeInactive=true` (the old name for fields and work types)
 * means the same. Read it with `showHidden(q)`.
 */
export class ShowHiddenDto {
  /** true: hidden entries too (owner screens). */
  @IsOptional()
  @Transform(asBool)
  @IsBoolean()
  all?: boolean;

  /** Same as `all` (older name, still accepted). */
  @IsOptional()
  @Transform(asBool)
  @IsBoolean()
  includeInactive?: boolean;
}

export function showHidden(q: ShowHiddenDto | undefined): boolean {
  return Boolean(q?.all || q?.includeInactive);
}
