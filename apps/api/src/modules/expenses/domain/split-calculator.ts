import { UnprocessableEntityException } from '@nestjs/common';

export type SplitMode = 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES';

export interface ResolvedSplit {
  memberId: string;
  amountMinor: bigint;
  inputValue: string | null;
}

export interface SplitInput {
  mode: SplitMode;
  memberIds?: readonly string[];
  allocations?: readonly {
    memberId: string;
    amountMinor?: number;
    percentage?: number | string;
    shares?: number | string;
  }[];
}

const DECIMAL_SCALE = 1_000_000n; // 6 decimal places exact fixed-point

function parseFixedPoint(raw: number | string, field: string): bigint {
  const str = typeof raw === 'number' ? raw.toString() : raw.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(str)) {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: `${field} must be a non-negative decimal with at most 6 decimal places`,
      errors: [{ field, reason: 'invalid_decimal' }],
    });
  }
  const [intPart = '0', fracPart = ''] = str.split('.');
  const paddedFrac = fracPart.padEnd(6, '0');
  return BigInt(intPart) * DECIMAL_SCALE + BigInt(paddedFrac);
}

function allocateProportional(
  totalMinor: bigint,
  weighted: readonly { memberId: string; weight: bigint; inputValue: string }[],
  totalWeight: bigint,
): ResolvedSplit[] {
  const rows = weighted.map((entry) => {
    const numerator = totalMinor * entry.weight;
    const base = numerator / totalWeight;
    const remainder = numerator % totalWeight;
    return {
      memberId: entry.memberId,
      base,
      remainder,
      inputValue: entry.inputValue,
    };
  });

  const baseSum = rows.reduce((acc, row) => acc + row.base, 0n);
  let leftover = totalMinor - baseSum;

  // Largest remainder descending, stable ascending member UUID tie-break
  const sortedForRemainder = [...rows].sort((a, b) => {
    if (a.remainder !== b.remainder) {
      return a.remainder > b.remainder ? -1 : 1;
    }
    return a.memberId.localeCompare(b.memberId);
  });

  const extra = new Map<string, bigint>();
  for (const row of sortedForRemainder) {
    if (leftover <= 0n) break;
    extra.set(row.memberId, 1n);
    leftover -= 1n;
  }

  return rows
    .map((row) => ({
      memberId: row.memberId,
      amountMinor: row.base + (extra.get(row.memberId) ?? 0n),
      inputValue: row.inputValue,
    }))
    .sort((a, b) => a.memberId.localeCompare(b.memberId));
}

export function resolveExpenseSplits(totalMinor: bigint, input: SplitInput): ResolvedSplit[] {
  if (totalMinor <= 0n) {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: 'Expense amount_minor must be positive',
      errors: [{ field: 'amount_minor', reason: 'must_be_positive' }],
    });
  }

  if (input.mode === 'EQUAL') {
    const ids = input.memberIds ?? [];
    if (ids.length === 0) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'EQUAL split requires at least one participant in member_ids',
        errors: [{ field: 'split.member_ids', reason: 'required' }],
      });
    }
    const unique = [...new Set(ids)];
    if (unique.length !== ids.length) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'Duplicate participant member_id in EQUAL split',
        errors: [{ field: 'split.member_ids', reason: 'duplicate_member' }],
      });
    }
    const sorted = unique.sort((a, b) => a.localeCompare(b));
    const count = BigInt(sorted.length);
    const base = totalMinor / count;
    const remainder = Number(totalMinor % count);
    return sorted.map((memberId, index) => ({
      memberId,
      amountMinor: base + (index < remainder ? 1n : 0n),
      inputValue: null,
    }));
  }

  const allocations = input.allocations ?? [];
  if (allocations.length === 0) {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: `${input.mode} split requires at least one allocation`,
      errors: [{ field: 'split.allocations', reason: 'required' }],
    });
  }
  const seen = new Set<string>();
  for (const alloc of allocations) {
    if (seen.has(alloc.memberId)) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'Duplicate member_id in split allocations',
        errors: [{ field: 'split.allocations', reason: 'duplicate_member' }],
      });
    }
    seen.add(alloc.memberId);
  }

  if (input.mode === 'EXACT') {
    const resolved: ResolvedSplit[] = [];
    let sum = 0n;
    for (const alloc of allocations) {
      if (
        alloc.amountMinor === undefined ||
        !Number.isInteger(alloc.amountMinor) ||
        alloc.amountMinor < 0
      ) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'EXACT split allocations require non-negative integer amount_minor',
          errors: [{ field: 'split.allocations', reason: 'invalid_exact_amount' }],
        });
      }
      const amt = BigInt(alloc.amountMinor);
      sum += amt;
      resolved.push({
        memberId: alloc.memberId,
        amountMinor: amt,
        inputValue: amt.toString(),
      });
    }
    if (sum !== totalMinor) {
      throw new UnprocessableEntityException({
        code: 'SPLIT_TOTAL_MISMATCH',
        message: `Resolved splits total ${sum.toString()} but expense amount is ${totalMinor.toString()}`,
        errors: [{ field: 'split', reason: 'sum_mismatch' }],
      });
    }
    return resolved.sort((a, b) => a.memberId.localeCompare(b.memberId));
  }

  if (input.mode === 'PERCENTAGE') {
    const weighted = allocations.map((alloc) => {
      if (alloc.percentage === undefined) {
        throw new UnprocessableEntityException({
          code: 'VALIDATION_ERROR',
          message: 'PERCENTAGE split requires percentage on every allocation',
          errors: [{ field: 'split.allocations', reason: 'missing_percentage' }],
        });
      }
      const scaled = parseFixedPoint(alloc.percentage, 'split.allocations.percentage');
      return {
        memberId: alloc.memberId,
        weight: scaled,
        inputValue: String(alloc.percentage),
      };
    });
    const totalPct = weighted.reduce((acc, w) => acc + w.weight, 0n);
    if (totalPct !== 100n * DECIMAL_SCALE) {
      throw new UnprocessableEntityException({
        code: 'SPLIT_TOTAL_MISMATCH',
        message: 'PERCENTAGE allocations must total exactly 100',
        errors: [{ field: 'split', reason: 'percentage_total_mismatch' }],
      });
    }
    return allocateProportional(totalMinor, weighted, totalPct);
  }

  // SHARES
  const weighted = allocations.map((alloc) => {
    if (alloc.shares === undefined) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'SHARES split requires positive shares on every allocation',
        errors: [{ field: 'split.allocations', reason: 'missing_shares' }],
      });
    }
    const scaled = parseFixedPoint(alloc.shares, 'split.allocations.shares');
    if (scaled <= 0n) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'SHARES values must be strictly positive',
        errors: [{ field: 'split.allocations', reason: 'non_positive_shares' }],
      });
    }
    return {
      memberId: alloc.memberId,
      weight: scaled,
      inputValue: String(alloc.shares),
    };
  });
  const totalShares = weighted.reduce((acc, w) => acc + w.weight, 0n);
  return allocateProportional(totalMinor, weighted, totalShares);
}
