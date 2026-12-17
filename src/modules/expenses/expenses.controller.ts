import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FARM_HEADER } from '../../common/http/farm-header';
import { IF_MATCH_HEADER, parseIfMatch } from '../../common/http/if-match';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { UploadsService } from '../uploads/uploads.service';
import { ExpensesService } from './expenses.service';
import { CreateExpenseDto, ExpenseExportQueryDto, ExpenseUploadDto, ExpenseQueryDto, ExpenseReportQueryDto, UpdateExpenseDto } from './dto/expense.dto';

/**
 * Farm expenses. Owners and Managers only, for reading too (Gagan, Dec
 * 2026: "only manager or owner should have access"): `sales:write` and
 * members only, so Viewers, Admins and workers never see them.
 */
@ApiTags('expenses')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('sales:write')
@MembersOnly()
@Controller('expenses')
export class ExpensesController {
  constructor(
    private readonly expenses: ExpensesService,
    private readonly uploads: UploadsService,
  ) {}

  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateExpenseDto) {
    return this.expenses.create(farm, dto);
  }

  /**
   * A signed address to upload one bill: a PDF invoice or a photo (PUT the
   * file there, then send its `publicUrl` in the expense's `photos`, with
   * the file's name as `caption`).
   */
  @Post('upload')
  @HttpCode(200)
  upload(@CurrentFarm() farm: FarmContext, @Body() dto: ExpenseUploadDto) {
    return this.uploads.createExpenseUpload(farm.farmId, dto.contentType);
  }

  /** Newest first. */
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: ExpenseQueryDto) {
    return this.expenses.list(farm, q);
  }

  /** Spreadsheet download: one row per expense, oldest first. */
  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="expenses.csv"')
  export(@CurrentFarm() farm: FarmContext, @Query() q: ExpenseExportQueryDto) {
    return this.expenses.exportCsv(farm, q);
  }

  @Patch(':id')
  @ApiHeader(IF_MATCH_HEADER)
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateExpenseDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.expenses.update(farm, id, dto, parseIfMatch(ifMatch));
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.expenses.remove(farm, id);
  }
}

/** Expense totals. Same people as the list. */
@ApiTags('reports')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('sales:write')
@MembersOnly()
@Controller('reports')
export class ExpenseReportsController {
  constructor(private readonly expenses: ExpensesService) {}

  /** Rupees spent and still to pay, by category or month. */
  @Get('expenses')
  report(@CurrentFarm() farm: FarmContext, @Query() q: ExpenseReportQueryDto) {
    return this.expenses.report(farm, q);
  }
}
