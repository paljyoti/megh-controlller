# Server-side pagination (reusable pattern)

Use this for any data table that can grow large. Implemented for My Devices, Users and
Organizations; Alarms keeps its own older API and only reuses the `<Pagination>` UI.

## API contract

Request (all optional): `?page=1&limit=10&search=&sortBy=&sortOrder=asc|desc` plus endpoint filters
(e.g. `status`, `role`).

- `limit` is clamped to 1–100 (default 10), `page` to >= 1.
- `sortBy` must be in the endpoint's whitelist, otherwise the default sort is used. `id` is always
  added as a tie-breaker so rows never repeat or vanish between pages.

Response (inside the usual `ApiResponse`, i.e. `res.data.data`):

```json
{ "data": [], "pagination": { "page": 1, "limit": 10, "totalRecords": 250, "totalPages": 25 } }
```

## Backend (`backend/src/utils/pagination.ts`)

```ts
const { page, limit, skip } = parsePagination(req.query);
const where = { AND: [roleScope(req), ...filters] };          // SAME where for rows and count
const [rows, totalRecords] = await Promise.all([
  prisma.thing.findMany({ where, orderBy: parseSort(req.query, ["name","createdAt"], { field: "createdAt", order: "desc" }), skip, take: limit }),
  prisma.thing.count({ where }),
]);
res.json(new ApiResponse(200, { data: rows, pagination: buildPagination(page, limit, totalRecords) }, "ok"));
```

Rules: apply the caller's RBAC scope inside `where` (so the count respects it), use `include`/`select`
(no per-row queries), never return the whole table. For very large append-only history (telemetry,
events) prefer cursor pagination (`WHERE id < :cursor ORDER BY id DESC LIMIT n`); offset paging gets
slow deep into big tables.

## Frontend

```tsx
const search = useDebouncedValue(searchText.trim());
const q = usePaginatedQuery<Row>({
  fetcher: (p) => api.listThings(p).then((r) => r.data.data),
  filters: { search, status },       // any change resets to page 1
});
// q.rows, q.loading, q.error, q.pagination, q.page, q.setPage, q.limit, q.setLimit, q.refetch
<Pagination page={q.pagination.page} limit={q.limit} totalRecords={q.pagination.totalRecords}
            totalPages={q.pagination.totalPages} onPageChange={q.setPage} onLimitChange={q.setLimit}
            disabled={q.loading} />
```

- **Loading / empty / error:** render a loading row while `q.loading && q.rows.length === 0`, the
  error in `q.error`, and "No … found" when `q.rows` is empty. `<Pagination>` hides itself at 0 records.
- **After delete / filter:** call `q.refetch()`. If the current page no longer exists the hook steps
  back to the last page automatically.
- **Export:** must cover all matching rows, not the visible page. Pass
  `fetchRows={() => fetchAllPages(fetcher, filters)}` to `ExportButton` (walks pages of 100).
- Omit `onLimitChange` to hide the page-size selector when the endpoint has a fixed page size.
