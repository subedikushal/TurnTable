import { UnprocessableEntityException } from '@nestjs/common';

export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface ParsedRRule {
  freq: RecurrenceFrequency;
  interval: number;
  byDay?: number[]; // 0=SU, 1=MO, ..., 6=SA
  byMonthDay?: number[]; // 1..31
  count?: number;
  until?: string; // YYYY-MM-DD
}

const WEEKDAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const LOCAL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

export function parseLocalDate(value: string): { year: number; month: number; day: number } {
  const match = LOCAL_DATE_REGEX.exec(value);
  if (!match) {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: `Invalid local date: ${value}`,
      errors: [{ field: 'local_date', reason: 'invalid_date' }],
    });
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: `Non-existent calendar date: ${value}`,
      errors: [{ field: 'local_date', reason: 'invalid_calendar_date' }],
    });
  }
  return { year, month, day };
}

export function formatLocalDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function dateOnlyToLocalDateString(date: Date): string {
  return formatLocalDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function localDateStringToDateOnly(localDate: string): Date {
  const { year, month, day } = parseLocalDate(localDate);
  return new Date(Date.UTC(year, month - 1, day));
}

export function addDaysToLocalDate(localDate: string, days: number): string {
  const { year, month, day } = parseLocalDate(localDate);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return formatLocalDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function weekdayOfLocalDate(localDate: string): number {
  const { year, month, day } = parseLocalDate(localDate);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function daysBetweenLocalDates(start: string, end: string): number {
  const s = localDateStringToDateOnly(start).getTime();
  const e = localDateStringToDateOnly(end).getTime();
  return Math.round((e - s) / 86_400_000);
}

export function formatDateInTimeZone(date: Date, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(utcMs));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? '0');
  const observedAsUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') === 24 ? 0 : get('hour'),
    get('minute'),
    get('second'),
  );
  return observedAsUtc - utcMs;
}

export function resolveLocalDateTimeToUtc(
  localDate: string,
  dueMode: 'ALL_DAY' | 'TIME',
  dueLocalTime: string | null,
  timeZone: string,
): Date {
  const { year, month, day } = parseLocalDate(localDate);
  let hour = 23;
  let minute = 59;
  let second = 59;

  if (dueMode === 'TIME') {
    if (!dueLocalTime) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'due_local_time is required when due_mode is TIME',
        errors: [{ field: 'due_local_time', reason: 'required' }],
      });
    }
    const match = LOCAL_TIME_REGEX.exec(dueLocalTime);
    if (!match) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'due_local_time must use HH:MM or HH:MM:SS format',
        errors: [{ field: 'due_local_time', reason: 'invalid_time' }],
      });
    }
    hour = Number(match[1]);
    minute = Number(match[2]);
    second = Number(match[3] ?? '0');
  }

  const targetWallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset1 = getTimeZoneOffsetMs(targetWallClockAsUtc, timeZone);
  const candidate1 = targetWallClockAsUtc - offset1;
  const offset2 = getTimeZoneOffsetMs(candidate1, timeZone);
  const candidate2 = targetWallClockAsUtc - offset2;
  return new Date(candidate2);
}

export function formatTimeColumn(date: Date | null): string | null {
  if (!date) return null;
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function parseTimeColumn(timeStr: string): Date {
  const match = LOCAL_TIME_REGEX.exec(timeStr);
  if (!match) {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: 'due_local_time must use HH:MM or HH:MM:SS format',
      errors: [{ field: 'due_local_time', reason: 'invalid_time' }],
    });
  }
  return new Date(
    Date.UTC(1970, 0, 1, Number(match[1]), Number(match[2]), Number(match[3] ?? '0')),
  );
}

