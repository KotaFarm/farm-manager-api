import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards, HttpCode, Headers } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { SalesService } from './sales.service';
import {
  CreateCustomerDto,
  CreateSaleDto,
  SaleQueryDto,
  SaleReportQueryDto,
  UpdateCustomerDto,
  UpdateSaleDto,
} from './dto/sale.dto';
import { ShowHiddenDto, showHidden } from '../../common/utils/show-hidden.dto';
import { FARM_HEADER } from '../../common/http/farm-header';
import { IF_MATCH_HEADER, parseIfMatch } from '../../common/http/if-match';


/** Sales. Needs the sales permission; reading the list also allows reports. */
@ApiTags('sales')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('sales:write')
@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateSaleDto) {
    return this.sales.create(farm, dto);
  }

  @Can('sales:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: SaleQueryDto) {
    return this.sales.list(farm, q);
  }

  @MembersOnly()
  @Patch(':id')
  @ApiHeader(IF_MATCH_HEADER)
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateSaleDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.sales.update(farm, id, dto, parseIfMatch(ifMatch));
  }

  @MembersOnly()
  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.sales.remove(farm, id);
  }
}

/** Buyers. Needs the sales permission. */
@ApiTags('sales')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('sales:write')
@Controller('customers')
export class CustomersController {
  constructor(private readonly sales: SalesService) {}

  /** Active customers, A–Z. `all=true` includes turned-off ones. */
  @Can('sales:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: ShowHiddenDto) {
    return this.sales.listCustomers(farm, showHidden(q));
  }

  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateCustomerDto) {
    return this.sales.createCustomer(farm, dto);
  }

  @Patch(':id')
  @ApiHeader(IF_MATCH_HEADER)
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateCustomerDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.sales.updateCustomer(farm, id, dto, parseIfMatch(ifMatch));
  }
}

/** Owner analysis over sales (replaces AppSheet's "Total: INR"). */
@ApiTags('reports')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('sales:read')
@Controller('reports')
export class SalesReportsController {
  constructor(private readonly sales: SalesService) {}

  /** Rupees and kilograms by crop, month or customer. */
  @Get('sales')
  report(@CurrentFarm() farm: FarmContext, @Query() q: SaleReportQueryDto) {
    return this.sales.report(farm, q);
  }

  /** Each crop's price per kg by calendar month (all time) and the months that paid best. */
  @Get('sale-prices')
  prices(@CurrentFarm() farm: FarmContext) {
    return this.sales.prices(farm);
  }
}
