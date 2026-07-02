import { Injectable } from '@nestjs/common';
import { CropsRepository } from './crops.repository';

@Injectable()
export class CropsService {
  constructor(private readonly repo: CropsRepository) {}

  /**
   * Turn a typed crop name (canonical or vernacular) into a Crop row.
   * Resolves aliases; creates a new canonical crop if it's genuinely new.
   */
  async resolveOrCreate(farmId: string, rawName: string) {
    const name = rawName.trim();
    const existing = await this.repo.findByNameOrAlias(farmId, name);
    return existing ?? this.repo.create(farmId, name);
  }

  list(farmId: string) {
    return this.repo.list(farmId);
  }
}
