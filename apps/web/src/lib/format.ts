export const EXPENSE_CATEGORY_META: Record<
  string,
  { label: string; shortLabel: string; color: string; tint: string }
> = {
  RENT: { label: 'Rent', shortLabel: 'Rent', color: '#176B4B', tint: '#ECF6F1' },
  GROCERIES: { label: 'Groceries', shortLabel: 'Groceries', color: '#2B8A67', tint: '#EBF7F2' },
  UTILITIES: { label: 'Utilities', shortLabel: 'Utilities', color: '#3E52A8', tint: '#EEF1FA' },
  INTERNET: { label: 'Internet', shortLabel: 'Internet', color: '#6366F1', tint: '#EEF2FF' },
  HOUSEHOLD_SUPPLIES: {
    label: 'Household supplies',
    shortLabel: 'Supplies',
    color: '#A16207',
    tint: '#FEF9EC',
  },
  DINING_SHARED: {
    label: 'Shared dining',
    shortLabel: 'Dining',
    color: '#C24E2D',
    tint: '#FDF1ED',
  },
  TRANSPORT_SHARED: {
    label: 'Shared transport',
    shortLabel: 'Transport',
    color: '#0F766E',
    tint: '#ECFDF5',
  },
  OTHER: { label: 'Other', shortLabel: 'Other', color: '#6B6A65', tint: '#F2F1ED' },
};

export const EXPENSE_CATEGORY_LIST = Object.keys(EXPENSE_CATEGORY_META);

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND']);

export function currencyExponent(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

export function formatMoney(amountMinor: number, currency = 'USD'): string {
  const exp = currencyExponent(currency);
  const divisor = 10 ** exp;
  const value = amountMinor / divisor;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: exp,
      maximumFractionDigits: exp,
    }).format(value);
  } catch {
    return `${currency.toUpperCase()} ${value.toFixed(exp)}`;
  }
}

export function formatSignedMoney(amountMinor: number, currency = 'USD'): string {
  if (amountMinor === 0) return formatMoney(0, currency);
  const prefix = amountMinor > 0 ? '+' : '-';
  return `${prefix}${formatMoney(Math.abs(amountMinor), currency)}`;
}

/**
 * Pure integer string parser for major currency input (e.g. "42.50" -> 4250)
 * Avoids binary floating point multiplication drift.
 */
