import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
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
import { ResponsibilitiesService } from '../application/responsibilities.service';
import {
  AwayPeriodDto,
  CreateAwayPeriodRequestDto,
  CreateTaskRequestDto,
  SkipOccurrenceRequestDto,
  TaskDto,
  TaskOccurrenceDto,
  UpdateTaskRequestDto,
} from './responsibilities.dto';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  required: true,
  schema: { type: 'string', minLength: 8, maxLength: 200 },
} as const;

const UUID_PIPE = new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY });

@ApiTags('Tasks')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/households/:householdId')
export class HouseholdResponsibilitiesController {
  constructor(
    @Inject(ResponsibilitiesService) private readonly responsibilities: ResponsibilitiesService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Post('tasks')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'createTask', summary: 'Create a recurring or one-off task' })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiBody({ type: CreateTaskRequestDto })
  @ApiOkResponse({ type: TaskDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async createTask(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: CreateTaskRequestDto,
  ): Promise<TaskDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.createTask(
      current.user.id,
      householdId,
      idempotencyKey ?? '',
      body,
    );
  }

  @Get('tasks')
  @ApiOperation({ operationId: 'listTasks', summary: 'List household tasks' })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiQuery({ name: 'status', required: false, enum: ['ACTIVE', 'ARCHIVED', 'ALL'] })
  @ApiOkResponse({ type: [TaskDto] })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async listTasks(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Query('status') status?: string,
  ): Promise<TaskDto[]> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.listTasks(current.user.id, householdId, status);
  }

  @Get('task-occurrences')
  @ApiOperation({
    operationId: 'listTaskOccurrences',
    summary: 'List materialized task occurrences in a local date range',
  })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiQuery({ name: 'assignee_member_id', required: false, type: String })
  @ApiQuery({ name: 'task_id', required: false, type: String })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['SCHEDULED', 'COMPLETED', 'SKIPPED', 'CANCELED'],
  })
  @ApiOkResponse({ type: [TaskOccurrenceDto] })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async listTaskOccurrences(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('assignee_member_id') assigneeMemberId?: string,
    @Query('task_id') taskId?: string,
    @Query('status') status?: string,
  ): Promise<TaskOccurrenceDto[]> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.listTaskOccurrences(current.user.id, householdId, {
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(assigneeMemberId !== undefined ? { assignee_member_id: assigneeMemberId } : {}),
      ...(taskId !== undefined ? { task_id: taskId } : {}),
      ...(status !== undefined ? { status } : {}),
    });
  }

  @Get('away-periods')
  @ApiOperation({ operationId: 'listAwayPeriods', summary: 'List household away periods' })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: [AwayPeriodDto] })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async listAwayPeriods(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
  ): Promise<AwayPeriodDto[]> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.listAwayPeriods(current.user.id, householdId);
  }

  @Post('away-periods')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'createAwayPeriod', summary: 'Create a member away period' })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiBody({ type: CreateAwayPeriodRequestDto })
  @ApiOkResponse({ type: AwayPeriodDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async createAwayPeriod(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: CreateAwayPeriodRequestDto,
  ): Promise<AwayPeriodDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.createAwayPeriod(
      current.user.id,
      householdId,
      idempotencyKey ?? '',
      body,
    );
  }
}

@ApiTags('Tasks')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/tasks')
export class TasksController {
  constructor(
    @Inject(ResponsibilitiesService) private readonly responsibilities: ResponsibilitiesService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Get(':taskId')
  @ApiOperation({ operationId: 'getTask', summary: 'Get task detail' })
  @ApiParam({ name: 'taskId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: TaskDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  async getTask(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('taskId', UUID_PIPE) taskId: string,
  ): Promise<TaskDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.getTask(current.user.id, taskId);
  }

  @Patch(':taskId')
  @ApiOperation({ operationId: 'updateTask', summary: 'Update a task definition' })
  @ApiParam({ name: 'taskId', type: String, format: 'uuid' })
  @ApiBody({ type: UpdateTaskRequestDto })
  @ApiOkResponse({ type: TaskDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async updateTask(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('taskId', UUID_PIPE) taskId: string,
    @Body() body: UpdateTaskRequestDto,
  ): Promise<TaskDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.updateTask(current.user.id, taskId, body);
  }

  @Delete(':taskId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'archiveTask', summary: 'Archive a task without erasing history' })
  @ApiParam({ name: 'taskId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({ type: TaskDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  async archiveTask(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('taskId', UUID_PIPE) taskId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<TaskDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.archiveTask(current.user.id, taskId, idempotencyKey ?? '');
  }
}

@ApiTags('Tasks')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/task-occurrences')
export class TaskOccurrencesController {
  constructor(
    @Inject(ResponsibilitiesService) private readonly responsibilities: ResponsibilitiesService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Post(':occurrenceId/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'completeOccurrence', summary: 'Mark a task occurrence completed' })
  @ApiParam({ name: 'occurrenceId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({ type: TaskOccurrenceDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  async completeOccurrence(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('occurrenceId', UUID_PIPE) occurrenceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<TaskOccurrenceDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.completeOccurrence(
      current.user.id,
      occurrenceId,
      idempotencyKey ?? '',
    );
  }

  @Post(':occurrenceId/reopen')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'reopenOccurrence', summary: 'Reopen a completed task occurrence' })
  @ApiParam({ name: 'occurrenceId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({ type: TaskOccurrenceDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  async reopenOccurrence(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('occurrenceId', UUID_PIPE) occurrenceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<TaskOccurrenceDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.reopenOccurrence(
      current.user.id,
      occurrenceId,
      idempotencyKey ?? '',
    );
  }

  @Post(':occurrenceId/skip')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'skipOccurrence', summary: 'Skip a scheduled task occurrence' })
  @ApiParam({ name: 'occurrenceId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiBody({ type: SkipOccurrenceRequestDto, required: false })
  @ApiOkResponse({ type: TaskOccurrenceDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  async skipOccurrence(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('occurrenceId', UUID_PIPE) occurrenceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body?: SkipOccurrenceRequestDto,
  ): Promise<TaskOccurrenceDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.skipOccurrence(
      current.user.id,
      occurrenceId,
      idempotencyKey ?? '',
      body ?? {},
    );
  }
}

@ApiTags('Tasks')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/away-periods')
export class AwayPeriodsController {
  constructor(
    @Inject(ResponsibilitiesService) private readonly responsibilities: ResponsibilitiesService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Delete(':awayPeriodId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'deleteAwayPeriod', summary: 'Delete an away period' })
  @ApiParam({ name: 'awayPeriodId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({ type: AwayPeriodDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  async deleteAwayPeriod(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('awayPeriodId', UUID_PIPE) awayPeriodId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<AwayPeriodDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.responsibilities.deleteAwayPeriod(
      current.user.id,
      awayPeriodId,
      idempotencyKey ?? '',
    );
  }
}
