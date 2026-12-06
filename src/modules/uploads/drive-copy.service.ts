import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { coded } from '../../common/http/api-error';
import {
  DRIVE_TICKET_SECONDS,
  appPhotoPath,
  driveCopyConfig,
  driveName,
  driveStem,
  driveTicketSignature,
  type DriveFolder,
} from '../../common/utils/drive-copy';
import { PHOTO_TYPES, type PhotoContentType } from './uploads.service';
import { DriveCopyRepository } from './drive-copy.repository';

export const DRIVE_OFF_MESSAGE = 'Copying photos to Google Drive is not set up.';

/**
 * A one-file ticket for a phone to send a photo's full-size original
 * straight to the farm's Google Drive (see src/common/utils/drive-copy.ts).
 * The Apps Script's secret never leaves the server: the ticket names one
 * file in one folder and works for `DRIVE_TICKET_SECONDS`.
 */
@Injectable()
export class DriveCopyService {
  constructor(private readonly repo: DriveCopyRepository) {}

  async ticket(farmId: string, url: string, contentType: PhotoContentType, now = Date.now()) {
    const cfg = driveCopyConfig();
    if (!cfg) throw coded(ServiceUnavailableException, 'DRIVE_OFF', DRIVE_OFF_MESSAGE);
    const path = appPhotoPath(url, process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos');
    const [work, harvest, other] = path ? await this.repo.findPhoto(farmId, url) : [null, null, null];
    const found = work ?? harvest ?? other;
    if (!path || !found) throw new NotFoundException('Photo not found');
    const folder: DriveFolder = work || other?.taskId ? 'Daily Work_Images' : harvest ? 'Harvest_Images' : other!.treeCheckId ? 'Progress_Images' : 'Plantings_Images';
    const name = driveName(driveStem(path, found.takenAt ?? found.createdAt), PHOTO_TYPES[contentType]);
    const expires = Math.floor(now / 1000) + DRIVE_TICKET_SECONDS;
    return { uploadUrl: cfg.url, folder, name, expires, signature: driveTicketSignature(cfg.secret, folder, name, expires) };
  }
}
