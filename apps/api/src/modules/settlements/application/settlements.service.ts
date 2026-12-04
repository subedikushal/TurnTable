import {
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
import type {
  BalancesResponseDto,
  CreateSettlementRequestDto,
  SettlementDto,
  SettlementListResponseDto,
  SettlementSuggestionsResponseDto,
} from '../api/settlements.dto';
import {
  computeMemberNets,
  computeSettlementSuggestions,
  type MemberNetBalance,
  type SuggestedTransfer,
} from '../domain/balance-engine';

interface HouseholdBalanceState {
  currency: string;
  asOf: Date;
  nets: MemberNetBalance[];
  suggestions: SuggestedTransfer[];
  memberDirectory: Map<string, { displayName: string; status: 'ACTIVE' | 'LEFT' | 'REMOVED' }>;
}

@Injectable()
export class SettlementsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(HouseholdAuthorizationService)
    private readonly authorization: HouseholdAuthorizationService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  async getBalances(actorUserId: string, householdId: string): Promise<BalancesResponseDto> {
    const actor = await this.authorization.requireActiveMembership(actorUserId, householdId);
    const state = await this.loadHouseholdBalanceState(this.prisma, householdId);

    const visibleNets = state.nets.filter((n) => {
      const info = state.memberDirectory.get(n.memberId);
      return info?.status === 'ACTIVE' || n.netMinor !== 0n;
    });

    const myNet = state.nets.find((n) => n.memberId === actor.membershipId)?.netMinor ?? 0n;

    return {
      household_id: householdId,
      currency: state.currency,
      as_of: state.asOf.toISOString(),
      my_net_minor: Number(myNet),
      member_nets: visibleNets.map((n) => {
        const info = state.memberDirectory.get(n.memberId);
        return {
          member_id: n.memberId,
          display_name: info?.displayName ?? 'Former Member',
          status: info?.status ?? 'REMOVED',
          paid_minor: Number(n.paidMinor),
          allocated_minor: Number(n.allocatedMinor),
          settlements_paid_minor: Number(n.settlementsPaidMinor),
          settlements_received_minor: Number(n.settlementsReceivedMinor),
          net_minor: Number(n.netMinor),
        };
      }),
    };
  }

  async getSettlementSuggestions(
    actorUserId: string,
    householdId: string,
  ): Promise<SettlementSuggestionsResponseDto> {
    await this.authorization.requireActiveMembership(actorUserId, householdId);
    const state = await this.loadHouseholdBalanceState(this.prisma, householdId);
    return {
      household_id: householdId,
      currency: state.currency,
      as_of: state.asOf.toISOString(),
      suggestions: state.suggestions.map((s) => ({
        payer_member_id: s.payerMemberId,
        payer_display_name:
          state.memberDirectory.get(s.payerMemberId)?.displayName ?? 'Former Member',
        receiver_member_id: s.receiverMemberId,
        receiver_display_name:
          state.memberDirectory.get(s.receiverMemberId)?.displayName ?? 'Former Member',
        amount_minor: Number(s.amountMinor),
      })),
    };
  }

  async createSettlement(
    actorUserId: string,
    householdId: string,
    idempotencyKey: string,
    request: CreateSettlementRequestDto,
  ): Promise<SettlementDto> {
    this.idempotency.assertKey(idempotencyKey);
    if (request.payer_member_id === request.receiver_member_id) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'Payer and receiver must be different household members',
        errors: [{ field: 'receiver_member_id', reason: 'self_settlement' }],
      });
    }
    const settledAt = new Date(request.settled_at);
    if (Number.isNaN(settledAt.getTime())) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'settled_at must be a valid RFC 3339 timestamp',
        errors: [{ field: 'settled_at', reason: 'invalid_date' }],
      });
    }
    const normalizedCurrency = request.currency.toUpperCase();
    const logicalRequest = {
      household_id: householdId,
      payer_member_id: request.payer_member_id,
      receiver_member_id: request.receiver_member_id,
      amount_minor: request.amount_minor,
      currency: normalizedCurrency,
      settled_at: settledAt.toISOString(),
      note: request.note?.trim() || null,
    };

    const result = await this.idempotency.execute<SettlementDto>({
      actorUserId,
      operationScope: 'settlements.create',
      idempotencyKey,
      logicalRequest,
      work: async (transaction) => {
        await this.lockHousehold(transaction, householdId);
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          householdId,
          transaction,
        );
        const isInvolved =
          actor.membershipId === request.payer_member_id ||
          actor.membershipId === request.receiver_member_id;
        if (!isInvolved && actor.role !== 'OWNER') {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only an involved member or household owner may record this settlement',
          });
        }

        const state = await this.loadHouseholdBalanceState(transaction, householdId);
        if (state.currency !== normalizedCurrency) {
          throw new UnprocessableEntityException({
            code: 'VALIDATION_ERROR',
            message: `Settlement currency ${normalizedCurrency} must match household currency ${state.currency}`,
            errors: [{ field: 'currency', reason: 'currency_mismatch' }],
          });
        }

        const matchingSuggestion = state.suggestions.find(
          (s) =>
            s.payerMemberId === request.payer_member_id &&
            s.receiverMemberId === request.receiver_member_id,
        );
        const requestedMinor = BigInt(request.amount_minor);
        if (!matchingSuggestion || requestedMinor > matchingSuggestion.amountMinor) {
          const maxAllowed = matchingSuggestion ? Number(matchingSuggestion.amountMinor) : 0;
          throw new UnprocessableEntityException({
            code: 'SETTLEMENT_EXCEEDS_SUGGESTION',
            message: `Requested settlement ${request.amount_minor} exceeds current suggested transfer ${maxAllowed}`,
            errors: [{ field: 'amount_minor', reason: 'exceeds_suggestion' }],
          });
        }

        const created = await transaction.settlement.create({
          data: {
            householdId,
            payerMemberId: request.payer_member_id,
            receiverMemberId: request.receiver_member_id,
            amountMinor: requestedMinor,
            currency: normalizedCurrency,
            settledAt,
            note: logicalRequest.note,
            createdByMemberId: actor.membershipId,
          },
        });

        await transaction.activityEvent.create({
          data: {
            householdId,
            actorMemberId: actor.membershipId,
            eventType: 'SETTLEMENT_RECORDED',
            entityType: 'SETTLEMENT',
            entityId: created.id,
            metadata: {
              payer_member_id: created.payerMemberId,
              receiver_member_id: created.receiverMemberId,
              amount_minor: Number(created.amountMinor),
              currency: created.currency,
            },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId,
            eventType: 'SETTLEMENT_RECORDED',
            aggregateType: 'SETTLEMENT',
            aggregateId: created.id,
            payload: {
              settlement_id: created.id,
              involved_member_ids: [created.payerMemberId, created.receiverMemberId],
            },
          },
        });

        return { status: 200, body: this.mapSettlement(created) };
      },
    });
    return result.body;
  }

  async listSettlements(
    actorUserId: string,
    householdId: string,
    query: { after?: string; limit?: string; from?: string; to?: string },
  ): Promise<SettlementListResponseDto> {
    await this.authorization.requireActiveMembership(actorUserId, householdId);
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId } });
    const limit = parsePageLimit(query.limit);
    const cursor = decodeCursor(query.after);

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

    const where: Prisma.SettlementWhereInput = {
      householdId,
      ...(fromInstant || toInstant
        ? {
            settledAt: {
              ...(fromInstant ? { gte: fromInstant } : {}),
              ...(toInstant ? { lte: toInstant } : {}),
            },
          }
        : {}),
      ...(cursor
        ? {
            OR: [
              { settledAt: { lt: cursor.timestamp } },
              { settledAt: cursor.timestamp, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await this.prisma.settlement.findMany({
      where,
      orderBy: [{ settledAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const last = slice[slice.length - 1];

    return {
      items: slice.map((row) => this.mapSettlement(row)),
      page: {
        next_cursor: hasMore && last ? encodeCursor(last.settledAt, last.id) : null,
      },
    };
  }

  async voidSettlement(
    actorUserId: string,
    settlementId: string,
    idempotencyKey: string,
  ): Promise<SettlementDto> {
    this.idempotency.assertKey(idempotencyKey);
    const result = await this.idempotency.execute<SettlementDto>({
      actorUserId,
      operationScope: 'settlements.void',
      idempotencyKey,
      logicalRequest: { settlement_id: settlementId },
      work: async (transaction) => {
        const locked = await transaction.$queryRaw<{ id: string }[]>`
          SELECT s.id
          FROM "settlements" s
          INNER JOIN "household_memberships" m
            ON m.household_id = s.household_id
           AND m.user_id = ${actorUserId}::uuid
           AND m.status = 'ACTIVE'
          WHERE s.id = ${settlementId}::uuid
          FOR UPDATE OF s
        `;
        if (!locked[0]) {
          throw new NotFoundException({ code: 'NOT_FOUND', message: 'Settlement not found' });
        }
        const existing = await transaction.settlement.findUniqueOrThrow({
          where: { id: settlementId },
        });
        const actor = await this.authorization.requireActiveMembership(
          actorUserId,
          existing.householdId,
          transaction,
        );
        if (actor.role !== 'OWNER' && existing.createdByMemberId !== actor.membershipId) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Only the settlement creator or household owner may void this settlement',
          });
        }
        if (existing.status === 'VOIDED') {
          return { status: 200, body: this.mapSettlement(existing) };
        }
        const now = new Date();
        const voided = await transaction.settlement.update({
          where: { id: existing.id },
          data: {
            status: 'VOIDED',
            voidedAt: now,
            voidedByMemberId: actor.membershipId,
            version: { increment: 1 },
          },
        });
        await transaction.activityEvent.create({
          data: {
            householdId: existing.householdId,
            actorMemberId: actor.membershipId,
            eventType: 'SETTLEMENT_VOIDED',
            entityType: 'SETTLEMENT',
            entityId: voided.id,
            metadata: {
              payer_member_id: voided.payerMemberId,
              receiver_member_id: voided.receiverMemberId,
              amount_minor: Number(voided.amountMinor),
              currency: voided.currency,
            },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            householdId: existing.householdId,
            eventType: 'SETTLEMENT_VOIDED',
            aggregateType: 'SETTLEMENT',
            aggregateId: voided.id,
            payload: {
              settlement_id: voided.id,
              involved_member_ids: [voided.payerMemberId, voided.receiverMemberId],
            },
          },
        });
        return { status: 200, body: this.mapSettlement(voided) };
      },
    });
    return result.body;
  }

  async loadHouseholdBalanceState(
    client: PrismaService | Prisma.TransactionClient,
    householdId: string,
  ): Promise<HouseholdBalanceState> {
    const asOf = new Date();
    const [household, memberships, activeExpenses, activeSettlements] = await Promise.all([
      client.household.findUniqueOrThrow({
        where: { id: householdId },
        select: { currency: true },
      }),
      client.householdMembership.findMany({
        where: { householdId },
        include: { user: { select: { displayName: true } } },
      }),
      client.expense.findMany({
        where: { householdId, status: 'ACTIVE' },
        select: {
          payerMemberId: true,
          amountMinor: true,
          splits: { select: { memberId: true, amountMinor: true } },
        },
      }),
      client.settlement.findMany({
        where: { householdId, status: 'ACTIVE' },
        select: {
          payerMemberId: true,
          receiverMemberId: true,
          amountMinor: true,
        },
      }),
    ]);

    const memberDirectory = new Map(
      memberships.map((m) => [m.id, { displayName: m.user.displayName, status: m.status }]),
    );
    const nets = computeMemberNets(
      memberships.map((m) => m.id),
      activeExpenses,
      activeSettlements,
    );
    const suggestions = computeSettlementSuggestions(nets);

    return {
      currency: household.currency,
      asOf,
      nets,
      suggestions,
      memberDirectory,
    };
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

  private mapSettlement(s: {
    id: string;
    householdId: string;
    payerMemberId: string;
    receiverMemberId: string;
    amountMinor: bigint;
    currency: string;
    settledAt: Date;
    note: string | null;
    createdByMemberId: string;
    status: 'ACTIVE' | 'VOIDED';
    voidedAt: Date | null;
    voidedByMemberId: string | null;
    createdAt: Date;
    version: number;
  }): SettlementDto {
    return {
      id: s.id,
      household_id: s.householdId,
      payer_member_id: s.payerMemberId,
      receiver_member_id: s.receiverMemberId,
      amount_minor: Number(s.amountMinor),
      currency: s.currency,
      settled_at: s.settledAt.toISOString(),
      note: s.note,
      created_by_member_id: s.createdByMemberId,
      status: s.status,
      voided_at: s.voidedAt?.toISOString() ?? null,
      voided_by_member_id: s.voidedByMemberId,
      created_at: s.createdAt.toISOString(),
      version: s.version,
    };
  }
}
