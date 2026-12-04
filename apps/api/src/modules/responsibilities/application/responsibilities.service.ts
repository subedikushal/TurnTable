import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { HouseholdAuthorizationService } from '../../households/application/household-authorization.service';
import type {
  AwayPeriodDto,
  CreateAwayPeriodRequestDto,
  CreateTaskRequestDto,
  SkipOccurrenceRequestDto,
  TaskDto,
  TaskOccurrenceDto,
  UpdateTaskRequestDto,
} from '../api/responsibilities.dto';
import {
  addDaysToLocalDate,
  dateOnlyToLocalDateString,
  expandRecurrenceLocalDates,
  formatDateInTimeZone,
  formatTimeColumn,
  localDateStringToDateOnly,
  parseLocalDate,
  parseRRule,
  parseTimeColumn,
  planOccurrenceAssignments,
  type AwayWindow,
} from '../domain/recurrence';

const HORIZON_DAYS = 60;

const taskInclude = {
  rotationMembers: { orderBy: { position: 'asc' as const } },
} satisfies Prisma.TaskInclude;

type TaskRecord = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

const occurrenceInclude = {
  task: { select: { title: true, dueMode: true } },
} satisfies Prisma.TaskOccurrenceInclude;

type OccurrenceRecord = Prisma.TaskOccurrenceGetPayload<{ include: typeof occurrenceInclude }>;

