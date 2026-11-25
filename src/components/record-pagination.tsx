import Link from "next/link";

export const RECORD_PAGE_SIZE = 25;

export function readPage(value?: string | string[]) {
  const page = typeof value === "string" ? Number(value) : 1;
  return Number.isSafeInteger(page) && page > 0 && page <= 1_000_000 ? page : 1;
}

export function RecordPagination({ page, hasMore, href }: {
  page: number; hasMore: boolean; href: (page: number) => string;
}) {
  if (page === 1 && !hasMore) return null;
  return (
    <nav className="record-pagination" aria-label="Record pages">
      {page > 1 && <Link className="secondary" href={href(page - 1)}>Previous</Link>}
      <span>Page {page}</span>
      {hasMore && <Link className="secondary" href={href(page + 1)}>Next</Link>}
    </nav>
  );
}
