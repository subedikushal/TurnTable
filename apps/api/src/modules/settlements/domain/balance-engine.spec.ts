import { describe, expect, it } from 'vitest';
import { computeMemberNets, computeSettlementSuggestions } from './balance-engine';

describe('Balance and settlement suggestion engine', () => {
  it('AC-SET-001 produces deterministic transfers that bring all member nets to zero', () => {
    const nets = computeMemberNets(
      ['a', 'b', 'c'],
      [
        {
          payerMemberId: 'a',
          amountMinor: 9000n,
          splits: [
            { memberId: 'a', amountMinor: 3000n },
            { memberId: 'b', amountMinor: 3000n },
            { memberId: 'c', amountMinor: 3000n },
          ],
        },
        {
          payerMemberId: 'b',
          amountMinor: 3000n,
          splits: [
            { memberId: 'a', amountMinor: 1500n },
            { memberId: 'b', amountMinor: 1500n },
          ],
        },
      ],
      [],
    );
    // a: paid 9000 - alloc 4500 = +4500
    // b: paid 3000 - alloc 4500 = -1500
    // c: paid 0    - alloc 3000 = -3000
    expect(nets.reduce((acc, n) => acc + n.netMinor, 0n)).toBe(0n);

    const suggestions = computeSettlementSuggestions(nets);
    expect(suggestions).toEqual([
      { payerMemberId: 'c', receiverMemberId: 'a', amountMinor: 3000n },
      { payerMemberId: 'b', receiverMemberId: 'a', amountMinor: 1500n },
    ]);

    // Applying all suggestions brings every member net to 0
    const afterNets = computeMemberNets(
      ['a', 'b', 'c'],
      [
        {
          payerMemberId: 'a',
          amountMinor: 9000n,
          splits: [
            { memberId: 'a', amountMinor: 3000n },
            { memberId: 'b', amountMinor: 3000n },
            { memberId: 'c', amountMinor: 3000n },
          ],
        },
        {
          payerMemberId: 'b',
          amountMinor: 3000n,
          splits: [
            { memberId: 'a', amountMinor: 1500n },
            { memberId: 'b', amountMinor: 1500n },
          ],
        },
      ],
      suggestions,
    );
    expect(afterNets.every((n) => n.netMinor === 0n)).toBe(true);
  });

  it('AC-SET-002 reduces remaining suggestion after partial settlement', () => {
    const nets = computeMemberNets(
      ['a', 'b'],
      [
        {
          payerMemberId: 'b',
          amountMinor: 10000n,
          splits: [
            { memberId: 'a', amountMinor: 5000n },
            { memberId: 'b', amountMinor: 5000n },
          ],
        },
      ],
      [{ payerMemberId: 'a', receiverMemberId: 'b', amountMinor: 2000n }],
    );
    const suggestions = computeSettlementSuggestions(nets);
    expect(suggestions).toEqual([
      { payerMemberId: 'a', receiverMemberId: 'b', amountMinor: 3000n },
    ]);
  });
});