export function parseRRule(rawRule: string): ParsedRRule {
  const cleaned = rawRule.trim().replace(/^RRULE:/i, '');
  if (!cleaned) {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: 'recurrence_rule cannot be empty',
      errors: [{ field: 'recurrence_rule', reason: 'invalid_rrule' }],
    });
  }
  const parts = cleaned.split(';').filter(Boolean);
  let freq: RecurrenceFrequency | undefined;
  let interval = 1;
  let byDay: number[] | undefined;
  let byMonthDay: number[] | undefined;
  let count: number | undefined;
  let until: string | undefined;

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: `Invalid RRULE segment: ${part}`,
        errors: [{ field: 'recurrence_rule', reason: 'invalid_rrule' }],
      });
    }
    const key = part.slice(0, eqIdx).toUpperCase();
    const val = part.slice(eqIdx + 1).toUpperCase();

    if (key === 'FREQ') {
      if (val !== 'DAILY' && val !== 'WEEKLY' && val !== 'MONTHLY') {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: `Unsupported FREQ in RRULE: ${val}`,
          errors: [{ field: 'recurrence_rule', reason: 'unsupported_freq' }],
        });
      }
      freq = val;
    } else if (key === 'INTERVAL') {
      const n = Number(val);
      if (!Number.isInteger(n) || n < 1 || n > 365) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'RRULE INTERVAL must be an integer between 1 and 365',
          errors: [{ field: 'recurrence_rule', reason: 'invalid_interval' }],
        });
      }
      interval = n;
    } else if (key === 'BYDAY') {
      const days = val.split(',').map((token) => {
        const mapped = WEEKDAY_MAP[token];
        if (mapped === undefined) {
          throw new UnprocessableEntityException({
            code: 'VALIDATION_ERROR',
            message: `Invalid BYDAY value: ${token}`,
            errors: [{ field: 'recurrence_rule', reason: 'invalid_byday' }],
          });
        }
        return mapped;
      });
      byDay = [...new Set(days)].sort((a, b) => a - b);
    } else if (key === 'BYMONTHDAY') {
      const days = val.split(',').map((token) => {
        const n = Number(token);
        if (!Number.isInteger(n) || n < 1 || n > 31) {
          throw new UnprocessableEntityException({
            code: 'VALIDATION_ERROR',
            message: `Invalid BYMONTHDAY value: ${token}`,
            errors: [{ field: 'recurrence_rule', reason: 'invalid_bymonthday' }],
          });
        }
        return n;
      });
      byMonthDay = [...new Set(days)].sort((a, b) => a - b);
    } else if (key === 'COUNT') {
      const n = Number(val);
      if (!Number.isInteger(n) || n < 1 || n > 1000) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'RRULE COUNT must be between 1 and 1000',
          errors: [{ field: 'recurrence_rule', reason: 'invalid_count' }],
        });
      }
      count = n;
    } else if (key === 'UNTIL') {
      const m = /^(\d{4})(\d{2})(\d{2})(T.*)?$/.exec(val);
      if (!m) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: `Invalid UNTIL value: ${val}`,
          errors: [{ field: 'recurrence_rule', reason: 'invalid_until' }],
        });
      }
      const formatted = `${m[1]}-${m[2]}-${m[3]}`;
      parseLocalDate(formatted);
      until = formatted;
    } else if (key === 'WKST') {
      // Accepted standard parameter
    } else {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: `Unsupported RRULE parameter: ${key}`,
        errors: [{ field: 'recurrence_rule', reason: 'unsupported_rrule_param' }],
      });
    }
  }

  if (!freq) {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: 'RRULE requires FREQ',
      errors: [{ field: 'recurrence_rule', reason: 'missing_freq' }],
    });
  }

  return {
    freq,
    interval,
    ...(byDay ? { byDay } : {}),
    ...(byMonthDay ? { byMonthDay } : {}),
    ...(count !== undefined ? { count } : {}),
    ...(until ? { until } : {}),
  };
}

export function expandRecurrenceLocalDates(
  startLocalDate: string,
  recurrenceRule: string | null,
  horizonEndLocalDate: string,
  maxOccurrences = 200,
): string[] {
  parseLocalDate(startLocalDate);
  parseLocalDate(horizonEndLocalDate);
  if (startLocalDate > horizonEndLocalDate) return [];

  if (!recurrenceRule) {
    return [startLocalDate];
  }

  const rule = parseRRule(recurrenceRule);
  const effectiveEnd =
    rule.until && rule.until < horizonEndLocalDate ? rule.until : horizonEndLocalDate;
  if (startLocalDate > effectiveEnd) return [];

  const limit = Math.min(rule.count ?? maxOccurrences, maxOccurrences);
  const dates: string[] = [];
  const startParts = parseLocalDate(startLocalDate);

  if (rule.freq === 'DAILY') {
    let cursor = startLocalDate;
    while (cursor <= effectiveEnd && dates.length < limit) {
      if (!rule.byDay || rule.byDay.includes(weekdayOfLocalDate(cursor))) {
        dates.push(cursor);
      }
      cursor = addDaysToLocalDate(cursor, rule.interval);
    }
    return dates;
  }

  if (rule.freq === 'WEEKLY') {
    const targetDays =
      rule.byDay && rule.byDay.length > 0 ? rule.byDay : [weekdayOfLocalDate(startLocalDate)];
    const startDow = weekdayOfLocalDate(startLocalDate);
    // Align to Sunday of the start week
    let weekStart = addDaysToLocalDate(startLocalDate, -startDow);
    while (weekStart <= effectiveEnd && dates.length < limit) {
      for (const dow of targetDays) {
        const candidate = addDaysToLocalDate(weekStart, dow);
        if (candidate >= startLocalDate && candidate <= effectiveEnd && dates.length < limit) {
          dates.push(candidate);
        }
      }
      weekStart = addDaysToLocalDate(weekStart, 7 * rule.interval);
    }
    return dates;
  }

  // MONTHLY
  const targetMonthDays =
    rule.byMonthDay && rule.byMonthDay.length > 0 ? rule.byMonthDay : [startParts.day];
  let monthOffset = 0;
  while (dates.length < limit) {
    const totalMonths = startParts.year * 12 + (startParts.month - 1) + monthOffset;
    const year = Math.floor(totalMonths / 12);
    const month = (totalMonths % 12) + 1;
    const firstOfMonth = formatLocalDate(year, month, 1);
    if (firstOfMonth > effectiveEnd) break;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    for (const day of targetMonthDays) {
      if (day > daysInMonth) continue;
      const candidate = formatLocalDate(year, month, day);
      if (candidate >= startLocalDate && candidate <= effectiveEnd && dates.length < limit) {
        dates.push(candidate);
      }
    }
    monthOffset += rule.interval;
  }
  return dates;
}

