import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { decodeCursor, encodeCursor, parsePageLimit } from '../../../common/http/cursor';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { HouseholdAuthorizationService } from '../../households/application/household-authorization.service';
import { dateOnlyToLocalDateString } from '../../responsibilities/domain/recurrence';
import type {
  CreateSwapRequestDto,
  SwapOccurrenceSummaryDto,
  SwapRequestDto,
  SwapRequestListResponseDto,
} from '../api/swaps.dto';

const swapInclude = {
  sourceOccurrence: {
    include: { task: { select: { title: true } } },
  },
  targetOccurrence: {
    include: { task: { select: { title: true } } },
  },
} satisfies Prisma.SwapRequestInclude;

type SwapRecord = Prisma.SwapRequestGetPayload<{ include: typeof swapInclude }>;

const DEFAULT_EXPIRY_MS = 48 * 60 * 60 * 1000;

@Injectable()
export class SwapsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(HouseholdAuthorizationService)
    private readonly authorization: HouseholdAuthorizationService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async createSwapRequest(
    actorUserId: string,
    occurrenceId: string,
    idempotencyKey: string,
    request: CreateSwapRequestDto,
  ): Promise<SwapRequestDto> {
    this.idempotency.assertKey(idempotencyKey);

    if (request.type === 'SWAP' && !request.target_occurrence_id) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'target_occurrence_id is required for SWAP requests',
        errors: [{ field: 'target_occurrence_id', reason: 'required' }],
      });
    }
    if (request.type === 'COVER' && request.target_occurrence_id) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'target_occurrence_id must be omitted for COVER requests',
        errors: [{ field: 'target_occurrence_id', reason: 'forbidden_for_cover' }],
      });
    }

    const logicalRequest = {
      source_occurrence_id: occurrenceId,
      type: request.type,
      target_member_id: request.target_member_id,
      target_occurrence_id: request.target_occurrence_id ?? null,
      message: request.message?.trim() || null,
    };

    const result = await this.idempotency.execute<SwapRequestDto>({
      actorUserId,
      operationScope: 'swap-requests.create',
      idempotencyKey,
      logicalRequest,
      work: async (transaction) => {
        const now = new Date();
        const lockedSource = await transaction.$queryRaw<{ id: string; household_id: string }[]>`
          SELECT o.id, o.household_id
          FROM "task_occurrences" o
          INNER JOIN "household_memberships" m
            ON m.household_id = o.household_id
           AND m.user_id = ${actorUserId}::uuid
           AND m.status = 'ACTIVE'
          WHERE o.id = ${occurrenceId}::uuid
          FOR UPDATE OF o
        `;
        if (!lockedSource[0]) {
          throw new NotFoundException({ code: 'NOT_FOUND', message: 'Task occurrence not found' });
        }
        const householdId = lockedSource[0].household_id;
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          householdId,
          transaction,
        );

        const source = await transaction.taskOccurrence.findUniqueOrThrow({
          where: { id: occurrenceId },
        });
        if (source.status !== 'SCHEDULED' || source.dueAt.getTime() <= now.getTime()) {
          throw new ConflictException({
            code: 'OCCURRENCE_NOT_ACTIONABLE',
            message: 'Swap or cover requests require a future scheduled occurrence',
          });
        }
        if (source.currentAssigneeMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the current assignee may request a swap or cover for this occurrence',
          });
        }
        if (request.target_member_id === actor.membershipId) {
          throw new UnprocessableEntityException({
            code: 'VALIDATION_ERROR',
            message: 'target_member_id must be a different active household member',
            errors: [{ field: 'target_member_id', reason: 'self_target' }],
          });
        }

        const targetMember = await transaction.householdMembership.findFirst({
          where: { id: request.target_member_id, householdId, status: 'ACTIVE' },
        });
        if (!targetMember) {
          throw new UnprocessableEntityException({
            code: 'VALIDATION_ERROR',
            message: 'Target member must be an active member of this household',
            errors: [{ field: 'target_member_id', reason: 'invalid_target_member' }],
          });
        }

        // Expire any stale pending request on this source before checking uniqueness
        await transaction.swapRequest.updateMany({
          where: {
            sourceOccurrenceId: source.id,
            status: 'PENDING',
            expiresAt: { lte: now },
          },
          data: { status: 'EXPIRED', decidedAt: now, version: { increment: 1 } },
        });

        const existingPending = await transaction.swapRequest.findFirst({
          where: { sourceOccurrenceId: source.id, status: 'PENDING' },
        });
        if (existingPending) {
          throw new ConflictException({
            code: 'CONFLICT',
            message: 'A pending swap or cover request already exists for this occurrence',
          });
        }

        let expiresAtMs = Math.min(now.getTime() + DEFAULT_EXPIRY_MS, source.dueAt.getTime());

        if (request.type === 'SWAP') {
          const targetOccId = request.target_occurrence_id!;
          if (targetOccId === source.id) {
            throw new UnprocessableEntityException({
              code: 'VALIDATION_ERROR',
              message: 'target_occurrence_id must differ from source occurrence',
              errors: [{ field: 'target_occurrence_id', reason: 'same_occurrence' }],
            });
          }
          const targetOcc = await transaction.taskOccurrence.findFirst({
            where: { id: targetOccId, householdId },
          });
          if (!targetOcc) {
            throw new NotFoundException({
              code: 'NOT_FOUND',
              message: 'Target occurrence not found in this household',
            });
          }
          if (targetOcc.taskId !== source.taskId) {
            throw new UnprocessableEntityException({
              code: 'VALIDATION_ERROR',
              message: 'MVP swaps must be between two occurrences of the same task',
              errors: [{ field: 'target_occurrence_id', reason: 'different_task' }],
            });
          }
          if (targetOcc.status !== 'SCHEDULED' || targetOcc.dueAt.getTime() <= now.getTime()) {
            throw new ConflictException({
              code: 'OCCURRENCE_NOT_ACTIONABLE',
              message: 'Target occurrence must be a future scheduled occurrence',
            });
          }
          if (targetOcc.currentAssigneeMemberId !== request.target_member_id) {
            throw new ConflictException({
              code: 'CONFLICT',
              message: 'Target occurrence is not currently assigned to target_member_id',
            });
          }
          expiresAtMs = Math.min(expiresAtMs, targetOcc.dueAt.getTime());
        }

        const created = await transaction.swapRequest.create({
          data: {
            householdId,
            type: request.type,
            sourceOccurrenceId: source.id,
            targetOccurrenceId: request.type === 'SWAP' ? request.target_occurrence_id! : null,
            targetMemberId: request.target_member_id,
            requestedByMemberId: actor.membershipId,
            status: 'PENDING',
            message: logicalRequest.message,
            expiresAt: new Date(expiresAtMs),
          },
          include: swapInclude,
        });

        await transaction.activityEvent.create({
          data: {
            householdId,
            actorMemberId: actor.membershipId,
            eventType: 'SWAP_REQUESTED',
            entityType: 'SWAP_REQUEST',
            entityId: created.id,
            metadata: {
              type: created.type,
              source_occurrence_id: created.sourceOccurrenceId,
              target_member_id: created.targetMemberId,
            },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId,
            eventType: 'SWAP_REQUESTED',
            aggregateType: 'SWAP_REQUEST',
            aggregateId: created.id,
            payload: {
              swap_request_id: created.id,
              household_id: householdId,
              target_member_id: created.targetMemberId,
            },
          },
        });

        return { status: 200, body: this.mapSwap(created) };
      },
    });
    return result.body;
  }

  async listSwapRequests(
    actorUserId: string,
    householdId: string,
    query: { scope?: string; status?: string; after?: string; limit?: string },
  ): Promise<SwapRequestListResponseDto> {
    const actor = await this.authorization.requireActiveMembership(actorUserId, householdId);
    const limit = parsePageLimit(query.limit);
    const cursor = decodeCursor(query.after);
    const scope = query.scope ?? 'all';
    if (!['inbox', 'outbox', 'all'].includes(scope)) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'scope must be inbox, outbox, or all',
        errors: [{ field: 'scope', reason: 'invalid_scope' }],
      });
    }

    const validStatuses = ['PENDING', 'ACCEPTED', 'DECLINED', 'CANCELED', 'EXPIRED'] as const;
    let statusFilter: (typeof validStatuses)[number] | undefined;
    if (query.status) {
      if (!validStatuses.includes(query.status as (typeof validStatuses)[number])) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'Invalid swap request status filter',
          errors: [{ field: 'status', reason: 'invalid_status' }],
        });
      }
      statusFilter = query.status as (typeof validStatuses)[number];
    }

    const where: Prisma.SwapRequestWhereInput = {
      householdId,
      ...(scope === 'inbox' ? { targetMemberId: actor.membershipId } : {}),
      ...(scope === 'outbox' ? { requestedByMemberId: actor.membershipId } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.timestamp } },
              { createdAt: cursor.timestamp, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await this.prisma.swapRequest.findMany({
      where,
      include: swapInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const last = slice[slice.length - 1];

    return {
      items: slice.map((row) => this.mapSwap(row)),
      page: {
        next_cursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
      },
    };
  }

  async acceptSwapRequest(
    actorUserId: string,
    swapRequestId: string,
    idempotencyKey: string,
  ): Promise<SwapRequestDto> {
    this.idempotency.assertKey(idempotencyKey);
    const result = await this.idempotency.execute<SwapRequestDto>({
      actorUserId,
      operationScope: 'swap-requests.accept',
      idempotencyKey,
      logicalRequest: { swap_request_id: swapRequestId },
      work: async (transaction) => {
        const now = new Date();
        const swap = await this.lockScopedSwapRequest(transaction, actorUserId, swapRequestId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          swap.householdId,
          transaction,
        );
        if (swap.targetMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the target member may accept this swap or cover request',
          });
        }
        if (swap.status !== 'PENDING') {
          throw new ConflictException({
            code: 'SWAP_NOT_PENDING',
            message: 'Swap request is no longer pending',
          });
        }
        if (swap.expiresAt.getTime() <= now.getTime()) {
          await transaction.swapRequest.update({
            where: { id: swap.id },
            data: { status: 'EXPIRED', decidedAt: now, version: { increment: 1 } },
          });
          throw new ConflictException({
            code: 'SWAP_NOT_PENDING',
            message: 'Swap request has expired',
          });
        }

        // Lock occurrences in deterministic ascending UUID order to avoid deadlocks
        const occurrenceIds = [
          swap.sourceOccurrenceId,
          ...(swap.targetOccurrenceId ? [swap.targetOccurrenceId] : []),
        ].sort();
        for (const occId of occurrenceIds) {
          await transaction.$queryRaw`
            SELECT id FROM "task_occurrences" WHERE id = ${occId}::uuid FOR UPDATE
          `;
        }

        const source = await transaction.taskOccurrence.findUniqueOrThrow({
          where: { id: swap.sourceOccurrenceId },
        });
        if (
          source.status !== 'SCHEDULED' ||
          source.dueAt.getTime() <= now.getTime() ||
          source.currentAssigneeMemberId !== swap.requestedByMemberId
        ) {
          throw new ConflictException({
            code: 'OCCURRENCE_NOT_ACTIONABLE',
            message: 'Source occurrence is no longer eligible for this request',
          });
        }

        if (swap.type === 'SWAP') {
          if (!swap.targetOccurrenceId) {
            throw new ConflictException({
              code: 'CONFLICT',
              message: 'SWAP request missing target occurrence',
            });
          }
          const target = await transaction.taskOccurrence.findUniqueOrThrow({
            where: { id: swap.targetOccurrenceId },
          });
          if (
            target.status !== 'SCHEDULED' ||
            target.dueAt.getTime() <= now.getTime() ||
            target.currentAssigneeMemberId !== swap.targetMemberId
          ) {
            throw new ConflictException({
              code: 'OCCURRENCE_NOT_ACTIONABLE',
              message: 'Target occurrence is no longer eligible for this swap',
            });
          }

          await transaction.taskOccurrence.update({
            where: { id: source.id },
            data: {
              currentAssigneeMemberId: swap.targetMemberId,
              isUserModified: true,
              version: { increment: 1 },
            },
          });
          await transaction.taskOccurrence.update({
            where: { id: target.id },
            data: {
              currentAssigneeMemberId: swap.requestedByMemberId,
              isUserModified: true,
              version: { increment: 1 },
            },
          });
        } else {
          await transaction.taskOccurrence.update({
            where: { id: source.id },
            data: {
              currentAssigneeMemberId: swap.targetMemberId,
              isUserModified: true,
              version: { increment: 1 },
            },
          });
        }

        const accepted = await transaction.swapRequest.update({
          where: { id: swap.id },
          data: {
            status: 'ACCEPTED',
            decidedByMemberId: actor.membershipId,
            decidedAt: now,
            version: { increment: 1 },
          },
          include: swapInclude,
        });

        await transaction.activityEvent.create({
          data: {
            householdId: swap.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'SWAP_ACCEPTED',
            entityType: 'SWAP_REQUEST',
            entityId: accepted.id,
            metadata: {
              type: accepted.type,
              source_occurrence_id: accepted.sourceOccurrenceId,
              target_occurrence_id: accepted.targetOccurrenceId,
              requested_by_member_id: accepted.requestedByMemberId,
              target_member_id: accepted.targetMemberId,
            },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId: swap.householdId,
            eventType: 'SWAP_DECIDED',
            aggregateType: 'SWAP_REQUEST',
            aggregateId: accepted.id,
            payload: {
              swap_request_id: accepted.id,
              status: 'ACCEPTED',
              affected_member_ids: [accepted.requestedByMemberId, accepted.targetMemberId],
            },
          },
        });

        return { status: 200, body: this.mapSwap(accepted) };
      },
    });
    return result.body;
  }

  async declineSwapRequest(
    actorUserId: string,
    swapRequestId: string,
    idempotencyKey: string,
  ): Promise<SwapRequestDto> {
    this.idempotency.assertKey(idempotencyKey);
    const result = await this.idempotency.execute<SwapRequestDto>({
      actorUserId,
      operationScope: 'swap-requests.decline',
      idempotencyKey,
      logicalRequest: { swap_request_id: swapRequestId },
      work: async (transaction) => {
        const now = new Date();
        const swap = await this.lockScopedSwapRequest(transaction, actorUserId, swapRequestId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          swap.householdId,
          transaction,
        );
        if (swap.targetMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the target member may decline this swap or cover request',
          });
        }
        if (swap.status !== 'PENDING') {
          throw new ConflictException({
            code: 'SWAP_NOT_PENDING',
            message: 'Swap request is no longer pending',
          });
        }
        const declined = await transaction.swapRequest.update({
          where: { id: swap.id },
          data: {
            status: 'DECLINED',
            decidedByMemberId: actor.membershipId,
            decidedAt: now,
            version: { increment: 1 },
          },
          include: swapInclude,
        });
        await transaction.activityEvent.create({
          data: {
            householdId: swap.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'SWAP_DECLINED',
            entityType: 'SWAP_REQUEST',
            entityId: declined.id,
            metadata: { type: declined.type, source_occurrence_id: declined.sourceOccurrenceId },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId: swap.householdId,
            eventType: 'SWAP_DECIDED',
            aggregateType: 'SWAP_REQUEST',
            aggregateId: declined.id,
            payload: {
              swap_request_id: declined.id,
              status: 'DECLINED',
              affected_member_ids: [declined.requestedByMemberId, declined.targetMemberId],
            },
          },
        });
        return { status: 200, body: this.mapSwap(declined) };
      },
    });
    return result.body;
  }

  async cancelSwapRequest(
    actorUserId: string,
    swapRequestId: string,
    idempotencyKey: string,
  ): Promise<SwapRequestDto> {
    this.idempotency.assertKey(idempotencyKey);
    const result = await this.idempotency.execute<SwapRequestDto>({
      actorUserId,
      operationScope: 'swap-requests.cancel',
      idempotencyKey,
      logicalRequest: { swap_request_id: swapRequestId },
      work: async (transaction) => {
        const now = new Date();
        const swap = await this.lockScopedSwapRequest(transaction, actorUserId, swapRequestId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          swap.householdId,
          transaction,
        );
        if (swap.requestedByMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the requester may cancel this swap or cover request',
          });
        }
        if (swap.status !== 'PENDING') {
          throw new ConflictException({
            code: 'SWAP_NOT_PENDING',
            message: 'Only pending swap requests may be canceled',
          });
        }
        const canceled = await transaction.swapRequest.update({
          where: { id: swap.id },
          data: {
            status: 'CANCELED',
            decidedByMemberId: actor.membershipId,
            decidedAt: now,
            version: { increment: 1 },
          },
          include: swapInclude,
        });
        await transaction.activityEvent.create({
          data: {
            householdId: swap.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'SWAP_CANCELED',
            entityType: 'SWAP_REQUEST',
            entityId: canceled.id,
            metadata: { type: canceled.type, source_occurrence_id: canceled.sourceOccurrenceId },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId: swap.householdId,
            eventType: 'SWAP_DECIDED',
            aggregateType: 'SWAP_REQUEST',
            aggregateId: canceled.id,
            payload: {
              swap_request_id: canceled.id,
              status: 'CANCELED',
              affected_member_ids: [canceled.requestedByMemberId, canceled.targetMemberId],
            },
          },
        });
        return { status: 200, body: this.mapSwap(canceled) };
      },
    });
    return result.body;
  }

  private async lockScopedSwapRequest(
    transaction: Prisma.TransactionClient,
    actorUserId: string,
    swapRequestId: string,
  ): Promise<SwapRecord> {
    const locked = await transaction.$queryRaw<{ id: string }[]>`
      SELECT s.id
      FROM "swap_requests" s
      INNER JOIN "household_memberships" m
        ON m.household_id = s.household_id
       AND m.user_id = ${actorUserId}::uuid
       AND m.status = 'ACTIVE'
      WHERE s.id = ${swapRequestId}::uuid
      FOR UPDATE OF s
    `;
    if (!locked[0]) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Swap request not found' });
    }
    return transaction.swapRequest.findUniqueOrThrow({
      where: { id: swapRequestId },
      include: swapInclude,
    });
  }

  private mapOccurrenceSummary(occ: {
    id: string;
    taskId: string;
    localDate: Date;
    dueAt: Date;
    currentAssigneeMemberId: string | null;
    status: 'SCHEDULED' | 'COMPLETED' | 'SKIPPED' | 'CANCELED';
    task: { title: string };
  }): SwapOccurrenceSummaryDto {
    return {
      id: occ.id,
      task_id: occ.taskId,
      task_title: occ.task.title,
      local_date: dateOnlyToLocalDateString(occ.localDate),
      due_at: occ.dueAt.toISOString(),
      current_assignee_member_id: occ.currentAssigneeMemberId,
      status: occ.status,
    };
  }

  private mapSwap(swap: SwapRecord): SwapRequestDto {
    return {
      id: swap.id,
      household_id: swap.householdId,
      type: swap.type,
      source_occurrence_id: swap.sourceOccurrenceId,
      target_occurrence_id: swap.targetOccurrenceId,
      target_member_id: swap.targetMemberId,
      requested_by_member_id: swap.requestedByMemberId,
      status: swap.status,
      message: swap.message,
      expires_at: swap.expiresAt.toISOString(),
      decided_by_member_id: swap.decidedByMemberId,
      decided_at: swap.decidedAt?.toISOString() ?? null,
      created_at: swap.createdAt.toISOString(),
      version: swap.version,
      source_occurrence: this.mapOccurrenceSummary(swap.sourceOccurrence),
      target_occurrence: swap.targetOccurrence
        ? this.mapOccurrenceSummary(swap.targetOccurrence)
        : null,
    };
  }
}
