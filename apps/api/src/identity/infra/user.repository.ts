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
          ...(principal.avatarUrl ? { avatarUrl: principal.avatarUrl } : {}),
        },
        update: principal.email ? { email: principal.email } : {},
        include: activeMembershipsInclude,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        user = await this.prisma.user.findUniqueOrThrow({
          where: { oidcSubject: principal.subject },
          include: activeMembershipsInclude,
        });
      } else {
        throw error;
      }
    }

    // Backfill provider avatar (e.g. Google profile photo) only if user has not set one yet
    if (!user.avatarUrl && principal.avatarUrl) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { avatarUrl: principal.avatarUrl },
        include: activeMembershipsInclude,
      });
    }

    return {
      user: {
        id: user.id,
        display_name: user.displayName,
        email: user.email,
        avatar_url: user.avatarUrl ?? null,
      },
      memberships: user.memberships.map((membership) => ({
        id: membership.id,
        household_id: membership.householdId,
        role: membership.role,
        status: membership.status,
      })),
    };
  }

  async updateProfile(
    principal: AuthPrincipal,
    patch: { displayName?: string; avatarUrl?: string | null },
  ): Promise<MeResponseDto> {
    const resolved = await this.resolve(principal);
    const updated = await this.prisma.user.update({
      where: { id: resolved.user.id },
      data: {
        ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
        ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
      },
      include: activeMembershipsInclude,
    });
    return {
      user: {
        id: updated.id,
        display_name: updated.displayName,
        email: updated.email,
        avatar_url: updated.avatarUrl ?? null,
      },
      memberships: updated.memberships.map((membership) => ({
        id: membership.id,
        household_id: membership.householdId,
        role: membership.role,
        status: membership.status,
      })),
    };
  }
}
