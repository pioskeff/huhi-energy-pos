import Link from "next/link";
import { redirect } from "next/navigation";
import { DiscountRecord, discountRecordSelect } from "@/components/discount-record";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { WorkspaceHeader } from "@/components/workspace-header";
import { WorkerHeader } from "@/components/worker-header";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function MyDiscountsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const user = await getActiveSession();
  if (!user) redirect("/login");
  const page = readPage((await searchParams).page);
  const records = await db.discountRequest.findMany({
    where: { workerId: user.id }, select: discountRecordSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
  });
  return (
    <main className="shell">
      {user.role === "MANAGER" && <WorkspaceHeader name={user.name} active="/pos/discounts" manager />}
      {user.role === "WORKER" && <WorkerHeader name={user.name} active="/pos/discounts" />}
      <div className="content cash-workspace">
      <div className="page-title-row"><h1 className="page-title">My discount requests</h1><Link className="secondary" href="/pos">Back to POS</Link></div>
      <section className="card cash-list">
        {records.length ? records.slice(0, RECORD_PAGE_SIZE).map(record => (
          <article className="cash-record" key={record.id}>
            <DiscountRecord record={record} />
            {(record.status === "PENDING" || record.status === "APPROVED") && <Link className="secondary" href={`/pos?discount=${record.id}`}>Open this order</Link>}
          </article>
        )) : <p className="subtle">No discount requests yet.</p>}
        <RecordPagination page={page} hasMore={records.length > RECORD_PAGE_SIZE} href={next => `/pos/discounts?page=${next}`} />
      </section>
      </div>
    </main>
  );
}
