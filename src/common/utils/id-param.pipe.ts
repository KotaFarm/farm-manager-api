import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { ID_PATTERN } from './id.dto';

/** Rejects route ids that aren't digit strings (before they reach BigInt()). */
@Injectable()
export class IdParamPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!ID_PATTERN.test(value)) throw new BadRequestException('Invalid id');
    return value;
  }
}
