export interface ActiveExpenseFact {
  payerMemberId: string;
  amountMinor: bigint;
  splits: readonly { memberId: string; amountMinor: bigint }[];
}

export interface ActiveSettlementFact {
  payerMemberId: string;
  receiverMemberId: string;
  amountMinor: bigint;
}

export interface MemberNetBalance {
  memberId: string;
  paidMinor: bigint;
  allocatedMinor: bigint;
  settlementsPaidMinor: bigint;
  settlementsReceivedMinor: bigint;
  netMinor: bigint; // positive => household owes member; negative => member owes household
}

export interface SuggestedTransfer {
  payerMemberId: string; // debtor
  receiverMemberId: string; // creditor
  amountMinor: bigint;
}

export function computeMemberNets(
  memberIds: readonly string[],
  expenses: readonly ActiveExpenseFact[],
  settlements: readonly ActiveSettlementFact[],
): MemberNetBalance[] {
  const map = new Map<
    string,
    {
      paid: bigint;
      allocated: bigint;
      settlementsPaid: bigint;
      settlementsReceived: bigint;
    }
  >();

  const ensure = (id: string) => {
    let entry = map.get(id);
    if (!entry) {
      entry = { paid: 0n, allocated: 0n, settlementsPaid: 0n, settlementsReceived: 0n };
      map.set(id, entry);
    }
    return entry;
  };

  for (const id of memberIds) ensure(id);

  for (const expense of expenses) {
    ensure(expense.payerMemberId).paid += expense.amountMinor;
    for (const split of expense.splits) {
      ensure(split.memberId).allocated += split.amountMinor;
    }
  }

  for (const settlement of settlements) {
    ensure(settlement.payerMemberId).settlementsPaid += settlement.amountMinor;
    ensure(settlement.receiverMemberId).settlementsReceived += settlement.amountMinor;
  }

  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([memberId, v]) => ({
      memberId,
      paidMinor: v.paid,
      allocatedMinor: v.allocated,
      settlementsPaidMinor: v.settlementsPaid,
      settlementsReceivedMinor: v.settlementsReceived,
      netMinor: v.paid - v.allocated + v.settlementsPaid - v.settlementsReceived,
    }));
}

export function computeSettlementSuggestions(
  memberNets: readonly MemberNetBalance[],
): SuggestedTransfer[] {
  const debtors = memberNets
    .filter((m) => m.netMinor < 0n)
    .map((m) => ({ memberId: m.memberId, remaining: -m.netMinor }))
    .sort((a, b) => {
      if (a.remaining !== b.remaining) return a.remaining > b.remaining ? -1 : 1;
      return a.memberId.localeCompare(b.memberId);
    });

  const creditors = memberNets
    .filter((m) => m.netMinor > 0n)
    .map((m) => ({ memberId: m.memberId, remaining: m.netMinor }))
    .sort((a, b) => {
      if (a.remaining !== b.remaining) return a.remaining > b.remaining ? -1 : 1;
      return a.memberId.localeCompare(b.memberId);
    });

  const transfers: SuggestedTransfer[] = [];
  let di = 0;
  let ci = 0;

  while (di < debtors.length && ci < creditors.length) {
    const debtor = debtors[di]!;
    const creditor = creditors[ci]!;
    const transferAmount =
      debtor.remaining < creditor.remaining ? debtor.remaining : creditor.remaining;

    if (transferAmount > 0n) {
      transfers.push({
        payerMemberId: debtor.memberId,
        receiverMemberId: creditor.memberId,
        amountMinor: transferAmount,
      });
      debtor.remaining -= transferAmount;
      creditor.remaining -= transferAmount;
    }

    if (debtor.remaining === 0n) di++;
    if (creditor.remaining === 0n) ci++;
  }

  return transfers;
}