export function parseMajorToMinor(raw: string, currency = 'USD'): number | null {
  const cleaned = raw.trim().replace(/[$,\s]/g, '');
  if (!cleaned) return null;
  const exp = currencyExponent(currency);
  const pattern = exp === 0 ? /^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${exp}})?$`);
  if (!pattern.test(cleaned)) return null;
  const [whole = '0', frac = ''] = cleaned.split('.');
  const minor = Number(whole) * 10 ** exp + (exp > 0 ? Number(frac.padEnd(exp, '0')) : 0);
  return Number.isSafeInteger(minor) ? minor : null;
}

export function formatMinorForInput(amountMinor: number, currency = 'USD'): string {
  const exp = currencyExponent(currency);
  if (exp === 0) return String(amountMinor);
  const whole = Math.floor(Math.abs(amountMinor) / 10 ** exp);
  const frac = String(Math.abs(amountMinor) % 10 ** exp).padStart(exp, '0');
  return `${amountMinor < 0 ? '-' : ''}${whole}.${frac}`;
}

export function formatLocalDateShort(localDate: string): string {
  const [y, m, d] = localDate.split('-').map(Number);
  if (!y || !m || !d) return localDate;
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatTimestamp(iso: string, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export function formatTimeOnly(iso: string, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export function todayInTimezone(timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function shiftLocalDate(localDate: string, deltaDays: number): string {
  const [y, m, d] = localDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Pure client-side preview of resolved minor-unit splits matching server semantics.
 * Server remains authoritative on save.
 */
export function previewSplits(
  totalMinor: number,
  mode: 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES',
  memberIds: string[],
  rawValues: Record<string, string>,
  currency = 'USD',
): { valid: boolean; message?: string; resolved: Record<string, number> } {
  if (totalMinor <= 0 || memberIds.length === 0) {
    return {
      valid: false,
      message: 'Enter an amount and select at least one participant.',
      resolved: {},
    };
  }
  const sorted = [...memberIds].sort((a, b) => a.localeCompare(b));

  if (mode === 'EQUAL') {
    const base = Math.floor(totalMinor / sorted.length);
    const rem = totalMinor % sorted.length;
    const resolved: Record<string, number> = {};
    sorted.forEach((id, idx) => {
      resolved[id] = base + (idx < rem ? 1 : 0);
    });
    return { valid: true, resolved };
  }

  if (mode === 'EXACT') {
    const resolved: Record<string, number> = {};
    let sum = 0;
    for (const id of sorted) {
      const val = parseMajorToMinor(rawValues[id] ?? '0', currency);
      if (val === null || val < 0) {
        return {
          valid: false,
          message: 'Enter valid non-negative amounts for every participant.',
          resolved,
        };
      }
      resolved[id] = val;
      sum += val;
    }
    if (sum !== totalMinor) {
      const diff = totalMinor - sum;
      return {
        valid: false,
        message:
          diff > 0
            ? `${formatMoney(diff, currency)} remaining to allocate`
            : `${formatMoney(Math.abs(diff), currency)} over total`,
        resolved,
      };
    }
    return { valid: true, resolved };
  }

  const weights: Array<{ id: string; weight: number }> = [];
  let weightSum = 0;
  for (const id of sorted) {
    const num = Number((rawValues[id] ?? '').trim());
    if (!Number.isFinite(num) || (mode === 'SHARES' ? num <= 0 : num < 0)) {
      return {
        valid: false,
        message:
          mode === 'PERCENTAGE'
            ? 'Enter valid percentages totaling 100%.'
            : 'Enter positive share numbers for every participant.',
        resolved: {},
      };
    }
    weights.push({ id, weight: num });
    weightSum += num;
  }

  if (mode === 'PERCENTAGE' && Math.abs(weightSum - 100) > 0.0001) {
    return {
      valid: false,
      message: `Percentages currently total ${weightSum.toFixed(1)}% (must equal 100%)`,
      resolved: {},
    };
  }
  if (weightSum <= 0) {
    return { valid: false, message: 'Total shares must be positive.', resolved: {} };
  }

  const rows = weights.map((w) => {
    const exact = (totalMinor * w.weight) / weightSum;
    const base = Math.floor(exact);
    return { id: w.id, base, remainder: exact - base };
  });
  let leftover = totalMinor - rows.reduce((acc, r) => acc + r.base, 0);
  const byRem = [...rows].sort((a, b) =>
    Math.abs(b.remainder - a.remainder) > 1e-9
      ? b.remainder - a.remainder
      : a.id.localeCompare(b.id),
  );
  const extra = new Set<string>();
  for (const r of byRem) {
    if (leftover <= 0) break;
    extra.add(r.id);
    leftover -= 1;
  }
  const resolved: Record<string, number> = {};
  for (const r of rows) {
    resolved[r.id] = r.base + (extra.has(r.id) ? 1 : 0);
  }
  return { valid: true, resolved };
}

/**
 * Preview next N occurrences for the Create/Edit Task UX (UX Spec Section 5).
 */
export function previewNextAssignments(params: {
  startDate: string;
  frequency: 'ONCE' | 'DAILY' | 'WEEKDAYS' | 'WEEKLY' | 'MONTHLY';
  weekdays: number[]; // 0=SU..6=SA
  strategy: 'ROUND_ROBIN' | 'FIXED';
  fixedMemberId: string;
  rotationMemberIds: string[];
  count?: number;
}): Array<{ localDate: string; memberId: string | null }> {
  const count = params.count ?? 5;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.startDate)) return [];
  const dates: string[] = [];

  if (params.frequency === 'ONCE') {
    dates.push(params.startDate);
  } else if (params.frequency === 'DAILY') {
    for (let i = 0; i < count; i++) dates.push(shiftLocalDate(params.startDate, i));
  } else if (params.frequency === 'WEEKDAYS') {
    let cursor = params.startDate;
    let safety = 0;
    while (dates.length < count && safety < 60) {
      const [y, m, d] = cursor.split('-').map(Number);
      const dow = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1)).getUTCDay();
      if (dow >= 1 && dow <= 5) dates.push(cursor);
      cursor = shiftLocalDate(cursor, 1);
      safety++;
    }
  } else if (params.frequency === 'WEEKLY') {
    const allowed = params.weekdays.length > 0 ? new Set(params.weekdays) : null;
    let cursor = params.startDate;
    let safety = 0;
    const [sy, sm, sd] = params.startDate.split('-').map(Number);
    const startDow = new Date(Date.UTC(sy ?? 2026, (sm ?? 1) - 1, sd ?? 1)).getUTCDay();
    while (dates.length < count && safety < 90) {
      const [y, m, d] = cursor.split('-').map(Number);
      const dow = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1)).getUTCDay();
      if (allowed ? allowed.has(dow) : dow === startDow) dates.push(cursor);
      cursor = shiftLocalDate(cursor, 1);
      safety++;
    }
  } else {
    const [sy, sm, sd] = params.startDate.split('-').map(Number);
    const startDay = sd ?? 1;
    for (let mOffset = 0; dates.length < count && mOffset < 12; mOffset++) {
      const totalMonths = (sy ?? 2026) * 12 + ((sm ?? 1) - 1) + mOffset;
      const year = Math.floor(totalMonths / 12);
      const month = (totalMonths % 12) + 1;
      const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      if (startDay <= maxDay) {
        dates.push(
          `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`,
        );
      }
    }
  }

  return dates.map((localDate, idx) => ({
    localDate,
    memberId:
      params.strategy === 'FIXED'
        ? params.fixedMemberId || null
        : params.rotationMemberIds.length > 0
          ? (params.rotationMemberIds[idx % params.rotationMemberIds.length] ?? null)
          : null,
  }));
}

export function buildRRuleFromPreset(
  frequency: 'ONCE' | 'DAILY' | 'WEEKDAYS' | 'WEEKLY' | 'MONTHLY',
  weekdays: number[],
  startDate: string,
): string | null {
  const dayCodes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  if (frequency === 'ONCE') return null;
  if (frequency === 'DAILY') return 'FREQ=DAILY';
  if (frequency === 'WEEKDAYS') return 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
  if (frequency === 'WEEKLY') {
    if (weekdays.length > 0) {
      const codes = [...new Set(weekdays)]
        .sort((a, b) => a - b)
        .map((d) => dayCodes[d])
        .filter(Boolean);
      return `FREQ=WEEKLY;BYDAY=${codes.join(',')}`;
    }
    return 'FREQ=WEEKLY';
  }
  const day = Number(startDate.split('-')[2] ?? '1');
  return `FREQ=MONTHLY;BYMONTHDAY=${Math.min(31, Math.max(1, day))}`;
}

export function formatActivitySummary(
  eventType: string,
  metadata: Record<string, unknown>,
): string {
  const title =
    typeof metadata['task_title'] === 'string'
      ? metadata['task_title']
      : typeof metadata['title'] === 'string'
        ? metadata['title']
        : '';
  const desc = typeof metadata['description'] === 'string' ? metadata['description'] : '';
  const amount = typeof metadata['amount_minor'] === 'number' ? metadata['amount_minor'] : null;
  const currency = typeof metadata['currency'] === 'string' ? metadata['currency'] : 'USD';

  switch (eventType) {
    case 'HOUSEHOLD_CREATED':
      return 'Created the household';
    case 'HOUSEHOLD_UPDATED':
      return 'Updated household settings';
    case 'MEMBER_JOINED':
      return 'Joined the household';
    case 'MEMBER_REMOVED':
      return 'Removed a member';
    case 'OWNERSHIP_TRANSFERRED':
      return 'Transferred household ownership';
    case 'INVITATION_CREATED':
      return 'Created a household invitation';
    case 'TASK_CREATED':
      return `Created routine “${title}”`;
    case 'TASK_UPDATED':
      return `Updated routine “${title}”`;
    case 'TASK_ARCHIVED':
      return `Archived routine “${title}”`;
    case 'TASK_OCCURRENCE_COMPLETED':
      return `Completed “${title}”`;
    case 'TASK_OCCURRENCE_REOPENED':
      return `Reopened “${title}”`;
    case 'TASK_OCCURRENCE_SKIPPED':
      return `Skipped “${title}”`;
    case 'TASK_OCCURRENCE_UNASSIGNED':
      return `Unassigned turn on “${title}” needs review`;
    case 'AWAY_PERIOD_CREATED':
      return 'Added an away period';
    case 'AWAY_PERIOD_DELETED':
      return 'Removed an away period';
    case 'SWAP_REQUESTED':
      return metadata['type'] === 'COVER' ? 'Requested a cover' : 'Requested a turn swap';
    case 'SWAP_ACCEPTED':
      return metadata['type'] === 'COVER' ? 'Accepted a cover request' : 'Accepted a turn swap';
    case 'SWAP_DECLINED':
      return 'Declined a swap/cover request';
    case 'SWAP_CANCELED':
      return 'Canceled a swap/cover request';
    case 'EXPENSE_CREATED':
      return `Logged “${desc}”${amount !== null ? ` (${formatMoney(amount, currency)})` : ''}`;
    case 'EXPENSE_UPDATED':
      return `Edited “${desc}”${amount !== null ? ` (${formatMoney(amount, currency)})` : ''}`;
    case 'EXPENSE_VOIDED':
      return `Voided “${desc}”`;
    case 'SETTLEMENT_RECORDED':
      return `Recorded a settlement${amount !== null ? ` of ${formatMoney(amount, currency)}` : ''}`;
    case 'SETTLEMENT_VOIDED':
      return `Voided a settlement${amount !== null ? ` of ${formatMoney(amount, currency)}` : ''}`;
    default:
      return eventType.replaceAll('_', ' ').toLowerCase();
  }
}
