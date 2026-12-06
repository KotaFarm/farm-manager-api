import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { driveCopyConfig } from '../../common/utils/drive-copy';
import { firebaseProjectId } from '../../common/auth/firebase-phone';
import { HealthRepository } from './health.repository';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly repo: HealthRepository) {}

  /**
   * Ready = the API can reach the database. Deploys smoke-test this.
   * `driveCopy` says (on/off only, never the values) whether this copy has
   * the Google Drive settings, so a deploy that lost them fails its smoke
   * test instead of phones getting DRIVE_OFF. `sms` says the same for
   * sign-in codes by SMS (FIREBASE_PROJECT_ID).
   */
  async ready() {
    try {
      await this.repo.ping();
    } catch (err) {
      this.logger.error(`Database unreachable: ${(err as Error).message}`);
      throw new ServiceUnavailableException({ status: 'error', database: 'unreachable' });
    }
    return { status: 'ok', database: 'ok', driveCopy: driveCopyConfig() ? 'on' : 'off', sms: firebaseProjectId() ? 'on' : 'off', ts: new Date().toISOString() };
  }
}
