import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { REPORT_READERS, Roles } from '../common/roles';
import { ActivityQueryDto, AuditService } from './audit.service';

@ApiTags('activity')
@ApiBearerAuth()
@Roles(...REPORT_READERS)
@Controller('activity')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@Query() query: ActivityQueryDto) {
    return this.audit.list(query);
  }
}