@Injectable()
export class ResponsibilitiesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(HouseholdAuthorizationService)
    private readonly authorization: HouseholdAuthorizationService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async createTask(
    actorUserId: string,
    householdId: string,
    idempotencyKey: string,
    request: CreateTaskRequestDto,
  ): Promise<TaskDto> {
    this.idempotency.assertKey(idempotencyKey);
    const normalizedRule = request.recurrence_rule?.trim() || null;
    if (normalizedRule) parseRRule(normalizedRule);
    parseLocalDate(request.start_local_date);

    const normalizedOffsets = [...new Set(request.reminder_offsets_minutes ?? [])].sort(
      (a, b) => a - b,
    );
    const logicalRequest = {
      household_id: householdId,
      title: request.title.trim(),
      description: request.description?.trim() || null,
      recurrence_rule: normalizedRule,
      start_local_date: request.start_local_date,
      timezone: request.timezone,
      due_mode: request.due_mode,
      due_local_time: request.due_mode === 'TIME' ? (request.due_local_time ?? null) : null,
      assignment_strategy: request.assignment_strategy,
      fixed_assignee_member_id:
        request.assignment_strategy === 'FIXED' ? (request.fixed_assignee_member_id ?? null) : null,
      rotation_member_ids:
        request.assignment_strategy === 'ROUND_ROBIN' ? (request.rotation_member_ids ?? []) : [],
      reminder_offsets_minutes: normalizedOffsets,
    };

    this.validateTaskShape(logicalRequest);

    const result = await this.idempotency.execute<TaskDto>({
      actorUserId,
      operationScope: 'tasks.create',
      idempotencyKey,
      logicalRequest,
      work: async (transaction) => {
        await this.lockHousehold(transaction, householdId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          householdId,
          transaction,
        );
        await this.validateTaskMembers(transaction, householdId, logicalRequest);

        const task = await transaction.task.create({
          data: {
            householdId,
            createdByMemberId: actor.membershipId,
            title: logicalRequest.title,
            description: logicalRequest.description,
            recurrenceRule: logicalRequest.recurrence_rule,
            startLocalDate: localDateStringToDateOnly(logicalRequest.start_local_date),
            timezone: logicalRequest.timezone,
            dueMode: logicalRequest.due_mode,
            dueLocalTime:
              logicalRequest.due_mode === 'TIME' && logicalRequest.due_local_time
                ? parseTimeColumn(logicalRequest.due_local_time)
                : null,
            assignmentStrategy: logicalRequest.assignment_strategy,
            fixedAssigneeMemberId: logicalRequest.fixed_assignee_member_id,
            reminderOffsetsMinutes: logicalRequest.reminder_offsets_minutes,
            weight: 1,
          },
          include: taskInclude,
        });

        if (logicalRequest.assignment_strategy === 'ROUND_ROBIN') {
          await transaction.taskRotationMember.createMany({
            data: logicalRequest.rotation_member_ids.map((memberId, index) => ({
              taskId: task.id,
              memberId,
              position: index,
            })),
          });
        }

        const hydratedTask = await transaction.task.findUniqueOrThrow({
          where: { id: task.id },
          include: taskInclude,
        });

        await this.regenerateFutureUntouchedOccurrences(transaction, hydratedTask, new Date());

        await transaction.activityEvent.create({
          data: {
            householdId,
            actorMemberId: actor.membershipId,
            eventType: 'TASK_CREATED',
            entityType: 'TASK',
            entityId: task.id,
            metadata: { title: task.title, assignment_strategy: task.assignmentStrategy },
          },
        });

        return { status: 200, body: this.mapTask(hydratedTask) };
      },
    });
    return result.body;
  }

  async listTasks(
    actorUserId: string,
    householdId: string,
    statusFilter?: string,
  ): Promise<TaskDto[]> {
    await this.authorization.requireActiveMembership(actorUserId, householdId);
    const statusWhere =
      statusFilter === 'ALL'
        ? undefined
        : statusFilter === 'ARCHIVED'
          ? ('ARCHIVED' as const)
          : ('ACTIVE' as const);

    const tasks = await this.prisma.task.findMany({
      where: {
        householdId,
        ...(statusWhere ? { status: statusWhere } : {}),
      },
      include: taskInclude,
      orderBy: [{ status: 'asc' }, { title: 'asc' }, { id: 'asc' }],
    });
    return tasks.map((task) => this.mapTask(task));
  }

  async getTask(actorUserId: string, taskId: string): Promise<TaskDto> {
    const task = await this.prisma.task.findFirst({
      where: {
        id: taskId,
        household: { memberships: { some: { userId: actorUserId, status: 'ACTIVE' } } },
      },
      include: taskInclude,
    });
    if (!task) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Task not found' });
    }
    return this.mapTask(task);
  }

  async updateTask(
    actorUserId: string,
    taskId: string,
    request: UpdateTaskRequestDto,
  ): Promise<TaskDto> {
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.task.findFirst({
        where: {
          id: taskId,
          household: { memberships: { some: { userId: actorUserId, status: 'ACTIVE' } } },
        },
        include: taskInclude,
      });
      if (!existing) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Task not found' });
      }
      await this.lockHousehold(transaction, existing.householdId);
      const actor = await this.authorization.requireActiveMembership(
        actorUserId,
        existing.householdId,
        transaction,
      );
      if (actor.role !== 'OWNER' && existing.createdByMemberId !== actor.membershipId) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Only the task creator or household owner may edit this task',
        });
      }
      if (existing.status !== 'ACTIVE') {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Archived tasks cannot be edited',
        });
      }
      if (existing.version !== request.expected_version) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Task version does not match expected_version',
        });
      }

      const nextDueMode = request.due_mode ?? existing.dueMode;
      const nextDueTime =
        nextDueMode === 'ALL_DAY'
          ? null
          : request.due_local_time !== undefined
            ? request.due_local_time
            : formatTimeColumn(existing.dueLocalTime);
      const nextStrategy = request.assignment_strategy ?? existing.assignmentStrategy;
      const nextFixed =
        nextStrategy === 'FIXED'
          ? request.fixed_assignee_member_id !== undefined
            ? request.fixed_assignee_member_id
            : existing.fixedAssigneeMemberId
          : null;
      const nextRotation =
        nextStrategy === 'ROUND_ROBIN'
          ? request.rotation_member_ids !== undefined
            ? request.rotation_member_ids
            : existing.rotationMembers.map((rm) => rm.memberId)
          : [];
      const nextRule =
        request.recurrence_rule !== undefined
          ? request.recurrence_rule?.trim() || null
          : existing.recurrenceRule;
      if (nextRule) parseRRule(nextRule);

      const nextStartDate =
        request.start_local_date ?? dateOnlyToLocalDateString(existing.startLocalDate);
      parseLocalDate(nextStartDate);

      const nextTimezone = request.timezone ?? existing.timezone;
      const nextOffsets =
        request.reminder_offsets_minutes !== undefined
          ? [...new Set(request.reminder_offsets_minutes)].sort((a, b) => a - b)
          : existing.reminderOffsetsMinutes;

      const shape = {
        due_mode: nextDueMode,
        due_local_time: nextDueTime,
        assignment_strategy: nextStrategy,
        fixed_assignee_member_id: nextFixed,
        rotation_member_ids: nextRotation,
      };
      this.validateTaskShape(shape);
      await this.validateTaskMembers(transaction, existing.householdId, shape);

      const scheduleChanged =
        nextRule !== existing.recurrenceRule ||
        nextStartDate !== dateOnlyToLocalDateString(existing.startLocalDate) ||
        nextTimezone !== existing.timezone ||
        nextDueMode !== existing.dueMode ||
        nextDueTime !== formatTimeColumn(existing.dueLocalTime) ||
        nextStrategy !== existing.assignmentStrategy ||
        nextFixed !== existing.fixedAssigneeMemberId ||
        JSON.stringify(nextRotation) !==
          JSON.stringify(existing.rotationMembers.map((rm) => rm.memberId));

      await transaction.task.update({
        where: { id: existing.id },
        data: {
          ...(request.title !== undefined ? { title: request.title.trim() } : {}),
          ...(request.description !== undefined
            ? { description: request.description?.trim() || null }
            : {}),
          recurrenceRule: nextRule,
          startLocalDate: localDateStringToDateOnly(nextStartDate),
          timezone: nextTimezone,
          dueMode: nextDueMode,
          dueLocalTime: nextDueMode === 'TIME' && nextDueTime ? parseTimeColumn(nextDueTime) : null,
          assignmentStrategy: nextStrategy,
          fixedAssigneeMemberId: nextFixed,
          reminderOffsetsMinutes: nextOffsets,
          version: { increment: 1 },
        },
      });

      if (scheduleChanged) {
        await transaction.taskRotationMember.deleteMany({ where: { taskId: existing.id } });
        if (nextStrategy === 'ROUND_ROBIN' && nextRotation.length > 0) {
          await transaction.taskRotationMember.createMany({
            data: nextRotation.map((memberId, index) => ({
              taskId: existing.id,
              memberId,
              position: index,
            })),
          });
        }
      }

      const updated = await transaction.task.findUniqueOrThrow({
        where: { id: existing.id },
        include: taskInclude,
      });

      let preservedModifiedCount = 0;
      if (scheduleChanged) {
        const regen = await this.regenerateFutureUntouchedOccurrences(
          transaction,
          updated,
          new Date(),
        );
        preservedModifiedCount = regen.preservedModifiedCount;
      }

      await transaction.activityEvent.create({
        data: {
          householdId: existing.householdId,
          actorMemberId: actor.membershipId,
          eventType: 'TASK_UPDATED',
          entityType: 'TASK',
          entityId: existing.id,
          metadata: { title: updated.title, schedule_changed: scheduleChanged },
        },
      });

      return {
        ...this.mapTask(updated),
        ...(scheduleChanged ? { preserved_modified_count: preservedModifiedCount } : {}),
      };
    });
  }

  async archiveTask(actorUserId: string, taskId: string, idempotencyKey: string): Promise<TaskDto> {
    this.idempotency.assertKey(idempotencyKey);
    const result = await this.idempotency.execute<TaskDto>({
      actorUserId,
      operationScope: 'tasks.archive',
      idempotencyKey,
      logicalRequest: { task_id: taskId },
      work: async (transaction) => {
        const existing = await transaction.task.findFirst({
          where: {
            id: taskId,
            household: { memberships: { some: { userId: actorUserId, status: 'ACTIVE' } } },
          },
          include: taskInclude,
        });
        if (!existing) {
          throw new NotFoundException({ code: 'NOT_FOUND', message: 'Task not found' });
        }
        await this.lockHousehold(transaction, existing.householdId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          existing.householdId,
          transaction,
        );
        if (actor.role !== 'OWNER' && existing.createdByMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the task creator or household owner may archive this task',
          });
        }
        if (existing.status === 'ARCHIVED') {
          return { status: 200, body: this.mapTask(existing) };
        }

        const now = new Date();
        const archived = await transaction.task.update({
          where: { id: existing.id },
          data: { status: 'ARCHIVED', version: { increment: 1 } },
          include: taskInclude,
        });

        const futureOccurrences = await transaction.taskOccurrence.findMany({
          where: {
            taskId: existing.id,
            status: 'SCHEDULED',
            dueAt: { gt: now },
          },
          select: { id: true },
        });
        const canceledIds = futureOccurrences.map((occ) => occ.id);
        if (canceledIds.length > 0) {
          await transaction.taskOccurrence.updateMany({
            where: { id: { in: canceledIds } },
            data: { status: 'CANCELED', version: { increment: 1 } },
          });
          await transaction.swapRequest.updateMany({
            where: {
              status: 'PENDING',
              OR: [
                { sourceOccurrenceId: { in: canceledIds } },
                { targetOccurrenceId: { in: canceledIds } },
              ],
            },
            data: { status: 'EXPIRED', decidedAt: now, version: { increment: 1 } },
          });
        }

        await transaction.activityEvent.create({
          data: {
            householdId: existing.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'TASK_ARCHIVED',
            entityType: 'TASK',
            entityId: existing.id,
            metadata: { title: existing.title, canceled_occurrences: canceledIds.length },
          },
        });

        return { status: 200, body: this.mapTask(archived) };
      },
    });
    return result.body;
  }

  async listTaskOccurrences(
    actorUserId: string,
    householdId: string,
    query: {
      from?: string;
      to?: string;
      assignee_member_id?: string;
      task_id?: string;
      status?: string;
    },
  ): Promise<TaskOccurrenceDto[]> {
    await this.authorization.requireActiveMembership(actorUserId, householdId);
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId } });
    const now = new Date();
    const todayLocal = formatDateInTimeZone(now, household.timezone);
    const fromDate = query.from
      ? (parseLocalDate(query.from), query.from)
      : addDaysToLocalDate(todayLocal, -7);
    const toDate = query.to
      ? (parseLocalDate(query.to), query.to)
      : addDaysToLocalDate(todayLocal, 30);

    if (fromDate > toDate) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'from date must not be after to date',
        errors: [{ field: 'from', reason: 'invalid_date_range' }],
      });
    }

    const validStatuses = ['SCHEDULED', 'COMPLETED', 'SKIPPED', 'CANCELED'] as const;
    let statusFilter: (typeof validStatuses)[number] | undefined;
    if (query.status) {
      if (!validStatuses.includes(query.status as (typeof validStatuses)[number])) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'Invalid occurrence status filter',
          errors: [{ field: 'status', reason: 'invalid_status' }],
        });
      }
      statusFilter = query.status as (typeof validStatuses)[number];
    }

    const occurrences = await this.prisma.taskOccurrence.findMany({
      where: {
        householdId,
        localDate: {
          gte: localDateStringToDateOnly(fromDate),
          lte: localDateStringToDateOnly(toDate),
        },
        ...(query.assignee_member_id ? { currentAssigneeMemberId: query.assignee_member_id } : {}),
        ...(query.task_id ? { taskId: query.task_id } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      include: occurrenceInclude,
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    });

    return occurrences.map((occ) => this.mapOccurrence(occ, now));
  }

  async completeOccurrence(
    actorUserId: string,
    occurrenceId: string,
    idempotencyKey: string,
  ): Promise<TaskOccurrenceDto> {
    this.idempotency.assertKey(idempotencyKey);
    const result = await this.idempotency.execute<TaskOccurrenceDto>({
      actorUserId,
      operationScope: 'task-occurrences.complete',
      idempotencyKey,
      logicalRequest: { occurrence_id: occurrenceId },
      work: async (transaction) => {
        const occ = await this.findScopedOccurrenceForUpdate(
          transaction,
          actorUserId,
          occurrenceId,
        );
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          occ.householdId,
          transaction,
        );
        if (actor.role !== 'OWNER' && occ.currentAssigneeMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the current assignee or household owner may complete this occurrence',
          });
        }
        if (occ.status !== 'SCHEDULED') {
          throw new ConflictException({
            code: 'OCCURRENCE_NOT_ACTIONABLE',
            message: 'Only scheduled occurrences can be completed',
          });
        }
        const now = new Date();
        const updated = await transaction.taskOccurrence.update({
          where: { id: occ.id },
          data: {
            status: 'COMPLETED',
            completedByMemberId: actor.membershipId,
            completedAt: now,
            version: { increment: 1 },
          },
          include: occurrenceInclude,
        });

        await transaction.swapRequest.updateMany({
          where: {
            status: 'PENDING',
            OR: [{ sourceOccurrenceId: occ.id }, { targetOccurrenceId: occ.id }],
          },
          data: { status: 'EXPIRED', decidedAt: now, version: { increment: 1 } },
        });

        await transaction.activityEvent.create({
          data: {
            householdId: occ.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'TASK_OCCURRENCE_COMPLETED',
            entityType: 'TASK_OCCURRENCE',
            entityId: occ.id,
            metadata: {
              task_id: occ.taskId,
              task_title: updated.task.title,
              on_time: now.getTime() <= occ.dueAt.getTime(),
            },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId: occ.householdId,
            eventType: 'TASK_OCCURRENCE_COMPLETED',
            aggregateType: 'TASK_OCCURRENCE',
            aggregateId: occ.id,
            payload: {
              household_id: occ.householdId,
              occurrence_id: occ.id,
              completed_by_member_id: actor.membershipId,
            },
          },
        });

        return { status: 200, body: this.mapOccurrence(updated, now) };
      },
    });
    return result.body;
  }

  async reopenOccurrence(
    actorUserId: string,
    occurrenceId: string,
    idempotencyKey: string,
  ): Promise<TaskOccurrenceDto> {
    this.idempotency.assertKey(idempotencyKey);
    const result = await this.idempotency.execute<TaskOccurrenceDto>({
      actorUserId,
      operationScope: 'task-occurrences.reopen',
      idempotencyKey,
      logicalRequest: { occurrence_id: occurrenceId },
      work: async (transaction) => {
        const occ = await this.findScopedOccurrenceForUpdate(
          transaction,
          actorUserId,
          occurrenceId,
        );
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          occ.householdId,
          transaction,
        );
        if (actor.role !== 'OWNER' && occ.completedByMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the completer or household owner may reopen this occurrence',
          });
        }
        if (occ.status !== 'COMPLETED') {
          throw new ConflictException({
            code: 'OCCURRENCE_NOT_ACTIONABLE',
            message: 'Only completed occurrences can be reopened',
          });
        }
        const now = new Date();
        const updated = await transaction.taskOccurrence.update({
          where: { id: occ.id },
          data: {
            status: 'SCHEDULED',
            completedByMemberId: null,
            completedAt: null,
            version: { increment: 1 },
          },
          include: occurrenceInclude,
        });
        await transaction.activityEvent.create({
          data: {
            householdId: occ.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'TASK_OCCURRENCE_REOPENED',
            entityType: 'TASK_OCCURRENCE',
            entityId: occ.id,
            metadata: { task_id: occ.taskId, task_title: updated.task.title },
          },
        });
        return { status: 200, body: this.mapOccurrence(updated, now) };
      },
    });
    return result.body;
  }

  async skipOccurrence(
    actorUserId: string,
    occurrenceId: string,
    idempotencyKey: string,
    body: SkipOccurrenceRequestDto,
  ): Promise<TaskOccurrenceDto> {
    this.idempotency.assertKey(idempotencyKey);
    const reason = body.reason?.trim() || null;
    const result = await this.idempotency.execute<TaskOccurrenceDto>({
      actorUserId,
      operationScope: 'task-occurrences.skip',
      idempotencyKey,
      logicalRequest: { occurrence_id: occurrenceId, reason },
      work: async (transaction) => {
        const occ = await this.findScopedOccurrenceForUpdate(
          transaction,
          actorUserId,
          occurrenceId,
        );
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          occ.householdId,
          transaction,
        );
        if (actor.role !== 'OWNER' && occ.currentAssigneeMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the current assignee or household owner may skip this occurrence',
          });
        }
        if (occ.status !== 'SCHEDULED') {
          throw new ConflictException({
            code: 'OCCURRENCE_NOT_ACTIONABLE',
            message: 'Only scheduled occurrences can be skipped',
          });
        }
        const now = new Date();
        const updated = await transaction.taskOccurrence.update({
          where: { id: occ.id },
          data: {
            status: 'SKIPPED',
            skipReason: reason,
            version: { increment: 1 },
          },
          include: occurrenceInclude,
        });
        await transaction.swapRequest.updateMany({
          where: {
            status: 'PENDING',
            OR: [{ sourceOccurrenceId: occ.id }, { targetOccurrenceId: occ.id }],
          },
          data: { status: 'EXPIRED', decidedAt: now, version: { increment: 1 } },
        });
        await transaction.activityEvent.create({
          data: {
            householdId: occ.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'TASK_OCCURRENCE_SKIPPED',
            entityType: 'TASK_OCCURRENCE',
            entityId: occ.id,
            metadata: { task_id: occ.taskId, task_title: updated.task.title, reason },
          },
        });
        return { status: 200, body: this.mapOccurrence(updated, now) };
      },
    });
    return result.body;
  }

  async listAwayPeriods(actorUserId: string, householdId: string): Promise<AwayPeriodDto[]> {
    await this.authorization.requireActiveMembership(actorUserId, householdId);
    const periods = await this.prisma.awayPeriod.findMany({
      where: { householdId },
      orderBy: [{ startDate: 'asc' }, { endDate: 'asc' }],
    });
    return periods.map((p) => this.mapAwayPeriod(p));
  }

  async createAwayPeriod(
    actorUserId: string,
    householdId: string,
    idempotencyKey: string,
    request: CreateAwayPeriodRequestDto,
  ): Promise<AwayPeriodDto> {
    this.idempotency.assertKey(idempotencyKey);
    parseLocalDate(request.start_date);
    parseLocalDate(request.end_date);
    if (request.end_date < request.start_date) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'end_date must be on or after start_date',
        errors: [{ field: 'end_date', reason: 'date_order' }],
      });
    }

    const logicalRequest = {
      household_id: householdId,
      member_id: request.member_id ?? null,
      start_date: request.start_date,
      end_date: request.end_date,
      reason: request.reason?.trim() || null,
    };

    const result = await this.idempotency.execute<AwayPeriodDto>({
      actorUserId,
      operationScope: 'away-periods.create',
      idempotencyKey,
      logicalRequest,
      work: async (transaction) => {
        await this.lockHousehold(transaction, householdId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          householdId,
          transaction,
        );
        const targetMemberId = request.member_id ?? actor.membershipId;
        if (targetMemberId !== actor.membershipId && actor.role !== 'OWNER') {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the household owner may create away periods for another member',
          });
        }
        const targetMember = await transaction.householdMembership.findFirst({
          where: { id: targetMemberId, householdId, status: 'ACTIVE' },
        });
        if (!targetMember) {
          throw new UnprocessableEntityException({
            code: 'VALIDATION_ERROR',
            message: 'Target member must be an active member of this household',
            errors: [{ field: 'member_id', reason: 'invalid_member' }],
          });
        }

        const period = await transaction.awayPeriod.create({
          data: {
            householdId,
            memberId: targetMemberId,
            startDate: localDateStringToDateOnly(request.start_date),
            endDate: localDateStringToDateOnly(request.end_date),
            reason: logicalRequest.reason,
          },
        });

        const now = new Date();
        await this.regenerateHouseholdActiveTasks(transaction, householdId, now);

        const conflictingModified = await transaction.taskOccurrence.findMany({
          where: {
            householdId,
            currentAssigneeMemberId: targetMemberId,
            isUserModified: true,
            status: 'SCHEDULED',
            dueAt: { gt: now },
            localDate: {
              gte: period.startDate,
              lte: period.endDate,
            },
          },
          select: { id: true },
        });

        await transaction.activityEvent.create({
          data: {
            householdId,
            actorMemberId: actor.membershipId,
            eventType: 'AWAY_PERIOD_CREATED',
            entityType: 'AWAY_PERIOD',
            entityId: period.id,
            metadata: {
              member_id: targetMemberId,
              start_date: request.start_date,
              end_date: request.end_date,
            },
          },
        });

        return {
          status: 200,
          body: {
            ...this.mapAwayPeriod(period),
            conflicting_modified_occurrence_ids: conflictingModified.map((c) => c.id),
          },
        };
      },
    });
    return result.body;
  }

  async deleteAwayPeriod(
    actorUserId: string,
    awayPeriodId: string,
    idempotencyKey: string,
  ): Promise<AwayPeriodDto> {
    this.idempotency.assertKey(idempotencyKey);
    const result = await this.idempotency.execute<AwayPeriodDto>({
      actorUserId,
      operationScope: 'away-periods.delete',
      idempotencyKey,
      logicalRequest: { away_period_id: awayPeriodId },
      work: async (transaction) => {
        const period = await transaction.awayPeriod.findFirst({
          where: {
            id: awayPeriodId,
            household: { memberships: { some: { userId: actorUserId, status: 'ACTIVE' } } },
          },
        });
        if (!period) {
          throw new NotFoundException({ code: 'NOT_FOUND', message: 'Away period not found' });
        }
        await this.lockHousehold(transaction, period.householdId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          period.householdId,
          transaction,
        );
        if (actor.role !== 'OWNER' && period.memberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the away member or household owner may remove this away period',
          });
        }
        const snapshot = this.mapAwayPeriod(period);
        await transaction.awayPeriod.delete({ where: { id: period.id } });
        await this.regenerateHouseholdActiveTasks(transaction, period.householdId, new Date());
        await transaction.activityEvent.create({
          data: {
            householdId: period.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'AWAY_PERIOD_DELETED',
            entityType: 'AWAY_PERIOD',
            entityId: period.id,
            metadata: { member_id: period.memberId },
          },
        });
        return { status: 200, body: snapshot };
      },
    });
    return result.body;
  }

  async handleMemberRemovedInTransaction(
    transaction: Prisma.TransactionClient,
    householdId: string,
    removedMemberId: string,
    now: Date,
  ): Promise<void> {
    // 1. Future user-modified occurrences assigned to removed member become UNASSIGNED
    await transaction.taskOccurrence.updateMany({
      where: {
        householdId,
        currentAssigneeMemberId: removedMemberId,
        status: 'SCHEDULED',
        isUserModified: true,
        dueAt: { gt: now },
      },
      data: {
        currentAssigneeMemberId: null,
        version: { increment: 1 },
      },
    });

    // 2. Expire any pending swap requests involving the removed member
    await transaction.swapRequest.updateMany({
      where: {
        householdId,
        status: 'PENDING',
        OR: [{ requestedByMemberId: removedMemberId }, { targetMemberId: removedMemberId }],
      },
      data: {
        status: 'EXPIRED',
        decidedAt: now,
        version: { increment: 1 },
      },
    });

    // 3. Regenerate future untouched occurrences for all active tasks in this household
    await this.regenerateHouseholdActiveTasks(transaction, householdId, now);
  }

  async regenerateHouseholdActiveTasks(
    transaction: Prisma.TransactionClient,
    householdId: string,
    now: Date,
  ): Promise<void> {
    const activeTasks = await transaction.task.findMany({
      where: { householdId, status: 'ACTIVE' },
      include: taskInclude,
    });
    for (const task of activeTasks) {
      await this.regenerateFutureUntouchedOccurrences(transaction, task, now);
    }
  }

  private async regenerateFutureUntouchedOccurrences(
    transaction: Prisma.TransactionClient,
    task: TaskRecord,
    now: Date,
  ): Promise<{ preservedModifiedCount: number }> {
    const todayInTaskZone = formatDateInTimeZone(now, task.timezone);
    const horizonEnd = addDaysToLocalDate(todayInTaskZone, HORIZON_DAYS);
    const startLocal = dateOnlyToLocalDateString(task.startLocalDate);

    // Fetch existing occurrences for this task
    const existing = await transaction.taskOccurrence.findMany({
      where: { taskId: task.id },
      orderBy: [{ localDate: 'asc' }, { dueAt: 'asc' }],
    });

    // Identify future untouched SCHEDULED occurrences eligible for regeneration
    const removableIds = existing
      .filter((occ) => occ.status === 'SCHEDULED' && !occ.isUserModified && occ.dueAt > now)
      .map((occ) => occ.id);

    const preserved = existing.filter((occ) => !removableIds.includes(occ.id));
    const preservedModifiedCount = preserved.filter(
      (occ) => occ.status === 'SCHEDULED' && occ.isUserModified && occ.dueAt > now,
    ).length;

    if (removableIds.length > 0) {
      await transaction.swapRequest.updateMany({
        where: {
          status: 'PENDING',
          OR: [
            { sourceOccurrenceId: { in: removableIds } },
            { targetOccurrenceId: { in: removableIds } },
          ],
        },
        data: { status: 'EXPIRED', decidedAt: now, version: { increment: 1 } },
      });
      await transaction.taskOccurrence.deleteMany({
        where: { id: { in: removableIds } },
      });
    }

    const activeMembers = await transaction.householdMembership.findMany({
      where: { householdId: task.householdId, status: 'ACTIVE' },
      select: { id: true },
    });
    const activeMemberIds = new Set(activeMembers.map((m) => m.id));

    const awayRecords = await transaction.awayPeriod.findMany({
      where: { householdId: task.householdId },
      select: { memberId: true, startDate: true, endDate: true },
    });
    const awayPeriods: AwayWindow[] = awayRecords.map((a) => ({
      memberId: a.memberId,
      startDate: dateOnlyToLocalDateString(a.startDate),
      endDate: dateOnlyToLocalDateString(a.endDate),
    }));

    const rotationIds = task.rotationMembers.map((rm) => rm.memberId);

    // Compute starting cursor from the most recent preserved occurrence that had a nominal assignee in current rotation
    let initialCursor = 0;
    if (task.assignmentStrategy === 'ROUND_ROBIN' && rotationIds.length > 0) {
      const priorAssigned = preserved
        .filter((occ) => occ.nominalAssigneeMemberId !== null)
        .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
      const lastPrior = priorAssigned[priorAssigned.length - 1];
      if (lastPrior?.nominalAssigneeMemberId) {
        const idx = rotationIds.indexOf(lastPrior.nominalAssigneeMemberId);
        if (idx >= 0) {
          initialCursor = (idx + 1) % rotationIds.length;
        }
      }
    }

    const expandedDates = expandRecurrenceLocalDates(startLocal, task.recurrenceRule, horizonEnd);

    const preservedDateSet = new Set(
      preserved.map((occ) => dateOnlyToLocalDateString(occ.localDate)),
    );
    const candidateDates = expandedDates.filter((d) => !preservedDateSet.has(d));

    const dueTimeStr = formatTimeColumn(task.dueLocalTime);
    const plan = planOccurrenceAssignments({
      localDates: candidateDates,
      dueMode: task.dueMode,
      dueLocalTime: dueTimeStr,
      timeZone: task.timezone,
      assignmentStrategy: task.assignmentStrategy,
      fixedAssigneeMemberId: task.fixedAssigneeMemberId,
      rotationMemberIds: rotationIds,
      activeMemberIds,
      awayPeriods,
      initialCursorPosition: initialCursor,
    });

    // Only insert future occurrences (or today's occurrences for brand-new tasks with no preserved history)
    const isInitialCreation = preserved.length === 0;
    const toInsert = plan.items.filter(
      (item) => isInitialCreation || item.dueAt.getTime() > now.getTime(),
    );

    if (toInsert.length > 0) {
      await transaction.taskOccurrence.createMany({
        data: toInsert.map((item) => ({
          taskId: task.id,
          householdId: task.householdId,
          localDate: localDateStringToDateOnly(item.localDate),
          dueAt: item.dueAt,
          nominalAssigneeMemberId: item.nominalAssigneeMemberId,
          currentAssigneeMemberId: item.currentAssigneeMemberId,
          status: 'SCHEDULED',
          isUserModified: false,
        })),
        skipDuplicates: true,
      });

      const unassignedCount = toInsert.filter((i) => i.currentAssigneeMemberId === null).length;
      if (unassignedCount > 0) {
        await transaction.activityEvent.create({
          data: {
            householdId: task.householdId,
            actorMemberId: null,
            eventType: 'TASK_OCCURRENCE_UNASSIGNED',
            entityType: 'TASK',
            entityId: task.id,
            metadata: { task_title: task.title, unassigned_count: unassignedCount },
          },
        });
      }
    }

    await transaction.task.update({
      where: { id: task.id },
      data: { rotationCursorPosition: plan.nextCursorPosition },
    });

    return { preservedModifiedCount };
  }

  private validateTaskShape(shape: {
    due_mode: 'ALL_DAY' | 'TIME';
    due_local_time: string | null;
    assignment_strategy: 'ROUND_ROBIN' | 'FIXED';
    fixed_assignee_member_id: string | null;
    rotation_member_ids: string[];
  }): void {
    if (shape.due_mode === 'TIME' && !shape.due_local_time) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'due_local_time is required when due_mode is TIME',
        errors: [{ field: 'due_local_time', reason: 'required' }],
      });
    }
    if (shape.assignment_strategy === 'FIXED' && !shape.fixed_assignee_member_id) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'fixed_assignee_member_id is required when assignment_strategy is FIXED',
        errors: [{ field: 'fixed_assignee_member_id', reason: 'required' }],
      });
    }
    if (shape.assignment_strategy === 'ROUND_ROBIN') {
      if (shape.rotation_member_ids.length === 0) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'rotation_member_ids must include at least one active member',
          errors: [{ field: 'rotation_member_ids', reason: 'required' }],
        });
      }
      if (new Set(shape.rotation_member_ids).size !== shape.rotation_member_ids.length) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'rotation_member_ids must not contain duplicates',
          errors: [{ field: 'rotation_member_ids', reason: 'duplicate_member' }],
        });
      }
    }
  }

  private async validateTaskMembers(
    transaction: Prisma.TransactionClient,
    householdId: string,
    shape: {
      assignment_strategy: 'ROUND_ROBIN' | 'FIXED';
      fixed_assignee_member_id: string | null;
      rotation_member_ids: string[];
    },
  ): Promise<void> {
    const requiredIds =
      shape.assignment_strategy === 'FIXED'
        ? shape.fixed_assignee_member_id
          ? [shape.fixed_assignee_member_id]
          : []
        : shape.rotation_member_ids;
    if (requiredIds.length === 0) return;

    const active = await transaction.householdMembership.findMany({
      where: { householdId, status: 'ACTIVE', id: { in: requiredIds } },
      select: { id: true },
    });
    if (active.length !== requiredIds.length) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'All assigned members must be ACTIVE members of this household',
        errors: [{ field: 'rotation_member_ids', reason: 'inactive_or_unknown_member' }],
      });
    }
  }

  private async findScopedOccurrenceForUpdate(
    transaction: Prisma.TransactionClient,
    actorUserId: string,
    occurrenceId: string,
  ): Promise<OccurrenceRecord> {
    const locked = await transaction.$queryRaw<{ id: string }[]>`
      SELECT o.id
      FROM "task_occurrences" o
      INNER JOIN "household_memberships" m
        ON m.household_id = o.household_id
       AND m.user_id = ${actorUserId}::uuid
       AND m.status = 'ACTIVE'
      WHERE o.id = ${occurrenceId}::uuid
      FOR UPDATE OF o
    `;
    if (!locked[0]) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Task occurrence not found' });
    }
    return transaction.taskOccurrence.findUniqueOrThrow({
      where: { id: occurrenceId },
      include: occurrenceInclude,
    });
  }

  private async lockHousehold(
    transaction: Prisma.TransactionClient,
    householdId: string,
  ): Promise<void> {
    const locked = await transaction.$queryRaw<{ id: string }[]>`
      SELECT id FROM "households" WHERE id = ${householdId}::uuid FOR UPDATE
    `;
    if (!locked[0]) {
      throw new ForbiddenException({
        code: 'HOUSEHOLD_ACCESS_DENIED',
        message: 'Active household membership is required',
      });
    }
  }

  private mapTask(task: TaskRecord): TaskDto {
    return {
      id: task.id,
      household_id: task.householdId,
      created_by_member_id: task.createdByMemberId,
      title: task.title,
      description: task.description,
      status: task.status,
      recurrence_rule: task.recurrenceRule,
      start_local_date: dateOnlyToLocalDateString(task.startLocalDate),
      timezone: task.timezone,
      due_mode: task.dueMode,
      due_local_time: formatTimeColumn(task.dueLocalTime),
      assignment_strategy: task.assignmentStrategy,
      fixed_assignee_member_id: task.fixedAssigneeMemberId,
      rotation_member_ids: task.rotationMembers.map((rm) => rm.memberId),
      reminder_offsets_minutes: task.reminderOffsetsMinutes,
      weight: task.weight,
      version: task.version,
    };
  }

  private mapOccurrence(occ: OccurrenceRecord, now: Date): TaskOccurrenceDto {
    return {
      id: occ.id,
      task_id: occ.taskId,
      household_id: occ.householdId,
      task_title: occ.task.title,
      due_mode: occ.task.dueMode,
      local_date: dateOnlyToLocalDateString(occ.localDate),
      due_at: occ.dueAt.toISOString(),
      nominal_assignee_member_id: occ.nominalAssigneeMemberId,
      current_assignee_member_id: occ.currentAssigneeMemberId,
      status: occ.status,
      is_overdue: occ.status === 'SCHEDULED' && occ.dueAt.getTime() < now.getTime(),
      is_user_modified: occ.isUserModified,
      completed_by_member_id: occ.completedByMemberId,
      completed_at: occ.completedAt?.toISOString() ?? null,
      skip_reason: occ.skipReason,
      version: occ.version,
    };
  }

  private mapAwayPeriod(period: {
    id: string;
    householdId: string;
    memberId: string;
    startDate: Date;
    endDate: Date;
    reason: string | null;
    createdAt: Date;
  }): AwayPeriodDto {
    return {
      id: period.id,
      household_id: period.householdId,
      member_id: period.memberId,
      start_date: dateOnlyToLocalDateString(period.startDate),
      end_date: dateOnlyToLocalDateString(period.endDate),
      reason: period.reason,
      created_at: period.createdAt.toISOString(),
    };
  }
}
