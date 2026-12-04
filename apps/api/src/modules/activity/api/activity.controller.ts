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
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/problem/problem.dto';
import { CurrentPrincipal } from '../../../identity/api/current-principal.decorator';
import { CurrentUserService } from '../../../identity/application/current-user.service';
import type { AuthPrincipal } from '../../../identity/domain/auth-principal';
import { ActivityService } from '../application/activity.service';
import { ActivityListResponseDto } from './activity.dto';

const UUID_PIPE = new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY });

@ApiTags('Activity')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/households/:householdId/activity')
export class ActivityController {
  constructor(
    @Inject(ActivityService) private readonly activity: ActivityService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listActivity', summary: 'List household activity feed' })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiQuery({ name: 'after', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'event_type', required: false, type: String })
  @ApiOkResponse({ type: ActivityListResponseDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async listActivity(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
    @Query('event_type') eventType?: string,
  ): Promise<ActivityListResponseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.activity.listActivity(current.user.id, householdId, {
      ...(after !== undefined ? { after } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(eventType !== undefined ? { event_type: eventType } : {}),
    });
  }
}
