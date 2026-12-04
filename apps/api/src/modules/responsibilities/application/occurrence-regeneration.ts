import type { Prisma } from '../../../generated/prisma/client';
import {
  addDaysToLocalDate,
  dateOnlyToLocalDateString,
  expandRecurrenceLocalDates,
  formatDateInTimeZone,
  formatTimeColumn,
  localDateStringToDateOnly,
  planOccurrenceAssignments,
  type AwayWindow,
} from '../domain/recurrence';

const HORIZON_DAYS = 60;

const taskInclude = {
  rotationMembers: { orderBy: { position: 'asc' as const } },
} satisfies Prisma.TaskInclude;

export type TaskWithRotation = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

export async function regenerateTaskOccurrencesInTx(
  transaction: Prisma.TransactionClient,
  task: TaskWithRotation,
  now: Date,
): Promise<{ preservedModifiedCount: number }> {
  const todayInTaskZone = formatDateInTimeZone(now, task.timezone);
  const horizonEnd = addDaysToLocalDate(todayInTaskZone, HORIZON_DAYS);
  const startLocal = dateOnlyToLocalDateString(task.startLocalDate);

  const existing = await transaction.taskOccurrence.findMany({
    where: { taskId: task.id },
    orderBy: [{ localDate: 'asc' }, { dueAt: 'asc' }],
  });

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

  const plan = planOccurrenceAssignments({
    localDates: candidateDates,
    dueMode: task.dueMode,
    dueLocalTime: formatTimeColumn(task.dueLocalTime),
    timeZone: task.timezone,
    assignmentStrategy: task.assignmentStrategy,
    fixedAssigneeMemberId: task.fixedAssigneeMemberId,
    rotationMemberIds: rotationIds,
    activeMemberIds,
    awayPeriods,
    initialCursorPosition: initialCursor,
  });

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

export async function handleMemberRemovedOccurrencesInTx(
  transaction: Prisma.TransactionClient,
  householdId: string,
  removedMemberId: string,
  now: Date,
): Promise<void> {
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

  const activeTasks = await transaction.task.findMany({
    where: { householdId, status: 'ACTIVE' },
    include: taskInclude,
  });
  for (const task of activeTasks) {
    await regenerateTaskOccurrencesInTx(transaction, task, now);
  }
}