export interface AwayWindow {
  memberId: string;
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD inclusive
}

export function isMemberAwayOnDate(
  memberId: string,
  localDate: string,
  awayPeriods: readonly AwayWindow[],
): boolean {
  return awayPeriods.some(
    (period) =>
      period.memberId === memberId && period.startDate <= localDate && localDate <= period.endDate,
  );
}

export interface AssignmentPlanItem {
  localDate: string;
  dueAt: Date;
  nominalAssigneeMemberId: string | null;
  currentAssigneeMemberId: string | null;
}

export interface AssignmentPlanResult {
  items: AssignmentPlanItem[];
  nextCursorPosition: number;
}

export function planOccurrenceAssignments(params: {
  localDates: readonly string[];
  dueMode: 'ALL_DAY' | 'TIME';
  dueLocalTime: string | null;
  timeZone: string;
  assignmentStrategy: 'ROUND_ROBIN' | 'FIXED';
  fixedAssigneeMemberId: string | null;
  rotationMemberIds: readonly string[];
  activeMemberIds: ReadonlySet<string>;
  awayPeriods: readonly AwayWindow[];
  initialCursorPosition: number;
}): AssignmentPlanResult {
  const {
    localDates,
    dueMode,
    dueLocalTime,
    timeZone,
    assignmentStrategy,
    fixedAssigneeMemberId,
    rotationMemberIds,
    activeMemberIds,
    awayPeriods,
  } = params;

  let cursor =
    rotationMemberIds.length > 0
      ? ((params.initialCursorPosition % rotationMemberIds.length) + rotationMemberIds.length) %
        rotationMemberIds.length
      : 0;

  const items: AssignmentPlanItem[] = [];

  for (const localDate of localDates) {
    const dueAt = resolveLocalDateTimeToUtc(localDate, dueMode, dueLocalTime, timeZone);

    if (assignmentStrategy === 'FIXED') {
      const eligible =
        fixedAssigneeMemberId !== null &&
        activeMemberIds.has(fixedAssigneeMemberId) &&
        !isMemberAwayOnDate(fixedAssigneeMemberId, localDate, awayPeriods);
      const assignee = eligible ? fixedAssigneeMemberId : null;
      items.push({
        localDate,
        dueAt,
        nominalAssigneeMemberId: assignee,
        currentAssigneeMemberId: assignee,
      });
      continue;
    }

    // ROUND_ROBIN: scan from cursor, skip inactive/away without consuming their turn,
    // advance cursor after the member actually assigned.
    let assignedMemberId: string | null = null;
    if (rotationMemberIds.length > 0) {
      for (let step = 0; step < rotationMemberIds.length; step++) {
        const idx = (cursor + step) % rotationMemberIds.length;
        const candidate = rotationMemberIds[idx];
        if (
          candidate &&
          activeMemberIds.has(candidate) &&
          !isMemberAwayOnDate(candidate, localDate, awayPeriods)
        ) {
          assignedMemberId = candidate;
          cursor = (idx + 1) % rotationMemberIds.length;
          break;
        }
      }
    }

    items.push({
      localDate,
      dueAt,
      nominalAssigneeMemberId: assignedMemberId,
      currentAssigneeMemberId: assignedMemberId,
    });
  }

  return { items, nextCursorPosition: cursor };
}
