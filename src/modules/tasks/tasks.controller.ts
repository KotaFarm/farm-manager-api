import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { TasksService } from './tasks.service';
import { CompleteTaskDto, CreateTaskDto, UpdateTaskDto } from './dto/task.dto';

/**
 * Tasks an Owner gives to one or more Managers, or a Manager writes for
 * themselves. Owners change and delete any; others only the ones they
 * wrote. Any one of its people, whoever wrote it, or an Owner marks it done.
 */
@ApiTags('tasks')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  /** `{ data, assignees }`: open tasks and those done in the last 30 days (Owners: all, others: theirs). */
  @Get()
  @Can('field:read')
  @MembersOnly()
  list(@CurrentFarm() farm: FarmContext) {
    return this.tasks.list(farm);
  }

  @Post()
  @Can('field:write')
  @MembersOnly()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateTaskDto) {
    return this.tasks.create(farm, dto);
  }

  @Patch(':id')
  @Can('field:write')
  @MembersOnly()
  update(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: UpdateTaskDto) {
    return this.tasks.update(farm, id, dto);
  }

  /** Mark it done with the day and photos. Safe to send again. */
  @Post(':id/done')
  @HttpCode(200)
  @Can('field:write')
  @MembersOnly()
  complete(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: CompleteTaskDto) {
    return this.tasks.complete(farm, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @Can('field:write')
  @MembersOnly()
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.tasks.remove(farm, id);
  }
}
