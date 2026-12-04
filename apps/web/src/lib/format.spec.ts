import { describe, expect, it } from 'vitest';
import {
  buildRRuleFromPreset,
  formatMoney,
  parseMajorToMinor,
  previewNextAssignments,
  previewSplits,
} from './format';

describe('Web formatting and pure preview helpers', () => {
  it('parses major currency strings to exact integer minor units without float drift', () => {
    expect(parseMajorToMinor('19.99', 'USD')).toBe(1999);
    expect(parseMajorToMinor('$1,234.5', 'USD')).toBe(123450);
    expect(parseMajorToMinor('500', 'JPY')).toBe(500);
    expect(parseMajorToMinor('12.345', 'USD')).toBeNull();
    expect(formatMoney(1999, 'USD')).toBe('$19.99');
  });

  it('previews equal and percentage splits summing exactly to total', () => {
    const eq = previewSplits(1000, 'EQUAL', ['b', 'a', 'c'], {});
    expect(eq.valid).toBe(true);
    expect(eq.resolved).toEqual({ a: 334, b: 333, c: 333 });

    const pct = previewSplits(10000, 'PERCENTAGE', ['a', 'b'], { a: '40', b: '60' });
    expect(pct.valid).toBe(true);
    expect(pct.resolved).toEqual({ a: 4000, b: 6000 });

    const bad = previewSplits(9000, 'EXACT', ['a', 'b'], { a: '45.00', b: '44.99' });
    expect(bad.valid).toBe(false);
  });

  it('previews next 5 round-robin assignments and builds RFC 5545 RRULEs', () => {
    const preview = previewNextAssignments({
      startDate: '2026-08-10',
      frequency: 'DAILY',
      weekdays: [],
      strategy: 'ROUND_ROBIN',
      fixedMemberId: '',
      rotationMemberIds: ['m1', 'm2', 'm3'],
      count: 5,
    });
    expect(preview.map((p) => p.memberId)).toEqual(['m1', 'm2', 'm3', 'm1', 'm2']);
    expect(buildRRuleFromPreset('WEEKDAYS', [], '2026-08-10')).toBe(
      'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
    );
    expect(buildRRuleFromPreset('ONCE', [], '2026-08-10')).toBeNull();
  });
});
