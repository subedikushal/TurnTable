'use client';

import { useState } from 'react';
import type {
  ExpenseCategoryBreakdownDto,
  ExpenseTrendPointDto,
  HeatmapDayDto,
  MemberFinancialSummaryDto,
  ResponsibilityMixItemDto,
} from '@/lib/api';
import { EXPENSE_CATEGORY_META, formatMoney } from '@/lib/format';

export function SpendingTrendChart({
  data,
  currency,
}: {
  data: ExpenseTrendPointDto[];
  currency: string;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  if (data.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-[var(--ink-muted)]">
        No spending recorded in this date range.
      </p>
    );
  }

  const maxVal = Math.max(1, ...data.map((d) => d.amount_minor));
  const width = 560;
  const height = 180;
  const padL = 12;
  const padR = 12;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const points = data.map((d, idx) => {
    const x = data.length === 1 ? padL + plotW / 2 : padL + (idx / (data.length - 1)) * plotW;
    const y = padT + plotH - (d.amount_minor / maxVal) * plotH;
    return { ...d, x, y };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1]!.x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0]!.x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const selected = activeIdx !== null ? points[activeIdx] : points[points.length - 1];
  const tickStep = Math.max(1, Math.ceil(points.length / 5));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[var(--ink-secondary)]">
          {selected && (
            <>
              <span className="font-medium text-[var(--ink-primary)]">{selected.label}:</span>
              <span className="tabular-nums font-semibold text-[var(--accent-ink)]">
                {formatMoney(selected.amount_minor, currency)}
              </span>
              <span className="text-[var(--ink-muted)]">
                ({selected.count} {selected.count === 1 ? 'expense' : 'expenses'})
              </span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="text-xs font-medium text-[var(--ink-secondary)] underline-offset-4 hover:text-[var(--ink-primary)] hover:underline"
        >
          {showTable ? 'View chart' : 'View values'}
        </button>
      </div>

      {showTable ? (
        <div className="max-h-56 overflow-y-auto rounded-xl border border-[var(--border-hairline)]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
              <tr>
                <th className="px-3 py-2 font-medium">Period</th>
                <th className="px-3 py-2 text-right font-medium">Expenses</th>
                <th className="px-3 py-2 text-right font-medium">Shared spend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {data.map((row) => (
                <tr key={row.bucket_key}>
                  <td className="px-3 py-2 text-[var(--ink-primary)]">{row.label}</td>
                  <td className="tabular-nums px-3 py-2 text-right text-[var(--ink-secondary)]">
                    {row.count}
                  </td>
                  <td className="tabular-nums px-3 py-2 text-right font-medium text-[var(--ink-primary)]">
                    {formatMoney(row.amount_minor, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-44 w-full overflow-visible"
          role="img"
          aria-label="Shared household spending over time"
        >
          {[0, 0.5, 1].map((ratio) => {
            const y = padT + plotH * (1 - ratio);
            return (
              <line
                key={ratio}
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="var(--border-hairline)"
                strokeDasharray={ratio === 0 ? undefined : '3 3'}
                strokeWidth="1"
              />
            );
          })}
          {areaPath && <path d={areaPath} fill="var(--accent)" fillOpacity="0.09" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {points.map((pt, idx) => {
            const isSelected = selected?.bucket_key === pt.bucket_key;
            return (
              <g key={pt.bucket_key}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 4.5 : 2.5}
                  fill={isSelected ? 'var(--accent)' : 'var(--bg-surface)'}
                  stroke="var(--accent)"
                  strokeWidth="2"
                />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={14}
                  fill="transparent"
                  className="cursor-pointer"
                  tabIndex={0}
                  aria-label={`${pt.label}: ${formatMoney(pt.amount_minor, currency)}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onFocus={() => setActiveIdx(idx)}
                  onClick={() => setActiveIdx(idx)}
                />
                {((idx % tickStep === 0 &&
                  points.length - 1 - idx >= Math.max(2, Math.ceil(tickStep * 0.6))) ||
                  idx === points.length - 1) && (
                  <text
                    x={pt.x}
                    y={height - 6}
                    textAnchor={idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'}
                    fontSize="10"
                    fill="var(--ink-muted)"
                  >
                    {pt.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export function CategoryBreakdownChart({
  categories,
  totalMinor,
  currency,
}: {
  categories: ExpenseCategoryBreakdownDto[];
  totalMinor: number;
  currency: string;
}) {
  if (categories.length === 0 || totalMinor <= 0) {
    return (
      <p className="py-8 text-center text-sm text-[var(--ink-muted)]">
        No category spend in this period.
      </p>
    );
  }

  // Per Analytics Spec: Donut <= 6 categories, horizontal bars when > 6
  const useDonut = categories.length <= 6;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
      {useDonut && (
        <div className="relative mx-auto flex h-40 w-40 shrink-0 items-center justify-center sm:mx-0">
          <svg
            viewBox="0 0 150 150"
            className="h-40 w-40 -rotate-90"
            role="img"
            aria-label="Spending distribution by category"
          >
            {(() => {
              let offset = 0;
              return categories.map((cat) => {
                const dash = cat.share * circumference;
                const currentOffset = offset;
                offset += dash;
                const meta = EXPENSE_CATEGORY_META[cat.category] ?? EXPENSE_CATEGORY_META.OTHER!;
                return (
                  <circle
                    key={cat.category}
                    cx="75"
                    cy="75"
                    r={radius}
                    fill="none"
                    stroke={meta.color}
                    strokeWidth="16"
                    strokeDasharray={`${Math.max(0, dash - 1.5)} ${circumference}`}
                    strokeDashoffset={-currentOffset}
                  />
                );
              });
            })()}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[11px] font-medium text-[var(--ink-muted)]">Total</span>
            <span className="tabular-nums text-sm font-semibold text-[var(--ink-primary)]">
              {formatMoney(totalMinor, currency)}
            </span>
          </div>
        </div>
      )}

      <div className="flex-1 space-y-2.5">
        {categories.map((cat) => {
          const meta = EXPENSE_CATEGORY_META[cat.category] ?? EXPENSE_CATEGORY_META.OTHER!;
          const pct = Math.round(cat.share * 100);
          return (
            <div key={cat.category} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span className="font-medium text-[var(--ink-primary)]">{meta.label}</span>
                </div>
                <div className="tabular-nums flex items-center gap-2">
                  <span className="text-[var(--ink-muted)]">{pct}%</span>
                  <span className="font-semibold text-[var(--ink-primary)]">
                    {formatMoney(cat.amount_minor, currency)}
                  </span>
                </div>
              </div>
              {!useDonut && (
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(2, pct)}%`, backgroundColor: meta.color }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function FrontedVsAllocatedChart({
  members,
  currency,
}: {
  members: MemberFinancialSummaryDto[];
  currency: string;
}) {
  if (members.length === 0) {
    return <p className="py-6 text-center text-sm text-[var(--ink-muted)]">No member data.</p>;
  }
  const maxVal = Math.max(1, ...members.flatMap((m) => [m.fronted_minor, m.allocated_minor]));

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 text-xs text-[var(--ink-secondary)]">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" /> Fronted (paid)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--info)]" /> Allocated share
        </span>
      </div>
      <div className="space-y-3.5">
        {members.map((m) => (
          <div key={m.member_id} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--ink-primary)]">{m.display_name}</span>
              <span className="tabular-nums text-[var(--ink-secondary)]">
                Paid {formatMoney(m.fronted_minor, currency)} · Share{' '}
                {formatMoney(m.allocated_minor, currency)}
              </span>
            </div>
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)]"
                  style={{ width: `${(m.fronted_minor / maxVal) * 100}%` }}
                />
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                <div
                  className="h-full rounded-full bg-[var(--info)]"
                  style={{ width: `${(m.allocated_minor / maxVal) * 100}%` }}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ResponsibilityMixChart({ items }: { items: ResponsibilityMixItemDto[] }) {
  if (items.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-[var(--ink-muted)]">
        No completions recorded in this range.
      </p>
    );
  }
  const maxVal = Math.max(1, ...items.map((i) => i.completed_count));

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 text-xs text-[var(--ink-secondary)]">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" /> On time
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--warn)]" /> Late
        </span>
      </div>
      <div className="space-y-3">
        {items.map((m) => {
          const onTimePct = (m.on_time_count / maxVal) * 100;
          const latePct = (m.late_count / maxVal) * 100;
          return (
            <div key={m.member_id} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--ink-primary)]">{m.display_name}</span>
                <span className="tabular-nums text-[var(--ink-secondary)]">
                  {m.completed_count} done ({m.on_time_count} on time, {m.late_count} late)
                  {m.coverage_count > 0 ? ` · ${m.coverage_count} covered` : ''}
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                <div className="h-full bg-[var(--accent)]" style={{ width: `${onTimePct}%` }} />
                <div className="h-full bg-[var(--warn)]" style={{ width: `${latePct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ActivityHeatmap({ days }: { days: HeatmapDayDto[] }) {
  if (days.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-[var(--ink-muted)]">
        No scheduled activity in this date range.
      </p>
    );
  }
  const recent = days.slice(-42);
  const maxTotal = Math.max(1, ...recent.map((d) => d.total_count));

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-7 gap-1.5">
        {recent.map((day) => {
          const intensity = day.total_count / maxTotal;
          const bg =
            day.overdue_count > 0
              ? 'var(--warn)'
              : intensity > 0.7
                ? 'var(--accent)'
                : intensity > 0.35
                  ? 'color-mix(in srgb, var(--accent) 55%, var(--bg-subtle))'
                  : 'color-mix(in srgb, var(--accent) 25%, var(--bg-subtle))';
          return (
            <div
              key={day.local_date}
              title={`${day.local_date}: ${day.completed_count}/${day.total_count} completed${day.overdue_count > 0 ? `, ${day.overdue_count} overdue` : ''}`}
              className="flex aspect-square flex-col items-center justify-center rounded-lg text-[10px] font-medium tabular-nums"
              style={{
                backgroundColor: bg,
                color: intensity > 0.55 || day.overdue_count > 0 ? '#FFFFFF' : 'var(--ink-primary)',
              }}
            >
              {day.local_date.slice(-2)}
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
        <span>{recent[0]?.local_date}</span>
        <span>Lighter = fewer turns · Darker = busier · Terracotta = overdue</span>
        <span>{recent[recent.length - 1]?.local_date}</span>
      </div>
    </div>
  );
}
