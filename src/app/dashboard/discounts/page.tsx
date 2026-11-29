import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { DiscountRecord, discountRecordSelect } from "@/components/discount-record";
import { DiscountReview } from "@/components/discount-review";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { requireActiveOwner } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function OwnerDiscountsPage({ searchParams }: {
  searchParams: Promise<{ page?: string | string[]; view?: string | string[] }>;
}) {
  const owner = await requireActiveOwner();
  if (!owner) redirect("/");
  const params = await searchParams;
  const page = readPage(params.page);
  const pendingOnly = params.view !== "all";
  const records = await db.discountRequest.findMany({
    where: pendingOnly ? { status: "PENDING" } : undefined,
    select: discountRecordSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
  });
  return (
    <main className="shell">
      <BossHeader name={owner.name} active="discounts" />
      <section className="content cash-workspace">
        <div className="page-title-row"><div><h1 className="page-title">Discount requests</h1>
          <p className="subtle">Review worker orders and approve a discount rate in KES per kilogram.</p></div>
        </div>
        <nav className="payment-filters" aria-label="Discount requests">
          <Link href="/dashboard/discounts" aria-current={pendingOnly ? "page" : undefined}>Awaiting review</Link>
          <Link href="/dashboard/discounts?view=all" aria-current={!pendingOnly ? "page" : undefined}>All requests and decisions</Link>
        </nav>
        <section className="card cash-list">
          {records.length ? records.slice(0, RECORD_PAGE_SIZE).map(record => (
              <article className="cash-record" key={record.id}>
                <DiscountRecord record={record} />
                {(record.status === "PENDING" || record.status === "APPROVED") && (
                  <DiscountReview key={record.version} quote={{
                    id: record.id, status: record.status, version: record.version,
                    rateMinor: record.rateMinor, discountMinor: record.discountMinor,
                    subtotalMinor: record.subtotalMinor, weightKg: record.weightKg,
                  }} />
                )}
              </article>
          )) : <p className="subtle">No {pendingOnly ? "requests awaiting review" : "discount requests yet"}.</p>}
          <RecordPagination page={page} hasMore={records.length > RECORD_PAGE_SIZE} href={next => `/dashboard/discounts?view=${pendingOnly ? "pending" : "all"}&page=${next}`} />
        </section>
      </section>
    </main>
  );
}
