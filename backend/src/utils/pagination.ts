// Shared server-side pagination helpers. Contract (documented in docs/PAGINATION.md):
//   request : ?page=1&limit=10&search=&sortBy=&sortOrder=asc|desc  (+ endpoint-specific filters)
//   response: { data: [...], pagination: { page, limit, totalRecords, totalPages } }
// Wrap the response in ApiResponse like every other controller: { data: { data, pagination } }.

export const DEFAULT_PAGE_SIZE = 10;
export const MAX_PAGE_SIZE = 100;

export interface PageParams {
  page: number;
  limit: number;
  skip: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  totalRecords: number;
  totalPages: number;
}

const toInt = (v: unknown): number => {
  const n = Number.parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? n : NaN;
};

export const parsePagination = (
  query: Record<string, unknown>,
  opts: { defaultLimit?: number; maxLimit?: number } = {}
): PageParams => {
  const maxLimit = opts.maxLimit ?? MAX_PAGE_SIZE;
  const defaultLimit = opts.defaultLimit ?? DEFAULT_PAGE_SIZE;
  const rawLimit = toInt(query.limit);
  const limit = Number.isNaN(rawLimit) ? defaultLimit : Math.min(Math.max(rawLimit, 1), maxLimit);
  const rawPage = toInt(query.page);
  const page = Number.isNaN(rawPage) ? 1 : Math.max(rawPage, 1);
  return { page, limit, skip: (page - 1) * limit };
};

export const buildPagination = (page: number, limit: number, totalRecords: number): PaginationMeta => ({
  page,
  limit,
  totalRecords,
  totalPages: Math.max(1, Math.ceil(totalRecords / limit)),
});

// Only whitelisted columns can be sorted on. `id` is always appended as a tie-breaker so rows
// with equal sort values never repeat or go missing between pages.
export const parseSort = (
  query: Record<string, unknown>,
  allowed: readonly string[],
  fallback: { field: string; order: "asc" | "desc" }
): Array<Record<string, "asc" | "desc">> => {
  const requested = typeof query.sortBy === "string" ? query.sortBy : "";
  const field = allowed.includes(requested) ? requested : fallback.field;
  const order: "asc" | "desc" =
    query.sortOrder === "asc" || query.sortOrder === "desc"
      ? query.sortOrder
      : field === requested
        ? "asc"
        : fallback.order;
  const sort: Array<Record<string, "asc" | "desc">> = [{ [field]: order }];
  if (field !== "id") sort.push({ id: order });
  return sort;
};

export const cleanSearch = (v: unknown, max = 100): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
