import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  addDaysToLocalDate,
  formatDateInTimeZone,
  localDateStringToDateOnly,
  resolveLocalDateTimeToUtc,
} from '../src/modules/responsibilities/domain/recurrence';
import { resolveExpenseSplits } from '../src/modules/expenses/domain/split-calculator';

const ids = {
  userA: '10000000-0000-4000-8000-00000000000a',
  userB: '10000000-0000-4000-8000-00000000000b',
  userC: '10000000-0000-4000-8000-00000000000c',
  userD: '10000000-0000-4000-8000-00000000000d',
  alpha: '20000000-0000-4000-8000-00000000000a',
  beta: '20000000-0000-4000-8000-00000000000b',
  alphaA: '30000000-0000-4000-8000-00000000000a',
  alphaB: '30000000-0000-4000-8000-00000000000b',
  alphaC: '30000000-0000-4000-8000-00000000000c',
  alphaDRemoved: '30000000-0000-4000-8000-00000000000d',
  betaD: '30000000-0000-4000-8000-00000000000e',
  pendingInvite: '40000000-0000-4000-8000-00000000000a',
  expiredInvite: '40000000-0000-4000-8000-00000000000b',
  taskDinner: '50000000-0000-4000-8000-000000000001',
  taskKitchen: '50000000-0000-4000-8000-000000000002',
  taskTrash: '50000000-0000-4000-8000-000000000003',
  taskGroceries: '50000000-0000-4000-8000-000000000004',
  taskClean: '50000000-0000-4000-8000-000000000005',
  taskBills: '50000000-0000-4000-8000-000000000006',
  awayJordan: '60000000-0000-4000-8000-000000000001',
} as const;

