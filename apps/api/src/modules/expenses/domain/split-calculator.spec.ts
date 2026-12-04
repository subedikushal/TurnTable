import { describe, expect, it } from 'vitest';
import { resolveExpenseSplits } from './split-calculator';

describe('Expense split calculator', () => {
  it('AC-EXP-001 splits 1000 minor units across 3 members with deterministic tie-break', () => {
    const splits = resolveExpenseSplits(1000n, {
      mode: 'EQUAL',
      memberIds: ['c-id', 'a-id', 'b-id'],
    });
    expect(splits.map((s) => [s.memberId, s.amountMinor])).toEqual([
      ['a-id', 334n],
      ['b-id', 333n],
      ['c-id', 333n],
    ]);
    expect(splits.reduce((acc, s) => acc + s.amountMinor, 0n)).toBe(1000n);
  });

  it('AC-EXP-002 rejects EXACT splits that do not sum to expense total', () => {
    expect(() =>
      resolveExpenseSplits(9000n, {
        mode: 'EXACT',
        allocations: [
          { memberId: 'a', amountMinor: 4500 },
          { memberId: 'b', amountMinor: 4499 },
        ],
      }),
    ).toThrow(/8999/);
  });

  it('AC-EXP-003 allocates fractional PERCENTAGE remainders deterministically', () => {
    const splits = resolveExpenseSplits(100n, {
      mode: 'PERCENTAGE',
      allocations: [
        { memberId: 'b', percentage: 33.333333 },
        { memberId: 'a', percentage: 33.333334 },
        { memberId: 'c', percentage: 33.333333 },
      ],
    });
    expect(splits.reduce((acc, s) => acc + s.amountMinor, 0n)).toBe(100n);
    expect(splits.find((s) => s.memberId === 'a')?.amountMinor).toBe(34n);
    expect(splits.find((s) => s.memberId === 'b')?.amountMinor).toBe(33n);
    expect(splits.find((s) => s.memberId === 'c')?.amountMinor).toBe(33n);
  });

  it('AC-EXP-004 resolves SHARES 1, 1, 2 on 10000 exactly', () => {
    const splits = resolveExpenseSplits(10000n, {
      mode: 'SHARES',
      allocations: [
        { memberId: 'a', shares: 1 },
        { memberId: 'b', shares: 1 },
        { memberId: 'c', shares: 2 },
      ],
    });
    expect(splits.map((s) => [s.memberId, s.amountMinor])).toEqual([
      ['a', 2500n],
      ['b', 2500n],
      ['c', 5000n],
    ]);
  });
});
