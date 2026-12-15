import Link from "next/link";
import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { DateFilter } from "@/components/date-filter";
import { WorkspaceHeader } from "@/components/workspace-header";
import { OfflineActivity } from "@/components/offline-activity";
import { InventoryEntryForm } from "@/components/inventory-entry-form";
import { RecordPagination, readPage, RECORD_PAGE_SIZE } from "@/components/record-pagination";
import { activeBusinessDay, isTodaySession } from "@/lib/active-business-day";
import { requireInventoryOperator } from "@/lib/auth";
import { db } from "@/lib/db";
import { entryLabels } from "@/lib/inventory-labels";
import { formatMinor } from "@/lib/money";
import { dateHref, recordDateFilter, type ReportFilters } from "@/lib/report-period";

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<ReportFilters> }) {
  const operator = await requireInventoryOperator();
  if (!operator) redirect("/");
  const owner = operator.role === "BOSS";
  const filters = await searchParams;
  const scope = recordDateFilter(filters);
  const page = readPage(filters.page);
  const [day, products, entries] = await Promise.all([
    activeBusinessDay(db),
    db.gasProduct.findMany({
      where: { brand: { isActive: true } },
      select: { id: true, sizeKg: true, fullQty: true, reservedQty: true, emptyQty: true, refillCostMinor: true, outrightCostMinor: true, costEstimated: true, brand: { select: { name: true } } },
      orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }],
    }),
    db.inventoryEntry.findMany({
      where: { createdAt: scope.range },
      include: { recordedBy: { select: { name: true } }, lines: {
        include: { product: { select: { sizeKg: true, brand: { select: { name: true } } } } },
      } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * RECORD_PAGE_SIZE, take: RECORD_PAGE_SIZE + 1,
    }),
  ]);
  return (
    <main className="shell">
      {owner ? <BossHeader name={operator.name} active="purchases" /> : <WorkspaceHeader name={operator.name} active="/dashboard/purchases" manager />}
      <section className="content cash-workspace">
        <div className="page-title-row"><h1 className="page-title">Purchases and stock entries</h1><Link className="secondary" href="/dashboard/inventory">Back to inventory</Link></div>
        <div className="cash-layout">
          {!owner && <OfflineActivity accountId={operator.id} />}
          {!isTodaySession(day) && <p role="status">{day ? "Previous day still open. Close it and start today before posting inventory." : "Open today’s yard session before posting inventory."} Keep the delivery note for the entry.</p>}
          <InventoryEntryForm dayId={isTodaySession(day) ? day?.id : undefined} offlineAccountId={owner ? undefined : operator.id} canAdjust={owner} products={products.map(({ brand, sizeKg, ...product }) => ({ ...product, label: `${brand.name} ${sizeKg} kg` }))} />
          <section className="card cash-list">
            <h2>Entry history</h2>
            <DateFilter action="/dashboard/purchases" period={scope.period} filters={filters} invalid={scope.invalid} />
            {!entries.length && <p className="subtle">No entries on this page.</p>}
            {entries.slice(0, RECORD_PAGE_SIZE).map(entry => {
              const acquisition = entry.type === "PURCHASE" || entry.type === "EXCHANGE";
              const estimated = entry.lines.some(line => line.costEstimated);
              const total = entry.lines.reduce((sum, line) => sum + line.fullQuantity * (line.unitCostMinor ?? 0), entry.extraCostMinor);
              return (
                <article className="cash-record" key={entry.id}>
                  <div className="cash-record-heading"><h3>{entryLabels[entry.type]}</h3><strong>{entry.referenceNo}</strong></div>
                  <p className="subtle">{entry.recordedBy.name} · {entry.createdAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}</p>
                  {entry.party && <p>{entry.party}{entry.externalReference && ` · ${entry.externalReference}`}</p>}
                  <ul className="discount-lines">{entry.lines.map(line => (
                    <li key={line.id}>
                      {line.product.brand.name} {line.product.sizeKg} kg · {line.fullQuantity} full / {line.emptyQuantity} empty
                      {line.unitCostMinor !== null && ` · ${formatMinor(line.unitCostMinor)} each${line.costEstimated ? " (sample)" : ""}`}
                    </li>
                  ))}</ul>
                  {entry.extraCostMinor > 0 && <p>Additional acquisition costs {formatMinor(entry.extraCostMinor)}</p>}
                  {acquisition && <p><strong>{estimated ? "Estimated acquisition total" : "Acquisition total"} {formatMinor(total)}</strong></p>}
                  {entry.notes && <p>{entry.notes}</p>}
                </article>
              );
            })}
            <RecordPagination page={page} hasMore={entries.length > RECORD_PAGE_SIZE} href={next => dateHref("/dashboard/purchases", scope.params, { page: String(next) })} />
          </section>
        </div>
      </section>
    </main>
  );
}
