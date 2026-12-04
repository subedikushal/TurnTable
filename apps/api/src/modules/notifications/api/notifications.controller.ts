import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/problem/problem.dto';
import { CurrentPrincipal } from '../../../identity/api/current-principal.decorator';
import { CurrentUserService } from '../../../identity/application/current-user.service';
import type { AuthPrincipal } from '../../../identity/domain/auth-principal';
import { NotificationsService } from '../application/notifications.service';
import {
  NotificationPreferencesDto,
  UpdateNotificationPreferencesRequestDto,
} from './notifications.dto';

const UUID_PIPE = new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY });

@ApiTags('Me')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/households/:householdId/notification-preferences')
export class NotificationsController {
  constructor(
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'getNotificationPreferences',
    summary: 'Get notification preferences for the current household membership',
  })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: NotificationPreferencesDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async getPreferences(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
  ): Promise<NotificationPreferencesDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.notifications.getPreferences(current.user.id, householdId);
  }

  @Patch()
  @ApiOperation({
    operationId: 'updateNotificationPreferences',
    summary: 'Update notification preferences for the current household membership',
  })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiBody({ type: UpdateNotificationPreferencesRequestDto })
  @ApiOkResponse({ type: NotificationPreferencesDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async updatePreferences(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Body() body: UpdateNotificationPreferencesRequestDto,
  ): Promise<NotificationPreferencesDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.notifications.updatePreferences(current.user.id, householdId, body);
  }
}
