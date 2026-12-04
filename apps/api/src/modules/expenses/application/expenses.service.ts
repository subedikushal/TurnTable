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
import {
  parseLocalDate,
  resolveLocalDateTimeToUtc,
} from '../../responsibilities/domain/recurrence';
import {
  EXPENSE_CATEGORIES,
  type CreateExpenseRequestDto,
  type ExpenseCategoryValue,
  type ExpenseDto,
  type ExpenseListResponseDto,
  type ExpenseSplitInputDto,
  type UpdateExpenseRequestDto,
} from '../api/expenses.dto';
import { resolveExpenseSplits } from '../domain/split-calculator';

const expenseInclude = {
  splits: { orderBy: { memberId: 'asc' as const } },
} satisfies Prisma.ExpenseInclude;

type ExpenseRecord = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

@Injectable()
export class ExpensesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(HouseholdAuthorizationService)
    private readonly authorization: HouseholdAuthorizationService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async createExpense(
    actorUserId: string,
    householdId: string,
    idempotencyKey: string,
    request: CreateExpenseRequestDto,
  ): Promise<ExpenseDto> {
    this.idempotency.assertKey(idempotencyKey);
    const normalizedCurrency = request.currency.toUpperCase();
    const resolvedSplits = this.resolveSplitDto(BigInt(request.amount_minor), request.split);
    const occurredAt = new Date(request.occurred_at);
    if (Number.isNaN(occurredAt.getTime())) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'occurred_at must be a valid RFC 3339 timestamp',
        errors: [{ field: 'occurred_at', reason: 'invalid_date' }],
      });
    }

    const logicalRequest = {
      household_id: householdId,
      description: request.description.trim(),
      amount_minor: request.amount_minor,
      currency: normalizedCurrency,
      payer_member_id: request.payer_member_id,
      category: request.category,
      occurred_at: occurredAt.toISOString(),
      note: request.note?.trim() || null,
      split_mode: request.split.mode,
      splits: resolvedSplits.map((s) => ({
        member_id: s.memberId,
        amount_minor: Number(s.amountMinor),
        input_value: s.inputValue,
      })),
    };

    const result = await this.idempotency.execute<ExpenseDto>({
      actorUserId,
      operationScope: 'expenses.create',
      idempotencyKey,
      logicalRequest,
      work: async (transaction) => {
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          householdId,
          transaction,
        );
        const household = await transaction.household.findUniqueOrThrow({
          where: { id: householdId },
        });
        if (household.currency !== normalizedCurrency) {
          throw new UnprocessableEntityException({
            code: 'VALIDATION_ERROR',
            message: `Expense currency ${normalizedCurrency} must match household currency ${household.currency}`,
            errors: [{ field: 'currency', reason: 'currency_mismatch' }],
          });
        }

        const participantIds = [
          ...new Set([request.payer_member_id, ...resolvedSplits.map((s) => s.memberId)]),
        ];
        const activeMembers = await transaction.householdMembership.findMany({
          where: { householdId, status: 'ACTIVE', id: { in: participantIds } },
          select: { id: true },
        });
        if (activeMembers.length !== participantIds.length) {
          throw new UnprocessableEntityException({
            code: 'VALIDATION_ERROR',
            message: 'Payer and all split participants must be ACTIVE members of this household',
            errors: [{ field: 'split', reason: 'inactive_or_unknown_member' }],
          });
        }

        const created = await transaction.expense.create({
          data: {
            householdId,
            createdByMemberId: actor.membershipId,
            payerMemberId: request.payer_member_id,
            description: logicalRequest.description,
            amountMinor: BigInt(request.amount_minor),
            currency: normalizedCurrency,
            category: request.category,
            occurredAt,
            splitMode: request.split.mode,
            note: logicalRequest.note,
            splits: {
              create: resolvedSplits.map((split) => ({
                memberId: split.memberId,
                amountMinor: split.amountMinor,
                inputValue: split.inputValue,
              })),
            },
          },
          include: expenseInclude,
        });

        await transaction.activityEvent.create({
          data: {
            householdId,
            actorMemberId: actor.membershipId,
            eventType: 'EXPENSE_CREATED',
            entityType: 'EXPENSE',
            entityId: created.id,
            metadata: {
              description: created.description,
              amount_minor: Number(created.amountMinor),
              currency: created.currency,
              category: created.category,
            },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId,
            eventType: 'EXPENSE_CREATED',
            aggregateType: 'EXPENSE',
            aggregateId: created.id,
            payload: {
              expense_id: created.id,
              household_id: householdId,
              affected_member_ids: participantIds,
            },
          },
        });

        return { status: 200, body: this.mapExpense(created) };
      },
    });
    return result.body;
  }

  async listExpenses(
    actorUserId: string,
    householdId: string,
    query: {
      after?: string;
      limit?: string;
      from?: string;
      to?: string;
      category?: string;
      payer_member_id?: string;
      status?: string;
    },
  ): Promise<ExpenseListResponseDto> {
    await this.authorization.requireActiveMembership(actorUserId, householdId);
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId } });
    const limit = parsePageLimit(query.limit);
    const cursor = decodeCursor(query.after);

    let categoryFilter: ExpenseCategoryValue | undefined;
    if (query.category) {
      if (!EXPENSE_CATEGORIES.includes(query.category as ExpenseCategoryValue)) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'Invalid expense category filter',
          errors: [{ field: 'category', reason: 'invalid_category' }],
        });
      }
      categoryFilter = query.category as ExpenseCategoryValue;
    }

    let statusFilter: 'ACTIVE' | 'VOIDED' | undefined;
    if (query.status && query.status !== 'ALL') {
      if (query.status !== 'ACTIVE' && query.status !== 'VOIDED') {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'status must be ACTIVE, VOIDED, or ALL',
          errors: [{ field: 'status', reason: 'invalid_status' }],
        });
      }
      statusFilter = query.status;
    } else if (!query.status) {
      statusFilter = 'ACTIVE';
    }

    let fromInstant: Date | undefined;
    let toInstant: Date | undefined;
    if (query.from) {
      parseLocalDate(query.from);
      fromInstant = resolveLocalDateTimeToUtc(query.from, 'TIME', '00:00:00', household.timezone);
    }
    if (query.to) {
      parseLocalDate(query.to);
      toInstant = resolveLocalDateTimeToUtc(query.to, 'ALL_DAY', null, household.timezone);
    }

    const where: Prisma.ExpenseWhereInput = {
      householdId,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(categoryFilter ? { category: categoryFilter } : {}),
      ...(query.payer_member_id ? { payerMemberId: query.payer_member_id } : {}),
      ...(fromInstant || toInstant
        ? {
            occurredAt: {
              ...(fromInstant ? { gte: fromInstant } : {}),
              ...(toInstant ? { lte: toInstant } : {}),
            },
          }
        : {}),
      ...(cursor
        ? {
            OR: [
              { occurredAt: { lt: cursor.timestamp } },
              { occurredAt: cursor.timestamp, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await this.prisma.expense.findMany({
      where,
      include: expenseInclude,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const last = slice[slice.length - 1];

    return {
      items: slice.map((row) => this.mapExpense(row)),
      page: {
        next_cursor: hasMore && last ? encodeCursor(last.occurredAt, last.id) : null,
      },
    };
  }

  async getExpense(actorUserId: string, expenseId: string): Promise<ExpenseDto> {
    const expense = await this.prisma.expense.findFirst({
      where: {
        id: expenseId,
        household: { memberships: { some: { userId: actorUserId, status: 'ACTIVE' } } },
      },
      include: expenseInclude,
    });
    if (!expense) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Expense not found' });
    }
    return this.mapExpense(expense);
  }

  async updateExpense(
    actorUserId: string,
    expenseId: string,
    idempotencyKey: string,
    request: UpdateExpenseRequestDto,
  ): Promise<ExpenseDto> {
    this.idempotency.assertKey(idempotencyKey);
    const normalizedCurrency = request.currency.toUpperCase();
    const resolvedSplits = this.resolveSplitDto(BigInt(request.amount_minor), request.split);
    const occurredAt = new Date(request.occurred_at);
    if (Number.isNaN(occurredAt.getTime())) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'occurred_at must be a valid RFC 3339 timestamp',
        errors: [{ field: 'occurred_at', reason: 'invalid_date' }],
      });
    }

    const logicalRequest = {
      expense_id: expenseId,
      expected_version: request.expected_version,
      description: request.description.trim(),
      amount_minor: request.amount_minor,
      currency: normalizedCurrency,
      payer_member_id: request.payer_member_id,
      category: request.category,
      occurred_at: occurredAt.toISOString(),
      note: request.note?.trim() || null,
      split_mode: request.split.mode,
      splits: resolvedSplits.map((s) => ({
        member_id: s.memberId,
        amount_minor: Number(s.amountMinor),
        input_value: s.inputValue,
      })),
    };

    const result = await this.idempotency.execute<ExpenseDto>({
      actorUserId,
      operationScope: 'expenses.update',
      idempotencyKey,
      logicalRequest,
      work: async (transaction) => {
        const existing = await this.lockScopedExpense(transaction, actorUserId, expenseId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          existing.householdId,
          transaction,
        );
        if (actor.role !== 'OWNER' && existing.createdByMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the expense creator or household owner may edit this expense',
          });
        }
        if (existing.status !== 'ACTIVE') {
          throw new ConflictException({
            code: 'CONFLICT',
            message: 'Voided expenses cannot be edited',
          });
        }
        if (existing.version !== request.expected_version) {
          throw new ConflictException({
            code: 'CONFLICT',
            message: 'Expense version does not match expected_version',
          });
        }
        const household = await transaction.household.findUniqueOrThrow({
          where: { id: existing.householdId },
        });
        if (household.currency !== normalizedCurrency) {
          throw new UnprocessableEntityException({
            code: 'VALIDATION_ERROR',
            message: `Expense currency ${normalizedCurrency} must match household currency ${household.currency}`,
            errors: [{ field: 'currency', reason: 'currency_mismatch' }],
          });
        }

        const participantIds = [
          ...new Set([request.payer_member_id, ...resolvedSplits.map((s) => s.memberId)]),
        ];
        const existingParticipants = new Set([
          existing.payerMemberId,
          ...existing.splits.map((s) => s.memberId),
        ]);
        const householdMembers = await transaction.householdMembership.findMany({
          where: { householdId: existing.householdId, id: { in: participantIds } },
          select: { id: true, status: true },
        });
        const memberMap = new Map(householdMembers.map((m) => [m.id, m.status]));
        for (const pid of participantIds) {
          const status = memberMap.get(pid);
          if (!status || (status !== 'ACTIVE' && !existingParticipants.has(pid))) {
            throw new UnprocessableEntityException({
              code: 'VALIDATION_ERROR',
              message: 'New expense participants must be ACTIVE household members',
              errors: [{ field: 'split', reason: 'inactive_or_unknown_member' }],
            });
          }
        }

        await transaction.expenseSplit.deleteMany({ where: { expenseId: existing.id } });
        const updated = await transaction.expense.update({
          where: { id: existing.id },
          data: {
            payerMemberId: request.payer_member_id,
            description: logicalRequest.description,
            amountMinor: BigInt(request.amount_minor),
            currency: normalizedCurrency,
            category: request.category,
            occurredAt,
            splitMode: request.split.mode,
            note: logicalRequest.note,
            version: { increment: 1 },
            splits: {
              create: resolvedSplits.map((split) => ({
                memberId: split.memberId,
                amountMinor: split.amountMinor,
                inputValue: split.inputValue,
              })),
            },
          },
          include: expenseInclude,
        });

        await transaction.activityEvent.create({
          data: {
            householdId: existing.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'EXPENSE_UPDATED',
            entityType: 'EXPENSE',
            entityId: updated.id,
            metadata: {
              previous_amount_minor: Number(existing.amountMinor),
              new_amount_minor: Number(updated.amountMinor),
              description: updated.description,
              category: updated.category,
            },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId: existing.householdId,
            eventType: 'EXPENSE_UPDATED',
            aggregateType: 'EXPENSE',
            aggregateId: updated.id,
            payload: {
              expense_id: updated.id,
              household_id: existing.householdId,
              affected_member_ids: [...new Set([...participantIds, ...existingParticipants])],
            },
          },
        });

        return { status: 200, body: this.mapExpense(updated) };
      },
    });
    return result.body;
  }

  async voidExpense(
    actorUserId: string,
    expenseId: string,
    idempotencyKey: string,
  ): Promise<ExpenseDto> {
    this.idempotency.assertKey(idempotencyKey);
    const result = await this.idempotency.execute<ExpenseDto>({
      actorUserId,
      operationScope: 'expenses.void',
      idempotencyKey,
      logicalRequest: { expense_id: expenseId },
      work: async (transaction) => {
        const existing = await this.lockScopedExpense(transaction, actorUserId, expenseId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          existing.householdId,
          transaction,
        );
        if (actor.role !== 'OWNER' && existing.createdByMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the expense creator or household owner may void this expense',
          });
        }
        // Voiding an already-voided expense is idempotent (Business Rules 10.3)
        if (existing.status === 'VOIDED') {
          return { status: 200, body: this.mapExpense(existing) };
        }
        const now = new Date();
        const voided = await transaction.expense.update({
          where: { id: existing.id },
          data: {
            status: 'VOIDED',
            voidedAt: now,
            voidedByMemberId: actor.membershipId,
            version: { increment: 1 },
          },
          include: expenseInclude,
        });

        const affectedIds = [
          ...new Set([existing.payerMemberId, ...existing.splits.map((s) => s.memberId)]),
        ];
        await transaction.activityEvent.create({
          data: {
            householdId: existing.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'EXPENSE_VOIDED',
            entityType: 'EXPENSE',
            entityId: voided.id,
            metadata: {
              description: voided.description,
              amount_minor: Number(voided.amountMinor),
              currency: voided.currency,
            },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId: existing.householdId,
            eventType: 'EXPENSE_VOIDED',
            aggregateType: 'EXPENSE',
            aggregateId: voided.id,
            payload: {
              expense_id: voided.id,
              household_id: existing.householdId,
              affected_member_ids: affectedIds,
            },
          },
        });

        return { status: 200, body: this.mapExpense(voided) };
      },
    });
    return result.body;
  }

  private resolveSplitDto(totalMinor: bigint, split: ExpenseSplitInputDto) {
    return resolveExpenseSplits(totalMinor, {
      mode: split.mode,
      ...(split.member_ids ? { memberIds: split.member_ids } : {}),
      ...(split.allocations
        ? {
            allocations: split.allocations.map((a) => ({
              memberId: a.member_id,
              ...(a.amount_minor !== undefined ? { amountMinor: a.amount_minor } : {}),
              ...(a.percentage !== undefined ? { percentage: a.percentage } : {}),
              ...(a.shares !== undefined ? { shares: a.shares } : {}),
            })),
          }
        : {}),
    });
  }

  private async lockScopedExpense(
    transaction: Prisma.TransactionClient,
    actorUserId: string,
    expenseId: string,
  ): Promise<ExpenseRecord> {
    const locked = await transaction.$queryRaw<{ id: string }[]>`
      SELECT e.id
      FROM "expenses" e
      INNER JOIN "household_memberships" m
        ON m.household_id = e.household_id
       AND m.user_id = ${actorUserId}::uuid
       AND m.status = 'ACTIVE'
      WHERE e.id = ${expenseId}::uuid
      FOR UPDATE OF e
    `;
    if (!locked[0]) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Expense not found' });
    }
    return transaction.expense.findUniqueOrThrow({
      where: { id: expenseId },
      include: expenseInclude,
    });
  }

  private mapExpense(expense: ExpenseRecord): ExpenseDto {
    return {
      id: expense.id,
      household_id: expense.householdId,
      created_by_member_id: expense.createdByMemberId,
      description: expense.description,
      amount_minor: Number(expense.amountMinor),
      currency: expense.currency,
      payer_member_id: expense.payerMemberId,
      category: expense.category,
      occurred_at: expense.occurredAt.toISOString(),
      split_mode: expense.splitMode,
      note: expense.note,
      splits: expense.splits.map((s) => ({
        member_id: s.memberId,
        amount_minor: Number(s.amountMinor),
        input_value: s.inputValue ? s.inputValue.toString() : null,
      })),
      status: expense.status,
      voided_at: expense.voidedAt?.toISOString() ?? null,
      voided_by_member_id: expense.voidedByMemberId,
      created_at: expense.createdAt.toISOString(),
      version: expense.version,
    };
  }
}
