import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import type { AuthPrincipal } from '../domain/auth-principal';
import type { MeResponseDto } from '../api/me.dto';
import { PrismaService } from '../../infrastructure/database/prisma.service';

const activeMembershipsInclude = {
  memberships: {
    where: { status: 'ACTIVE' as const },
    orderBy: { joinedAt: 'asc' as const },
    select: { id: true, householdId: true, role: true, status: true },
  },
} satisfies Prisma.UserInclude;

@Injectable()
export class UserRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async resolve(principal: AuthPrincipal): Promise<MeResponseDto> {
    const fallbackName = principal.email?.split('@')[0] ?? 'TurnTable member';
    let user;
    try {
      user = await this.prisma.user.upsert({
        where: { oidcSubject: principal.subject },
        create: {
          oidcSubject: principal.subject,
          displayName: principal.displayName?.trim() || fallbackName,
          ...(principal.email ? { email: principal.email } : {}),
        },
        update: principal.email ? { email: principal.email } : {},
        include: activeMembershipsInclude,
      });
    } catch (error) {
      // Handle concurrent first-ever requests for a brand-new OIDC subject gracefully
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        user = await this.prisma.user.findUniqueOrThrow({
          where: { oidcSubject: principal.subject },
          include: activeMembershipsInclude,
        });
      } else {
        throw error;
      }
    }

    return {
      user: { id: user.id, display_name: user.displayName, email: user.email },
      memberships: user.memberships.map((membership) => ({
        id: membership.id,
        household_id: membership.householdId,
        role: membership.role,
        status: membership.status,
      })),
    };
  }

  async updateDisplayName(principal: AuthPrincipal, displayName: string): Promise<MeResponseDto> {
    const resolved = await this.resolve(principal);
    const updated = await this.prisma.user.update({
      where: { id: resolved.user.id },
      data: { displayName: displayName.trim() },
      include: activeMembershipsInclude,
    });
    return {
      user: { id: updated.id, display_name: updated.displayName, email: updated.email },
      memberships: updated.memberships.map((membership) => ({
        id: membership.id,
        household_id: membership.householdId,
        role: membership.role,
        status: membership.status,
      })),
    };
  }
}
