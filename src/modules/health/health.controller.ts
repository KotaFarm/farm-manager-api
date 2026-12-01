import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { HealthService } from './health.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** Liveness: the API process is up. Doesn't touch the database. */
  @Get()
  check() {
    return { status: 'ok', ts: new Date().toISOString() };
  }

  /** Readiness: the API can reach the database (503 if not). */
  @Get('ready')
  ready() {
    return this.health.ready();
  }
}
