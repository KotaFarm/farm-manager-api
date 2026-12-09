import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { FARM_HEADER } from '../../common/http/farm-header';
import { ShowHiddenDto, showHidden } from '../../common/utils/show-hidden.dto';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { UploadsService } from '../uploads/uploads.service';
import {
  CreateAssetDto,
  CreateDocumentDto,
  DocumentUploadDto,
  UpdateAssetDto,
  UpdateDocumentDto,
  ZonePlantsQueryDto,
} from './dto/farm-definition.dto';
import { FarmDefinitionService } from './farm-definition.service';

/** Infrastructure: tubewells, tanks, irrigation systems, shade nets… Everyone on the farm reads; Owners edit. */
@ApiTags('farm-assets')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('farm-assets')
export class FarmAssetsController {
  constructor(private readonly svc: FarmDefinitionService) {}

  /** Infrastructure and document kinds with their labels. */
  @Get('kinds')
  kinds() {
    return this.svc.kinds();
  }

  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: ShowHiddenDto) {
    return this.svc.listAssets(farm.farmId, showHidden(q));
  }

  @Post()
  @Can('setup:write')
  @MembersOnly()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateAssetDto) {
    return this.svc.createAsset(farm.farmId, dto);
  }

  @Patch(':id')
  @Can('setup:write')
  @MembersOnly()
  update(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: UpdateAssetDto) {
    return this.svc.updateAsset(farm.farmId, id, dto);
  }
}

/**
 * What was planted in each zone, one row per species with plain facts
 * (Hindi and English name, layer, height, growth, uses). Read only for now:
 * rows are added with SQL, like soil tests.
 */
@ApiTags('zone-plants')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('zone-plants')
export class ZonePlantsController {
  constructor(private readonly svc: FarmDefinitionService) {}

  @Get()
  @Can('field:read')
  list(@CurrentFarm() farm: FarmContext, @Query() q: ZonePlantsQueryDto) {
    return this.svc.listPlants(farm.farmId, q.zoneId);
  }
}

/** The farm's papers (land records, leases, certificates…). Owners only, read and write. */
@ApiTags('farm-documents')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('setup:write')
@MembersOnly()
@Controller('farm-documents')
export class FarmDocumentsController {
  constructor(
    private readonly svc: FarmDefinitionService,
    private readonly uploads: UploadsService,
  ) {}

  /** A signed URL to upload one document file (PDF or photo); then POST /farm-documents with its publicUrl. */
  @Post('upload')
  @HttpCode(200)
  upload(@CurrentFarm() farm: FarmContext, @Body() dto: DocumentUploadDto) {
    return this.uploads.createDocumentUpload(farm.farmId, dto.contentType);
  }

  /** Every document; `url` is a signed link that opens the file. */
  @Get()
  list(@CurrentFarm() farm: FarmContext) {
    return this.svc.listDocuments(farm.farmId);
  }

  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateDocumentDto) {
    const userId = farm.principal.kind === 'member' ? farm.principal.userId : undefined;
    return this.svc.createDocument(farm.farmId, userId, dto);
  }

  @Patch(':id')
  update(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: UpdateDocumentDto) {
    return this.svc.updateDocument(farm.farmId, id, dto);
  }

  /** Delete the document and its file (204). */
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    await this.svc.deleteDocument(farm.farmId, id);
  }
}
