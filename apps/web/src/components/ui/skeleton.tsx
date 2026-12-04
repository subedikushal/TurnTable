'use client';

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="tt-card animate-pulse p-5">
      <div className="h-4 w-32 rounded-md bg-[var(--bg-subtle)]" />
      <div className="mt-4 space-y-2.5">
        {Array.from({ length: lines }).map((_, idx) => (
          <div
            key={idx}
            className="h-10 rounded-xl bg-[var(--bg-subtle)]"
            style={{ opacity: 1 - idx * 0.18 }}
          />
        ))}
      </div>
    </div>
  );
}