function uuidOf(prefix: string, n: number): string {
  return `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

async function main(): Promise<void> {
  if (!['local', 'test', 'preview'].includes(process.env['APP_ENV'] ?? 'local')) {
    throw new Error('Seed fixtures are restricted to local/test/preview environments');
  }
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  const now = new Date();
  const tz = 'America/New_York';
  const todayLocal = formatDateInTimeZone(now, tz);
  const removedAt = new Date(now.getTime() - 28 * 24 * 60 * 60 * 1000);
  const expiredCreatedAt = new Date(now.getTime() - 48 * 60 * 60 * 1000);
  const expiredAt = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  try {
    await prisma.$transaction(
      async (tx) => {
        // 1. Users
        for (const user of [
          {
            id: ids.userA,
            subject: 'development|fixture-a',
            email: 'maya@turntable.local',
            name: 'Maya Lin',
          },
          {
            id: ids.userB,
            subject: 'development|fixture-b',
            email: 'jordan@turntable.local',
            name: 'Jordan Park',
          },
          {
            id: ids.userC,
            subject: 'development|fixture-c',
            email: 'sam@turntable.local',
            name: 'Sam Rivera',
          },
          {
            id: ids.userD,
            subject: 'development|fixture-d',
            email: 'alex@turntable.local',
            name: 'Alex Outsider',
          },
        ]) {
          await tx.user.upsert({
            where: { id: user.id },
            create: {
              id: user.id,
              oidcSubject: user.subject,
              email: user.email,
              displayName: user.name,
            },
            update: { email: user.email, displayName: user.name },
          });
        }

        // 2. Households
        await tx.household.upsert({
          where: { id: ids.alpha },
          create: {
            id: ids.alpha,
            name: 'Maple St. Loft',
            timezone: tz,
            currency: 'USD',
            createdByUserId: ids.userA,
          },
          update: { name: 'Maple St. Loft', timezone: tz, currency: 'USD' },
        });
        await tx.household.upsert({
          where: { id: ids.beta },
          create: {
            id: ids.beta,
            name: 'Cedar Studio',
            timezone: 'UTC',
            currency: 'USD',
            createdByUserId: ids.userD,
          },
          update: { name: 'Cedar Studio', timezone: 'UTC', currency: 'USD' },
        });

        // 3. Memberships
        for (const membership of [
          {
            id: ids.alphaA,
            householdId: ids.alpha,
            userId: ids.userA,
            role: 'OWNER' as const,
            status: 'ACTIVE' as const,
            leftAt: null,
          },
          {
            id: ids.alphaB,
            householdId: ids.alpha,
            userId: ids.userB,
            role: 'MEMBER' as const,
            status: 'ACTIVE' as const,
            leftAt: null,
          },
          {
            id: ids.alphaC,
            householdId: ids.alpha,
            userId: ids.userC,
            role: 'MEMBER' as const,
            status: 'ACTIVE' as const,
            leftAt: null,
          },
          {
            id: ids.alphaDRemoved,
            householdId: ids.alpha,
            userId: ids.userD,
            role: 'MEMBER' as const,
            status: 'REMOVED' as const,
            leftAt: removedAt,
          },
          {
            id: ids.betaD,
            householdId: ids.beta,
            userId: ids.userD,
            role: 'OWNER' as const,
            status: 'ACTIVE' as const,
            leftAt: null,
          },
        ]) {
          await tx.householdMembership.upsert({
            where: {
              householdId_userId: {
                householdId: membership.householdId,
                userId: membership.userId,
              },
            },
            create: membership,
            update: {
              role: membership.role,
              status: membership.status,
              leftAt: membership.leftAt,
            },
          });
        }

        // 4. Invitations
        await tx.householdInvitation.upsert({
          where: { id: ids.pendingInvite },
          create: {
            id: ids.pendingInvite,
            householdId: ids.alpha,
            createdByMemberId: ids.alphaA,
            tokenHash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            invitedEmail: 'pending@turntable.local',
            status: 'PENDING',
            expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          },
          update: {
            invitedEmail: 'pending@turntable.local',
            status: 'PENDING',
            acceptedByUserId: null,
            acceptedAt: null,
            expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          },
        });
        await tx.householdInvitation.upsert({
          where: { id: ids.expiredInvite },
          create: {
            id: ids.expiredInvite,
            householdId: ids.alpha,
            createdByMemberId: ids.alphaA,
            tokenHash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            status: 'EXPIRED',
            createdAt: expiredCreatedAt,
            expiresAt: expiredAt,
          },
          update: {
            status: 'EXPIRED',
            acceptedByUserId: null,
            acceptedAt: null,
            expiresAt: expiredAt,
          },
        });

        // Clear previously seeded Alpha domain records so re-seeding is 100% deterministic
        await tx.swapRequest.deleteMany({ where: { householdId: ids.alpha } });
        await tx.taskOccurrence.deleteMany({ where: { householdId: ids.alpha } });
        await tx.taskRotationMember.deleteMany({
          where: { task: { householdId: ids.alpha } },
        });
        await tx.task.deleteMany({ where: { householdId: ids.alpha } });
        await tx.awayPeriod.deleteMany({ where: { householdId: ids.alpha } });
        await tx.expenseSplit.deleteMany({ where: { expense: { householdId: ids.alpha } } });
        await tx.expense.deleteMany({ where: { householdId: ids.alpha } });
        await tx.settlement.deleteMany({ where: { householdId: ids.alpha } });
        await tx.activityEvent.deleteMany({ where: { householdId: ids.alpha } });

        // 5. Notification preferences
        for (const memberId of [ids.alphaA, ids.alphaB, ids.alphaC]) {
          await tx.notificationPreference.upsert({
            where: { memberId },
            create: {
              memberId,
              pushEnabled: true,
              taskRemindersEnabled: true,
              swapEventsEnabled: true,
              expenseEventsEnabled: true,
              settlementEventsEnabled: true,
              quietHoursStart: new Date(Date.UTC(1970, 0, 1, 22, 30, 0)),
              quietHoursEnd: new Date(Date.UTC(1970, 0, 1, 7, 30, 0)),
            },
            update: {},
          });
        }

        // 6. Away period for Jordan next week (4 days)
        const awayStart = addDaysToLocalDate(todayLocal, 5);
        const awayEnd = addDaysToLocalDate(todayLocal, 8);
        await tx.awayPeriod.create({
          data: {
            id: ids.awayJordan,
            householdId: ids.alpha,
            memberId: ids.alphaB,
            startDate: localDateStringToDateOnly(awayStart),
            endDate: localDateStringToDateOnly(awayEnd),
            reason: 'Family visit in Boston',
          },
        });

        // 7. Tasks (90 days ago start)
        const start90 = addDaysToLocalDate(todayLocal, -85);
        const members = [ids.alphaA, ids.alphaB, ids.alphaC];
        const taskDefs = [
          {
            id: ids.taskDinner,
            title: 'Cook household dinner',
            description: 'Plan and cook dinner for everyone; note dietary updates in advance.',
            recurrenceRule: 'FREQ=DAILY',
            dueMode: 'TIME' as const,
            dueLocalTime: '19:00:00',
            strategy: 'ROUND_ROBIN' as const,
            fixed: null,
            rotation: [ids.alphaA, ids.alphaB, ids.alphaC],
            reminders: [60, 15],
          },
          {
            id: ids.taskKitchen,
            title: 'Kitchen reset & dishes',
            description: 'Run dishwasher, wipe counters, and clear the sink before bed.',
            recurrenceRule: 'FREQ=DAILY',
            dueMode: 'TIME' as const,
            dueLocalTime: '21:30:00',
            strategy: 'ROUND_ROBIN' as const,
            fixed: null,
            rotation: [ids.alphaB, ids.alphaC, ids.alphaA],
            reminders: [30],
          },
          {
            id: ids.taskTrash,
            title: 'Take out trash & recycling',
            description: 'Roll bins to curb on Tuesday and Friday mornings.',
            recurrenceRule: 'FREQ=WEEKLY;BYDAY=TU,FR',
            dueMode: 'TIME' as const,
            dueLocalTime: '08:00:00',
            strategy: 'ROUND_ROBIN' as const,
            fixed: null,
            rotation: [ids.alphaC, ids.alphaA, ids.alphaB],
            reminders: [60],
          },
          {
            id: ids.taskGroceries,
            title: 'Weekly grocery run',
            description: 'Restock shared staples, produce, coffee, and paper goods.',
            recurrenceRule: 'FREQ=WEEKLY;BYDAY=SA',
            dueMode: 'ALL_DAY' as const,
            dueLocalTime: null,
            strategy: 'ROUND_ROBIN' as const,
            fixed: null,
            rotation: [ids.alphaA, ids.alphaC, ids.alphaB],
            reminders: [120],
          },
          {
            id: ids.taskClean,
            title: 'Common area & bath clean',
            description: 'Vacuum living room, mop kitchen floor, and tidy shared bath.',
            recurrenceRule: 'FREQ=WEEKLY;BYDAY=SU',
            dueMode: 'TIME' as const,
            dueLocalTime: '15:00:00',
            strategy: 'ROUND_ROBIN' as const,
            fixed: null,
            rotation: [ids.alphaB, ids.alphaA, ids.alphaC],
            reminders: [60],
          },
          {
            id: ids.taskBills,
            title: 'Verify utility & fiber bills',
            description: 'Check monthly ConEd and fiber invoices and log shared splits.',
            recurrenceRule: 'FREQ=MONTHLY;BYMONTHDAY=1',
            dueMode: 'ALL_DAY' as const,
            dueLocalTime: null,
            strategy: 'FIXED' as const,
            fixed: ids.alphaA,
            rotation: [],
            reminders: [1440],
          },
        ];

        for (const td of taskDefs) {
          await tx.task.create({
            data: {
              id: td.id,
              householdId: ids.alpha,
              createdByMemberId: ids.alphaA,
              title: td.title,
              description: td.description,
              recurrenceRule: td.recurrenceRule,
              startLocalDate: localDateStringToDateOnly(start90),
              timezone: tz,
              dueMode: td.dueMode,
              dueLocalTime: td.dueLocalTime
                ? new Date(
                    Date.UTC(
                      1970,
                      0,
                      1,
                      Number(td.dueLocalTime.slice(0, 2)),
                      Number(td.dueLocalTime.slice(3, 5)),
                      0,
                    ),
                  )
                : null,
              assignmentStrategy: td.strategy,
              fixedAssigneeMemberId: td.fixed,
              reminderOffsetsMinutes: td.reminders,
              weight: 1,
            },
          });
          if (td.rotation.length > 0) {
            await tx.taskRotationMember.createMany({
              data: td.rotation.map((memberId, position) => ({
                taskId: td.id,
                memberId,
                position,
              })),
            });
          }
        }

        // 8. Materialize deterministic 90-day historical + 21-day upcoming occurrences
        let occSeq = 1;
        const dinnerFutureOccs: { id: string; localDate: string; dueAt: Date; assignee: string }[] =
          [];
        const dinnerPastOccs: { id: string; localDate: string; dueAt: Date; assignee: string }[] =
          [];

        // Daily tasks (Dinner + Kitchen) across -60..+20 days
        for (const td of [taskDefs[0]!, taskDefs[1]!]) {
          for (let offset = -60; offset <= 20; offset++) {
            const localDate = addDaysToLocalDate(todayLocal, offset);
            const dueAt = resolveLocalDateTimeToUtc(localDate, td.dueMode, td.dueLocalTime, tz);
            const idx =
              (((offset + 60) % td.rotation.length) + td.rotation.length) % td.rotation.length;
            let nominal = td.rotation[idx]!;
            if (localDate >= awayStart && localDate <= awayEnd && nominal === ids.alphaB) {
              nominal = td.rotation[(idx + 1) % td.rotation.length]!;
            }
            const occId = uuidOf('70000000', occSeq++);
            let current = nominal;
            let status: 'SCHEDULED' | 'COMPLETED' | 'SKIPPED' = 'SCHEDULED';
            let completedBy: string | null = null;
            let completedAt: Date | null = null;
            let skipReason: string | null = null;
            let isUserModified = false;

            if (offset < -1) {
              if (offset % 19 === 0) {
                status = 'SKIPPED';
                skipReason = 'Ordered takeout together';
              } else {
                status = 'COMPLETED';
                // Simulate a few covered occurrences so coverage analytics work
                if (td.id === ids.taskDinner && (offset === -14 || offset === -7)) {
                  current = nominal === ids.alphaA ? ids.alphaB : ids.alphaA;
                  isUserModified = true;
                }
                completedBy = current;
                // ~15% late completions, ~85% on-time
                const deltaMs = offset % 7 === 0 ? 45 * 60 * 1000 : -20 * 60 * 1000;
                completedAt = new Date(dueAt.getTime() + deltaMs);
              }
            } else if (offset === -1) {
              // Yesterday: leave kitchen reset overdue so overdue indicator is visible, dinner completed
              if (td.id === ids.taskDinner) {
                status = 'COMPLETED';
                completedBy = current;
                completedAt = new Date(dueAt.getTime() - 10 * 60 * 1000);
              } else {
                status = 'SCHEDULED';
              }
            } else if (offset === 0) {
              // Today: keep scheduled and actionable for immediate interaction
              status = 'SCHEDULED';
            }

            await tx.taskOccurrence.create({
              data: {
                id: occId,
                taskId: td.id,
                householdId: ids.alpha,
                localDate: localDateStringToDateOnly(localDate),
                dueAt,
                nominalAssigneeMemberId: nominal,
                currentAssigneeMemberId: current,
                status,
                completedByMemberId: completedBy,
                completedAt,
                skipReason,
                isUserModified,
              },
            });

            if (td.id === ids.taskDinner) {
              if (offset >= 1 && offset <= 5) {
                dinnerFutureOccs.push({ id: occId, localDate, dueAt, assignee: current });
              } else if (offset >= -15 && offset <= -5) {
                dinnerPastOccs.push({ id: occId, localDate, dueAt, assignee: current });
              }
            }
          }
        }

        // Weekly tasks across -84..+21 days
        for (const td of [taskDefs[2]!, taskDefs[3]!, taskDefs[4]!]) {
          const targetDows =
            td.id === ids.taskTrash ? [2, 5] : td.id === ids.taskGroceries ? [6] : [0];
          let turn = 0;
          for (let offset = -84; offset <= 21; offset++) {
            const localDate = addDaysToLocalDate(todayLocal, offset);
            const dow = localDateStringToDateOnly(localDate).getUTCDay();
            if (!targetDows.includes(dow)) continue;
            const dueAt = resolveLocalDateTimeToUtc(localDate, td.dueMode, td.dueLocalTime, tz);
            let nominal = td.rotation[turn % td.rotation.length]!;
            if (localDate >= awayStart && localDate <= awayEnd && nominal === ids.alphaB) {
              turn++;
              nominal = td.rotation[turn % td.rotation.length]!;
            }
            turn++;
            const occId = uuidOf('70000000', occSeq++);
            const isPast = dueAt.getTime() < now.getTime() - 24 * 60 * 60 * 1000;
            await tx.taskOccurrence.create({
              data: {
                id: occId,
                taskId: td.id,
                householdId: ids.alpha,
                localDate: localDateStringToDateOnly(localDate),
                dueAt,
                nominalAssigneeMemberId: nominal,
                currentAssigneeMemberId: nominal,
                status: isPast ? 'COMPLETED' : 'SCHEDULED',
                completedByMemberId: isPast ? nominal : null,
                completedAt: isPast ? new Date(dueAt.getTime() - 30 * 60 * 1000) : null,
              },
            });
          }
        }

        // Monthly bills task (past 3 months + next month)
        for (let mOffset = -2; mOffset <= 1; mOffset++) {
          const ref = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + mOffset, 1));
          const localDate = `${ref.getUTCFullYear()}-${String(ref.getUTCMonth() + 1).padStart(2, '0')}-01`;
          const dueAt = resolveLocalDateTimeToUtc(localDate, 'ALL_DAY', null, tz);
          const isPast = dueAt.getTime() < now.getTime();
          await tx.taskOccurrence.create({
            data: {
              id: uuidOf('70000000', occSeq++),
              taskId: ids.taskBills,
              householdId: ids.alpha,
              localDate: localDateStringToDateOnly(localDate),
              dueAt,
              nominalAssigneeMemberId: ids.alphaA,
              currentAssigneeMemberId: ids.alphaA,
              status: isPast ? 'COMPLETED' : 'SCHEDULED',
              completedByMemberId: isPast ? ids.alphaA : null,
              completedAt: isPast ? new Date(dueAt.getTime() - 2 * 60 * 60 * 1000) : null,
            },
          });
        }

        // 9. Swap & Cover Requests (2 pending interactive + 2 historical)
        const firstFuture = dinnerFutureOccs[0];
        const secondFuture = dinnerFutureOccs[1];
        const thirdFuture = dinnerFutureOccs[2];
        if (firstFuture && secondFuture && firstFuture.assignee !== secondFuture.assignee) {
          await tx.swapRequest.create({
            data: {
              id: uuidOf('80000000', 1),
              householdId: ids.alpha,
              type: 'SWAP',
              sourceOccurrenceId: secondFuture.id,
              targetOccurrenceId: firstFuture.id,
              requestedByMemberId: secondFuture.assignee,
              targetMemberId: firstFuture.assignee,
              status: 'PENDING',
              message: 'Working late that evening — mind swapping dinner nights?',
              expiresAt: new Date(
                Math.min(firstFuture.dueAt.getTime(), now.getTime() + 48 * 3600 * 1000),
              ),
            },
          });
        }
        if (thirdFuture) {
          const coverTarget = members.find((m) => m !== thirdFuture.assignee) ?? ids.alphaA;
          await tx.swapRequest.create({
            data: {
              id: uuidOf('80000000', 2),
              householdId: ids.alpha,
              type: 'COVER',
              sourceOccurrenceId: thirdFuture.id,
              targetOccurrenceId: null,
              requestedByMemberId: thirdFuture.assignee,
              targetMemberId: coverTarget,
              status: 'PENDING',
              message: 'Have an early flight — could you cover this one?',
              expiresAt: new Date(
                Math.min(thirdFuture.dueAt.getTime(), now.getTime() + 48 * 3600 * 1000),
              ),
            },
          });
        }
        if (dinnerPastOccs[0] && dinnerPastOccs[1]) {
          const hist1 = dinnerPastOccs[0];
          const hist2 = dinnerPastOccs[1];
          const other = members.find((m) => m !== hist1.assignee) ?? ids.alphaB;
          await tx.swapRequest.create({
            data: {
              id: uuidOf('80000000', 3),
              householdId: ids.alpha,
              type: 'COVER',
              sourceOccurrenceId: hist1.id,
              targetOccurrenceId: null,
              requestedByMemberId: hist1.assignee,
              targetMemberId: other,
              status: 'ACCEPTED',
              message: 'Thanks for covering while I was out!',
              expiresAt: hist1.dueAt,
              decidedByMemberId: other,
              decidedAt: new Date(hist1.dueAt.getTime() - 12 * 3600 * 1000),
              createdAt: new Date(hist1.dueAt.getTime() - 24 * 3600 * 1000),
            },
          });
          const other2 = members.find((m) => m !== hist2.assignee) ?? ids.alphaC;
          await tx.swapRequest.create({
            data: {
              id: uuidOf('80000000', 4),
              householdId: ids.alpha,
              type: 'COVER',
              sourceOccurrenceId: hist2.id,
              targetOccurrenceId: null,
              requestedByMemberId: hist2.assignee,
              targetMemberId: other2,
              status: 'DECLINED',
              message: 'Any chance you can take Thursday?',
              expiresAt: hist2.dueAt,
              decidedByMemberId: other2,
              decidedAt: new Date(hist2.dueAt.getTime() - 10 * 3600 * 1000),
              createdAt: new Date(hist2.dueAt.getTime() - 20 * 3600 * 1000),
            },
          });
        }

        // 10. Expenses across 90 days covering all 8 categories and all 4 split modes (+ 2 voided)
        const expenseTemplates: Array<{
          daysAgo: number;
          description: string;
          amountMinor: number;
          payer: string;
          category:
            | 'RENT'
            | 'UTILITIES'
            | 'INTERNET'
            | 'GROCERIES'
            | 'HOUSEHOLD_SUPPLIES'
            | 'DINING_SHARED'
            | 'TRANSPORT_SHARED'
            | 'OTHER';
          mode: 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES';
          note?: string;
          voided?: boolean;
        }> = [
          {
            daysAgo: 82,
            description: 'Monthly Loft Rent',
            amountMinor: 360000,
            payer: ids.alphaA,
            category: 'RENT',
            mode: 'PERCENTAGE',
            note: 'Master bedroom 40%, rooms B & C 30% each',
          },
          {
            daysAgo: 79,
            description: 'Trader Joe’s Weekly Run',
            amountMinor: 14280,
            payer: ids.alphaB,
            category: 'GROCERIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 75,
            description: 'ConEd Electric & Gas',
            amountMinor: 16840,
            payer: ids.alphaA,
            category: 'UTILITIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 72,
            description: 'Sonic Gigabit Fiber',
            amountMinor: 7500,
            payer: ids.alphaC,
            category: 'INTERNET',
            mode: 'EQUAL',
          },
          {
            daysAgo: 68,
            description: 'Costco Paper & Cleaning Bulk',
            amountMinor: 8950,
            payer: ids.alphaB,
            category: 'HOUSEHOLD_SUPPLIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 64,
            description: 'Friday Ramen Night',
            amountMinor: 9600,
            payer: ids.alphaC,
            category: 'DINING_SHARED',
            mode: 'EQUAL',
          },
          {
            daysAgo: 60,
            description: 'Farmers Market Produce',
            amountMinor: 6420,
            payer: ids.alphaA,
            category: 'GROCERIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 56,
            description: 'Airport Cab Split',
            amountMinor: 5400,
            payer: ids.alphaB,
            category: 'TRANSPORT_SHARED',
            mode: 'EXACT',
          },
          {
            daysAgo: 52,
            description: 'Monthly Loft Rent',
            amountMinor: 360000,
            payer: ids.alphaA,
            category: 'RENT',
            mode: 'PERCENTAGE',
          },
          {
            daysAgo: 49,
            description: 'Whole Foods Pantry Stock',
            amountMinor: 15890,
            payer: ids.alphaC,
            category: 'GROCERIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 45,
            description: 'ConEd Electric & Gas',
            amountMinor: 18420,
            payer: ids.alphaA,
            category: 'UTILITIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 43,
            description: 'Sonic Gigabit Fiber',
            amountMinor: 7500,
            payer: ids.alphaC,
            category: 'INTERNET',
            mode: 'EQUAL',
          },
          {
            daysAgo: 40,
            description: 'Dishwasher Pods & Sponges',
            amountMinor: 3240,
            payer: ids.alphaA,
            category: 'HOUSEHOLD_SUPPLIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 37,
            description: 'Duplicate Coffee Entry',
            amountMinor: 4200,
            payer: ids.alphaB,
            category: 'GROCERIES',
            mode: 'EQUAL',
            voided: true,
            note: 'Logged twice by mistake',
          },
          {
            daysAgo: 35,
            description: 'Sunday Dim Sum Brunch',
            amountMinor: 11250,
            payer: ids.alphaB,
            category: 'DINING_SHARED',
            mode: 'SHARES',
          },
          {
            daysAgo: 32,
            description: 'Trader Joe’s Groceries',
            amountMinor: 12940,
            payer: ids.alphaA,
            category: 'GROCERIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 28,
            description: 'Water Filter Replacement Pack',
            amountMinor: 4800,
            payer: ids.alphaC,
            category: 'HOUSEHOLD_SUPPLIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 24,
            description: 'Monthly Loft Rent',
            amountMinor: 360000,
            payer: ids.alphaA,
            category: 'RENT',
            mode: 'PERCENTAGE',
            note: 'Standard 40/30/30 split',
          },
          {
            daysAgo: 21,
            description: 'Whole Foods Produce & Dairy',
            amountMinor: 16450,
            payer: ids.alphaB,
            category: 'GROCERIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 19,
            description: 'ConEd Electric & Gas',
            amountMinor: 19860,
            payer: ids.alphaA,
            category: 'UTILITIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 17,
            description: 'Sonic Gigabit Fiber',
            amountMinor: 7500,
            payer: ids.alphaC,
            category: 'INTERNET',
            mode: 'EQUAL',
          },
          {
            daysAgo: 15,
            description: 'Hardware Store Lightbulbs',
            amountMinor: 2980,
            payer: ids.alphaB,
            category: 'OTHER',
            mode: 'EQUAL',
          },
          {
            daysAgo: 13,
            description: 'Trader Joe’s Weekly Run',
            amountMinor: 13875,
            payer: ids.alphaC,
            category: 'GROCERIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 11,
            description: 'Shared Lyft from Concert',
            amountMinor: 4650,
            payer: ids.alphaA,
            category: 'TRANSPORT_SHARED',
            mode: 'EQUAL',
          },
          {
            daysAgo: 9,
            description: 'House Dinner Tacos & Drinks',
            amountMinor: 8400,
            payer: ids.alphaB,
            category: 'DINING_SHARED',
            mode: 'SHARES',
          },
          {
            daysAgo: 7,
            description: 'Costco Toilet Paper & Soap',
            amountMinor: 7260,
            payer: ids.alphaA,
            category: 'HOUSEHOLD_SUPPLIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 5,
            description: 'Wrong Amount Dinner Draft',
            amountMinor: 6100,
            payer: ids.alphaC,
            category: 'DINING_SHARED',
            mode: 'EQUAL',
            voided: true,
          },
          {
            daysAgo: 4,
            description: 'Farmers Market & Bakery',
            amountMinor: 7830,
            payer: ids.alphaA,
            category: 'GROCERIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 2,
            description: 'Trader Joe’s Midweek Top-up',
            amountMinor: 9420,
            payer: ids.alphaB,
            category: 'GROCERIES',
            mode: 'EQUAL',
          },
          {
            daysAgo: 1,
            description: 'Wood-Fired Pizza Night',
            amountMinor: 6900,
            payer: ids.alphaC,
            category: 'DINING_SHARED',
            mode: 'EQUAL',
            note: 'Movie night in the loft',
          },
        ];

        let expSeq = 1;
        for (const item of expenseTemplates) {
          const occurredAt = new Date(now.getTime() - item.daysAgo * 24 * 60 * 60 * 1000);
          const expId = uuidOf('90000000', expSeq++);
          const total = BigInt(item.amountMinor);
          const resolved =
            item.mode === 'PERCENTAGE'
              ? resolveExpenseSplits(total, {
                  mode: 'PERCENTAGE',
                  allocations: [
                    { memberId: ids.alphaA, percentage: 40 },
                    { memberId: ids.alphaB, percentage: 30 },
                    { memberId: ids.alphaC, percentage: 30 },
                  ],
                })
              : item.mode === 'SHARES'
                ? resolveExpenseSplits(total, {
                    mode: 'SHARES',
                    allocations: [
                      { memberId: ids.alphaA, shares: 1 },
                      { memberId: ids.alphaB, shares: 2 },
                      { memberId: ids.alphaC, shares: 1 },
                    ],
                  })
                : item.mode === 'EXACT'
                  ? resolveExpenseSplits(total, {
                      mode: 'EXACT',
                      allocations: [
                        { memberId: ids.alphaA, amountMinor: 2700 },
                        { memberId: ids.alphaB, amountMinor: 2700 },
                      ],
                    })
                  : resolveExpenseSplits(total, {
                      mode: 'EQUAL',
                      memberIds: members,
                    });

          await tx.expense.create({
            data: {
              id: expId,
              householdId: ids.alpha,
              createdByMemberId: item.payer,
              payerMemberId: item.payer,
              description: item.description,
              amountMinor: total,
              currency: 'USD',
              category: item.category,
              occurredAt,
              splitMode: item.mode,
              note: item.note ?? null,
              status: item.voided ? 'VOIDED' : 'ACTIVE',
              voidedAt: item.voided ? new Date(occurredAt.getTime() + 3600 * 1000) : null,
              voidedByMemberId: item.voided ? item.payer : null,
              splits: {
                create: resolved.map((s) => ({
                  memberId: s.memberId,
                  amountMinor: s.amountMinor,
                  inputValue: s.inputValue,
                })),
              },
            },
          });
        }

        // 11. Settlements (3 active + 1 voided, leaving realistic current balances)
        const settlementsSeed = [
          {
            id: uuidOf('a0000000', 1),
            payer: ids.alphaB,
            receiver: ids.alphaA,
            amountMinor: 110000n,
            daysAgo: 50,
            note: 'Rent & utilities transfer',
            voided: false,
          },
          {
            id: uuidOf('a0000000', 2),
            payer: ids.alphaC,
            receiver: ids.alphaA,
            amountMinor: 115000n,
            daysAgo: 48,
            note: 'Monthly share via Zelle',
            voided: false,
          },
          {
            id: uuidOf('a0000000', 3),
            payer: ids.alphaB,
            receiver: ids.alphaA,
            amountMinor: 120000n,
            daysAgo: 20,
            note: 'Rent transfer',
            voided: false,
          },
          {
            id: uuidOf('a0000000', 4),
            payer: ids.alphaC,
            receiver: ids.alphaA,
            amountMinor: 100000n,
            daysAgo: 18,
            note: 'Rent transfer',
            voided: false,
          },
          {
            id: uuidOf('a0000000', 5),
            payer: ids.alphaB,
            receiver: ids.alphaC,
            amountMinor: 1500n,
            daysAgo: 14,
            note: 'Test transfer voided',
            voided: true,
          },
        ];

        for (const s of settlementsSeed) {
          const settledAt = new Date(now.getTime() - s.daysAgo * 24 * 60 * 60 * 1000);
          await tx.settlement.create({
            data: {
              id: s.id,
              householdId: ids.alpha,
              payerMemberId: s.payer,
              receiverMemberId: s.receiver,
              amountMinor: s.amountMinor,
              currency: 'USD',
              settledAt,
              note: s.note,
              createdByMemberId: s.payer,
              status: s.voided ? 'VOIDED' : 'ACTIVE',
              voidedAt: s.voided ? new Date(settledAt.getTime() + 1800 * 1000) : null,
              voidedByMemberId: s.voided ? s.payer : null,
            },
          });
        }

        // 12. Activity feed entries
        await tx.activityEvent.createMany({
          data: [
            {
              householdId: ids.alpha,
              actorMemberId: ids.alphaA,
              eventType: 'HOUSEHOLD_CREATED',
              entityType: 'HOUSEHOLD',
              entityId: ids.alpha,
              metadata: { name: 'Maple St. Loft' },
              createdAt: new Date(now.getTime() - 85 * 24 * 3600 * 1000),
            },
            {
              householdId: ids.alpha,
              actorMemberId: ids.alphaB,
              eventType: 'AWAY_PERIOD_CREATED',
              entityType: 'AWAY_PERIOD',
              entityId: ids.awayJordan,
              metadata: {
                start_date: awayStart,
                end_date: awayEnd,
                reason: 'Family visit in Boston',
              },
              createdAt: new Date(now.getTime() - 3 * 24 * 3600 * 1000),
            },
            {
              householdId: ids.alpha,
              actorMemberId: ids.alphaB,
              eventType: 'EXPENSE_CREATED',
              entityType: 'EXPENSE',
              entityId: uuidOf('90000000', 29),
              metadata: {
                description: 'Trader Joe’s Midweek Top-up',
                amount_minor: 9420,
                currency: 'USD',
                category: 'GROCERIES',
              },
              createdAt: new Date(now.getTime() - 2 * 24 * 3600 * 1000),
            },
            {
              householdId: ids.alpha,
              actorMemberId: ids.alphaC,
              eventType: 'EXPENSE_CREATED',
              entityType: 'EXPENSE',
              entityId: uuidOf('90000000', 30),
              metadata: {
                description: 'Wood-Fired Pizza Night',
                amount_minor: 6900,
                currency: 'USD',
                category: 'DINING_SHARED',
              },
              createdAt: new Date(now.getTime() - 20 * 3600 * 1000),
            },
            {
              householdId: ids.alpha,
              actorMemberId: ids.alphaA,
              eventType: 'TASK_OCCURRENCE_COMPLETED',
              entityType: 'TASK_OCCURRENCE',
              entityId: null,
              metadata: { task_title: 'Cook household dinner', on_time: true },
              createdAt: new Date(now.getTime() - 16 * 3600 * 1000),
            },
            {
              householdId: ids.alpha,
              actorMemberId: ids.alphaB,
              eventType: 'SWAP_REQUESTED',
              entityType: 'SWAP_REQUEST',
              entityId: uuidOf('80000000', 1),
              metadata: {
                type: 'SWAP',
                message: 'Working late that evening — mind swapping dinner nights?',
              },
              createdAt: new Date(now.getTime() - 4 * 3600 * 1000),
            },
          ],
        });
      },
      { timeout: 60_000, maxWait: 15_000 },
    );

    process.stdout.write('TurnTable full deterministic 90-day local fixtures are ready.\n');
  } finally {
    await prisma.$disconnect();
  }
}

void main();
