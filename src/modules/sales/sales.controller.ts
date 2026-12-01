import { Body, Controller, Delete, Get, Param, ParseBoolPipe, Patch, Post, Query, UseGuards, DefaultValuePipe } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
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

const FARM_HEADER = {
  name: 'X-Farm-Id',
  required: false,
  description: 'Members: farm this request is for (defaults to your primary farm).',
};

/** Sales. Money: Admins and Managers only. */
@ApiTags('sales')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Roles('admin', 'supervisor')
@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateSaleDto) {
    return this.sales.create(farm, dto);
  }

  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: SaleQueryDto) {
    return this.sales.list(farm, q);
  }

  @Patch(':id')
  update(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: UpdateSaleDto) {
    return this.sales.update(farm, id, dto);
  }

  @Delete(':id')
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.sales.remove(farm, id);
  }
}

/** Buyers. Admins and Managers only. */
@ApiTags('sales')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Roles('admin', 'supervisor')
@Controller('customers')
export class CustomersController {
  constructor(private readonly sales: SalesService) {}

  /** Active customers, A–Z. `all=true` includes turned-off ones. */
  @Get()
  @ApiQuery({ name: 'all', required: false, type: Boolean })
  list(@CurrentFarm() farm: FarmContext, @Query('all', new DefaultValuePipe(false), ParseBoolPipe) all: boolean) {
    return this.sales.listCustomers(farm, all);
  }

  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateCustomerDto) {
    return this.sales.createCustomer(farm, dto);
  }

  @Patch(':id')
  update(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: UpdateCustomerDto) {
    return this.sales.updateCustomer(farm, id, dto);
  }
}

/** Owner analysis over sales (replaces AppSheet's "Total: INR"). */
@ApiTags('reports')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Roles('admin', 'supervisor')
@Controller('reports')
export class SalesReportsController {
  constructor(private readonly sales: SalesService) {}

  /** Rupees and kilograms by crop, month or customer. */
  @Get('sales')
  report(@CurrentFarm() farm: FarmContext, @Query() q: SaleReportQueryDto) {
    return this.sales.report(farm, q);
  }
}
