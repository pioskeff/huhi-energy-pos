import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { requireActiveOwner } from "@/lib/auth";
import { customerCategory } from "@/lib/business-report";
import { db } from "@/lib/db";

export default async function CustomersPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
}) {
  const owner = await requireActiveOwner();
  if (!owner) redirect("/");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const page = readPage(params.page);
  const digits = q.replace(/\D/g, "").replace(/^0/, "254");
  const clients = await db.client.findMany({
    where: q ? { OR: [{ name: { contains: q } }, { location: { contains: q } }, ...(digits ? [{ phone: { contains: digits } }] : [])] } : undefined,
    orderBy: [{ clientType: "desc" }, { name: "asc" }, { id: "asc" }],
    skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
    select: { id: true, name: true, phone: true, location: true, clientType: true },
  });
  return <main className="shell">
    <BossHeader name={owner.name} active="customers" />
    <section className="content">
      <div className="page-title-row"><h1 className="page-title">Customers</h1><Link className="secondary" href="/dashboard/reports#customers">Customer rankings</Link></div>
      <form className="business-filters" action="/dashboard/customers">
        <label className="form-label">Name, phone or location<input name="q" maxLength={120} defaultValue={q} type="search" /></label>
        <button className="primary" type="submit">Search</button>
      </form>
      <section className="card">
        {clients.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Customer directory"><table>
          <thead><tr><th scope="col">Name</th><th scope="col">Category</th><th scope="col">Phone</th><th scope="col">Location</th></tr></thead>
          <tbody>{clients.slice(0, RECORD_PAGE_SIZE).map(client => <tr key={client.id}>
            <td><Link className="table-link" href={`/dashboard/customers/${client.id}`}>{client.name}</Link></td>
            <td>{customerCategory(client.clientType)}</td><td>{client.phone}</td><td>{client.location ?? "—"}</td>
          </tr>)}</tbody>
        </table></div> : <p className="business-empty subtle">No matching customers on this page.</p>}
        <RecordPagination page={page} hasMore={clients.length > RECORD_PAGE_SIZE}
          href={next => `/dashboard/customers?${new URLSearchParams({ q, page: String(next) })}`} />
      </section>
    </section>
  </main>;
}
