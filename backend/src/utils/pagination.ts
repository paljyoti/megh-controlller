// Shared server-side pagination helpers. Contract (documented in docs/PAGINATION.md):
//   request : ?page=1&limit=10&search=&sortBy=&sortOrder=asc|desc  (+ endpoint-specific filters)
//   response: { data: [...], pagination: { page, limit, totalRecords, totalPages } }
// Wrap the response in ApiResponse like every other controller: { data: { data, pagination } }.

export const DEFAULT_PAGE_SIZE = 10;
export const MAX_PAGE_SIZE = 100;
// Upper bound for `page`. Keeps skip = (page - 1) * limit (at most ~1e8) well inside the integer
// range the database layer accepts, so an absurd ?page= returns an empty page instead of an error.
export const MAX_PAGE = 1_000_000;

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

// Only plain strings/numbers count; arrays or objects (?page=1&page=2) fall back to the default.
// A digit string too long for a number parses to Infinity, which the clamps below bound.
const toInt = (v: unknown): number =>
  typeof v === "string" || typeof v === "number" ? Number.parseInt(String(v), 10) : NaN;

export const parsePagination = (
  query: Record<string, unknown>,
  opts: { defaultLimit?: number; maxLimit?: number } = {}
): PageParams => {
  const maxLimit = opts.maxLimit ?? MAX_PAGE_SIZE;
  const defaultLimit = opts.defaultLimit ?? DEFAULT_PAGE_SIZE;
  const rawLimit = toInt(query.limit);
  const limit = Number.isNaN(rawLimit) ? defaultLimit : Math.min(Math.max(rawLimit, 1), maxLimit);
  const rawPage = toInt(query.page);
  const page = Number.isNaN(rawPage) ? 1 : Math.min(Math.max(rawPage, 1), MAX_PAGE);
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
