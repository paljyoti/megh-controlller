import React from "react";

// Reusable pager for server-paginated tables (see hooks/usePaginatedQuery.ts, docs/PAGINATION.md).
// Hides itself when there are no records. Pass onLimitChange to show the page-size selector.

interface PaginationProps {
  page: number;
  limit: number;
  totalRecords: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  pageSizeOptions?: number[];
  disabled?: boolean;
}

// 1 … 4 5 [6] 7 8 … 25
const pageWindow = (page: number, totalPages: number): (number | "…")[] => {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set<number>([1, totalPages, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (page >= totalPages - 2) [totalPages - 3, totalPages - 2, totalPages - 1].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1]! > 1) out.push("…");
    out.push(p);
  });
  return out;
};

const btn =
  "min-w-[2rem] px-2.5 py-1 rounded-md border text-sm border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent";

const Pagination: React.FC<PaginationProps> = ({
  page,
  limit,
  totalRecords,
  totalPages,
  onPageChange,
  onLimitChange,
  pageSizeOptions = [10, 25, 50, 100],
  disabled = false,
}) => {
  if (totalRecords === 0) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, totalRecords);
  const go = (p: number) => onPageChange(Math.min(Math.max(p, 1), totalPages));

  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-sm text-gray-600 dark:text-gray-300">
      <div className="flex items-center gap-3">
        <span>
          Showing {from}–{to} of {totalRecords} records
        </span>
        {onLimitChange && (
          <label className="flex items-center gap-1.5">
            <span className="text-gray-500 dark:text-gray-400">Rows</span>
            <select
              value={limit}
              disabled={disabled}
              onChange={(e) => onLimitChange(Number(e.target.value))}
              className="border border-gray-300 dark:border-slate-600 rounded-md px-2 py-1 bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
            >
              {pageSizeOptions.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button className={btn} disabled={disabled || page <= 1} onClick={() => go(1)} aria-label="First page">
            «
          </button>
          <button className={btn} disabled={disabled || page <= 1} onClick={() => go(page - 1)}>
            Previous
          </button>
          {pageWindow(page, totalPages).map((p, i) =>
            p === "…" ? (
              <span key={`gap-${i}`} className="px-1 text-gray-400">
                …
              </span>
            ) : (
              <button
                key={p}
                disabled={disabled}
                onClick={() => go(p)}
                aria-current={p === page ? "page" : undefined}
                className={`${btn} ${p === page ? "!bg-blue-600 !border-blue-600 !text-white" : ""}`}
              >
                {p}
              </button>
            )
          )}
          <button className={btn} disabled={disabled || page >= totalPages} onClick={() => go(page + 1)}>
            Next
          </button>
          <button className={btn} disabled={disabled || page >= totalPages} onClick={() => go(totalPages)} aria-label="Last page">
            »
          </button>
        </div>
      )}
    </div>
  );
};

export default Pagination;
