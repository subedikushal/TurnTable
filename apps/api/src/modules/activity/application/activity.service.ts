import { Inject, Injectable } from '@nestjs/common';
import { decodeCursor, encodeCursor, parsePageLimit } from '../../../common/http/cursor';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { HouseholdAuthorizationService } from '../../households/application/household-authorization.service';
import type { ActivityListResponseDto } from '../api/activity.dto';

@Injectable()
export class ActivityService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(HouseholdAuthorizationService)
    private readonly authorization: HouseholdAuthorizationService,
  ) {}

  async listActivity(
    actorUserId: string,
    householdId: string,
    query: { after?: string; limit?: string; event_type?: string },
  ): Promise<ActivityListResponseDto> {
    await this.authorization.requireActiveMembership(actorUserId, householdId);
    const limit = parsePageLimit(query.limit);
    const cursor = decodeCursor(query.after);

    const where: Prisma.ActivityEventWhereInput = {
      householdId,
      ...(query.event_type ? { eventType: query.event_type } : {}),
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.timestamp } },
              { createdAt: cursor.timestamp, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await this.prisma.activityEvent.findMany({
      where,
      include: {
        actor: {
          select: {
            id: true,
            user: { select: { displayName: true, avatarUrl: true } },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const last = slice[slice.length - 1];

    return {
      items: slice.map((row) => ({
        id: row.id,
        household_id: row.householdId,
        actor_member_id: row.actorMemberId,
        actor: row.actor
          ? {
              id: row.actor.id,
              display_name: row.actor.user.displayName,
              avatar_url: row.actor.user.avatarUrl,
            }
          : null,
        event_type: row.eventType,
        entity_type: row.entityType,
        entity_id: row.entityId,
        metadata: (row.metadata as Record<string, unknown> | null) ?? {},
        created_at: row.createdAt.toISOString(),
      })),
      page: {
        next_cursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
      },
    };
  }
}
