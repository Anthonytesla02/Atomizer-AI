export function LibrarySkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" aria-busy="true" aria-label="Loading course library">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="bg-white border border-[#182230]/10 rounded-2xl overflow-hidden p-5 space-y-4"
        >
          <div className="aspect-[4/3] w-full rounded-xl bg-[#182230]/8 skeleton-pulse" />
          <div className="space-y-2.5">
            <div className="h-3 w-28 rounded bg-[#182230]/10 skeleton-pulse" />
            <div className="h-5 w-4/5 rounded bg-[#182230]/12 skeleton-pulse" />
            <div className="h-3.5 w-full rounded bg-[#182230]/8 skeleton-pulse" />
            <div className="h-3.5 w-2/3 rounded bg-[#182230]/8 skeleton-pulse" />
          </div>
          <div className="pt-2 flex items-center justify-between">
            <div className="h-3 w-24 rounded bg-[#182230]/10 skeleton-pulse" />
            <div className="h-9 w-28 rounded-lg bg-[#1D4ED8]/15 skeleton-pulse" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function LessonSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading lesson content">
      <div className="space-y-3 pb-6 border-b border-[#182230]/10">
        <div className="h-3 w-40 rounded bg-[#182230]/10 skeleton-pulse" />
        <div className="h-7 w-3/4 rounded bg-[#182230]/12 skeleton-pulse" />
        <div className="h-4 w-1/2 rounded bg-[#182230]/8 skeleton-pulse" />
      </div>
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="bg-white border border-[#182230]/10 rounded-2xl p-6 space-y-4"
        >
          <div className="h-5 w-2/5 rounded bg-[#182230]/12 skeleton-pulse" />
          <div className="space-y-2">
            <div className="h-3.5 w-full rounded bg-[#182230]/8 skeleton-pulse" />
            <div className="h-3.5 w-11/12 rounded bg-[#182230]/8 skeleton-pulse" />
            <div className="h-3.5 w-4/5 rounded bg-[#182230]/8 skeleton-pulse" />
          </div>
          {idx === 1 && (
            <div className="h-44 w-full rounded-xl bg-[#182230]/6 skeleton-pulse" />
          )}
        </div>
      ))}
    </div>
  );
}

export function ProcessingSkeleton({
  stageLabel,
  processedPages,
  totalPages,
}: {
  stageLabel: string;
  processedPages: number;
  totalPages: number;
}) {
  const pct = totalPages > 0 ? Math.min(100, Math.round((processedPages / totalPages) * 100)) : 12;
  return (
    <div
      className="bg-white border border-[#182230]/10 rounded-2xl p-6 md:p-8 space-y-6"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#1D4ED8] mb-1">
            Processing All Pages Before Unlocking
          </p>
          <h3 className="text-lg font-semibold text-[#182230]">{stageLabel}</h3>
        </div>
        <span className="font-mono text-sm font-medium text-[#182230] tabular-nums">
          {processedPages} / {totalPages} pages · {pct}%
        </span>
      </div>

      <div className="w-full h-2 bg-[#182230]/10 rounded-full overflow-hidden">
        <div
          className="h-full bg-[#1D4ED8] transition-all duration-300"
          style={{ width: `${Math.max(8, pct)}%` }}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
        {[0, 1].map((card) => (
          <div
            key={card}
            className="border border-[#182230]/8 rounded-xl p-4 space-y-3 bg-[#F7F8FA]/60"
          >
            <div className="h-3.5 w-1/2 rounded bg-[#182230]/12 skeleton-pulse" />
            <div className="h-3 w-full rounded bg-[#182230]/8 skeleton-pulse" />
            <div className="h-3 w-5/6 rounded bg-[#182230]/8 skeleton-pulse" />
            <div className="h-20 w-full rounded-lg bg-[#182230]/6 skeleton-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
}
