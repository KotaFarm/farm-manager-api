import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { HealthRepository } from './health.repository';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly repo: HealthRepository) {}

  /** Ready = the API can reach the database. Deploys smoke-test this. */
  async ready() {
    try {
      await this.repo.ping();
    } catch (err) {
      this.logger.error(`Database unreachable: ${(err as Error).message}`);
      throw new ServiceUnavailableException({ status: 'error', database: 'unreachable' });
    }
    return { status: 'ok', database: 'ok', ts: new Date().toISOString() };
  }
}
