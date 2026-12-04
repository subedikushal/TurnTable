import { describe, expect, it } from 'vitest';
import {
  expandRecurrenceLocalDates,
  planOccurrenceAssignments,
  resolveLocalDateTimeToUtc,
} from './recurrence';

describe('Responsibility recurrence and rotation engine', () => {
  it('AC-TSK-001 assigns A, B, C, A, B, C across six daily occurrences', () => {
    const dates = expandRecurrenceLocalDates('2026-08-10', 'FREQ=DAILY;COUNT=6', '2026-09-10');
    expect(dates).toEqual([
      '2026-08-10',
      '2026-08-11',
      '2026-08-12',
      '2026-08-13',
      '2026-08-14',
      '2026-08-15',
    ]);
    const plan = planOccurrenceAssignments({
      localDates: dates,
      dueMode: 'TIME',
      dueLocalTime: '19:00',
      timeZone: 'America/New_York',
      assignmentStrategy: 'ROUND_ROBIN',
      fixedAssigneeMemberId: null,
      rotationMemberIds: ['A', 'B', 'C'],
      activeMemberIds: new Set(['A', 'B', 'C']),
      awayPeriods: [],
      initialCursorPosition: 0,
    });
    expect(plan.items.map((item) => item.nominalAssigneeMemberId)).toEqual([
      'A',
      'B',
      'C',
      'A',
      'B',
      'C',
    ]);
    expect(plan.nextCursorPosition).toBe(0);
  });

  it('AC-TSK-002 skips away member without consuming turn and advances after actual assignee', () => {
    const dates = expandRecurrenceLocalDates('2026-08-10', 'FREQ=DAILY;COUNT=4', '2026-09-10');
    const plan = planOccurrenceAssignments({
      localDates: dates,
      dueMode: 'ALL_DAY',
      dueLocalTime: null,
      timeZone: 'America/New_York',
      assignmentStrategy: 'ROUND_ROBIN',
      fixedAssigneeMemberId: null,
      rotationMemberIds: ['A', 'B', 'C'],
      activeMemberIds: new Set(['A', 'B', 'C']),
      awayPeriods: [{ memberId: 'B', startDate: '2026-08-11', endDate: '2026-08-11' }],
      initialCursorPosition: 0,
    });
    // Day 1: A -> cursor 1; Day 2: B away, skip to C -> cursor 0; Day 3: A -> cursor 1; Day 4: B -> cursor 2
    expect(plan.items.map((item) => item.nominalAssigneeMemberId)).toEqual(['A', 'C', 'A', 'B']);
    expect(plan.nextCursorPosition).toBe(2);
  });

  it('AC-TSK-003 produces an unassigned occurrence when all eligible members are away', () => {
    const plan = planOccurrenceAssignments({
      localDates: ['2026-08-10'],
      dueMode: 'ALL_DAY',
      dueLocalTime: null,
      timeZone: 'UTC',
      assignmentStrategy: 'ROUND_ROBIN',
      fixedAssigneeMemberId: null,
      rotationMemberIds: ['A', 'B'],
      activeMemberIds: new Set(['A', 'B']),
      awayPeriods: [
        { memberId: 'A', startDate: '2026-08-10', endDate: '2026-08-10' },
        { memberId: 'B', startDate: '2026-08-10', endDate: '2026-08-10' },
      ],
      initialCursorPosition: 0,
    });
    expect(plan.items[0]?.nominalAssigneeMemberId).toBeNull();
    expect(plan.items[0]?.currentAssigneeMemberId).toBeNull();
  });

  it('AC-TSK-004 preserves 19:00 America/New_York wall-clock time across DST transitions', () => {
    // 2026-03-07 is EST (UTC-5): 19:00 EST -> 2026-03-08T00:00:00.000Z
    // 2026-03-09 is EDT (UTC-4): 19:00 EDT -> 2026-03-09T23:00:00.000Z
    const beforeSpring = resolveLocalDateTimeToUtc(
      '2026-03-07',
      'TIME',
      '19:00',
      'America/New_York',
    );
    const afterSpring = resolveLocalDateTimeToUtc(
      '2026-03-09',
      'TIME',
      '19:00',
      'America/New_York',
    );
    expect(beforeSpring.toISOString()).toBe('2026-03-08T00:00:00.000Z');
    expect(afterSpring.toISOString()).toBe('2026-03-09T23:00:00.000Z');

    // 2026-10-31 is EDT (UTC-4): 19:00 EDT -> 2026-10-31T23:00:00.000Z
    // 2026-11-02 is EST (UTC-5): 19:00 EST -> 2026-11-03T00:00:00.000Z
    const beforeFall = resolveLocalDateTimeToUtc('2026-10-31', 'TIME', '19:00', 'America/New_York');
    const afterFall = resolveLocalDateTimeToUtc('2026-11-02', 'TIME', '19:00', 'America/New_York');
    expect(beforeFall.toISOString()).toBe('2026-10-31T23:00:00.000Z');
    expect(afterFall.toISOString()).toBe('2026-11-03T00:00:00.000Z');
  });

  it('expands weekly BYDAY rules deterministically', () => {
    const dates = expandRecurrenceLocalDates(
      '2026-08-10', // Monday
      'FREQ=WEEKLY;BYDAY=MO,TH;COUNT=4',
      '2026-09-01',
    );
    expect(dates).toEqual(['2026-08-10', '2026-08-13', '2026-08-17', '2026-08-20']);
  });
});
