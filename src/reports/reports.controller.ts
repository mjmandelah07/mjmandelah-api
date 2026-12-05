import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/auth-user';
import { REPORT_READERS, Roles } from '../common/roles';
import { AnalyticsQueryDto, ReportQueryDto, ReportsService } from './reports.service';

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Roles(...REPORT_READERS)
  @Get('analytics')
  analytics(@Query() query: AnalyticsQueryDto) {
    return this.reports.analytics(query);
  }

  @Roles(...REPORT_READERS)
  @Get('overview')
  overview(@CurrentUser() actor: AuthUser, @Query() query: ReportQueryDto) {
    return this.reports.overview(query, actor.role);
  }

  @Get('me')
  mine(@CurrentUser() actor: AuthUser) {
    return this.reports.mine(actor);
  }
}
