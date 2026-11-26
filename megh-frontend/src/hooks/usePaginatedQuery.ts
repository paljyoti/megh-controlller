import { useCallback, useEffect, useRef, useState } from "react";

// Shared server-side pagination state for data tables. See docs/PAGINATION.md.
//
//   const q = usePaginatedQuery<Row>({
//     fetcher: (p) => api.listMyDevices(p).then((r) => r.data.data),   // -> { data, pagination }
//     filters: { search, status },     // any change resets to page 1
//   });
//   <Table rows={q.rows} loading={q.loading} /> <Pagination {...q.pagination} ... />

export interface PaginationMeta {
  page: number;
  limit: number;
  totalRecords: number;
  totalPages: number;
}

export interface PagedResponse<T> {
  data: T[];
  pagination: PaginationMeta;
}

type Params = Record<string, string | number>;

export function useDebouncedValue<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

export function usePaginatedQuery<T>(opts: {
  fetcher: (params: Params) => Promise<PagedResponse<T>>;
  filters?: Record<string, string | number | undefined>;
  initialLimit?: number;
}) {
  const { filters = {}, initialLimit = 10 } = opts;
  const fetcherRef = useRef(opts.fetcher);
  fetcherRef.current = opts.fetcher;

  const [page, setPage] = useState(1);
  const [limit, setLimitState] = useState(initialLimit);
  const [rows, setRows] = useState<T[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: initialLimit,
    totalRecords: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);

  // Filters change -> back to page 1 (a stale page number would show an empty table).
  const filterKey = JSON.stringify(filters);
  const lastFilterKey = useRef(filterKey);
  useEffect(() => {
    if (lastFilterKey.current !== filterKey) {
      lastFilterKey.current = filterKey;
      setPage(1);
    }
  }, [filterKey]);

  const requestId = useRef(0);
  useEffect(() => {
    // Wait for the page reset above so a filter change issues one request, not two.
    if (lastFilterKey.current !== filterKey) return;
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    const params: Params = { page, limit };
    for (const [k, v] of Object.entries(filters)) {
      if (v !== undefined && v !== "") params[k] = v;
    }
    fetcherRef.current(params)
      .then((res) => {
        if (id !== requestId.current) return; // a newer request superseded this one
        // Rows were deleted/filtered away and this page no longer exists: step back.
        if (res.pagination.totalRecords > 0 && page > res.pagination.totalPages) {
          setPage(res.pagination.totalPages);
          return;
        }
        setRows(res.data);
        setPagination(res.pagination);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (id !== requestId.current) return;
        const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
        setError(msg || "Failed to load data");
        setRows([]);
        setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, limit, filterKey, reloadTick]);

  const setLimit = useCallback((n: number) => {
    setLimitState(n);
    setPage(1);
  }, []);
  const refetch = useCallback(() => setReloadTick((t) => t + 1), []);

  return { rows, pagination, loading, error, page, limit, setPage, setLimit, refetch };
}

// Fetches every row matching `filters` by walking the pages (100 per request). For Export, which
// must cover all matching records, not just the page on screen.
export async function fetchAllPages<T>(
  fetcher: (params: Params) => Promise<PagedResponse<T>>,
  filters: Record<string, string | number | undefined> = {}
): Promise<T[]> {
  const base: Params = {};
  for (const [k, v] of Object.entries(filters)) if (v !== undefined && v !== "") base[k] = v;
  const out: T[] = [];
  let page = 1;
  for (;;) {
    const res = await fetcher({ ...base, page, limit: 100 });
    out.push(...res.data);
    if (page >= res.pagination.totalPages || res.data.length === 0) break;
    page += 1;
  }
  return out;
}
