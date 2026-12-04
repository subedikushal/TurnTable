import { Controller, Get, HttpStatus, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/problem/problem.dto';
import { CurrentPrincipal } from '../../../identity/api/current-principal.decorator';
import { CurrentUserService } from '../../../identity/application/current-user.service';
import type { AuthPrincipal } from '../../../identity/domain/auth-principal';
import { AnalyticsService } from '../application/analytics.service';
import {
  AnalyticsOverviewDto,
  ExpenseAnalyticsDto,
  ResponsibilityAnalyticsDto,
} from './analytics.dto';

const UUID_PIPE = new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY });

@ApiTags('Analytics')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/households/:householdId/analytics')
export class AnalyticsController {
  constructor(
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Get('overview')
  @ApiOperation({
    operationId: 'getAnalyticsOverview',
    summary: 'Get deterministic household overview analytics',
  })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiQuery({ name: 'bucket', required: false, enum: ['auto', 'day', 'week', 'month'] })
  @ApiOkResponse({ type: AnalyticsOverviewDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async getOverview(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('bucket') bucket?: string,
  ): Promise<AnalyticsOverviewDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.analytics.getOverview(current.user.id, householdId, {
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(bucket !== undefined ? { bucket } : {}),
    });
  }

  @Get('expenses')
  @ApiOperation({
    operationId: 'getExpenseAnalytics',
    summary: 'Get household expense trends, categories, and member financials',
  })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiQuery({ name: 'bucket', required: false, enum: ['auto', 'day', 'week', 'month'] })
  @ApiOkResponse({ type: ExpenseAnalyticsDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async getExpenseAnalytics(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('bucket') bucket?: string,
  ): Promise<ExpenseAnalyticsDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.analytics.getExpenseAnalytics(current.user.id, householdId, {
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(bucket !== undefined ? { bucket } : {}),
    });
  }

  @Get('responsibilities')
  @ApiOperation({
    operationId: 'getResponsibilityAnalytics',
    summary: 'Get household responsibility contributions, completion status, and balance score',
  })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiQuery({ name: 'bucket', required: false, enum: ['auto', 'day', 'week', 'month'] })
  @ApiQuery({ name: 'task_id', required: false, type: String })
  @ApiOkResponse({ type: ResponsibilityAnalyticsDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async getResponsibilityAnalytics(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('bucket') bucket?: string,
    @Query('task_id') taskId?: string,
  ): Promise<ResponsibilityAnalyticsDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.analytics.getResponsibilityAnalytics(current.user.id, householdId, {
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(bucket !== undefined ? { bucket } : {}),
      ...(taskId !== undefined ? { task_id: taskId } : {}),
    });
  }
}
