import { redirect } from "next/navigation";
import { BossHeader } from "@/components/boss-header";
import { DayStatus } from "@/components/day-status";
import { WorkspaceHeader } from "@/components/workspace-header";
import { WorkerHeader } from "@/components/worker-header";
import { PosWorkspace, type RestoredDiscount } from "@/components/pos-workspace";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { BUSINESS_SETTINGS_ID } from "@/lib/business-settings";
import { discountStatusSelect, isCurrentDiscount } from "@/lib/discounts";
import { discountLinesSchema } from "@/lib/sale-order";
import { activeBusinessDay, isTodaySession } from "@/lib/active-business-day";

export default async function PosPage({ searchParams }: { searchParams: Promise<{ discount?: string | string[] }> }) {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  const { discount } = await searchParams;
  const [products, settings, saved, day] = await Promise.all([
    db.gasProduct.findMany({
      where: { brand: { isActive: true } },
      select: { id: true, sizeKg: true, refillPrice: true, outrightPrice: true, fullQty: true, reservedQty: true, emptyQty: true,
        brand: { select: { id: true, name: true, colorHex: true } } },
      orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }],
    }),
    db.businessSettings.findUniqueOrThrow({
      where: { id: BUSINESS_SETTINGS_ID },
      select: { paybillNumber: true, paybillAccount: true, discountMinimumKg: true },
    }),
    typeof discount === "string" ? db.discountRequest.findFirst({
      where: { id: discount, workerId: session.id, status: { in: ["PENDING", "APPROVED"] } },
      select: { ...discountStatusSelect, lines: true, orderHash: true, clientId: true, client: true },
    }) : null,
    activeBusinessDay(db),
  ]);
  const currentDay = isTodaySession(day);
  const fieldSale = session.role === "WORKER";
  const fieldStock = fieldSale && day ? await db.fieldStockBalance.findMany({
    where: { dayId: day.id, workerId: session.id },
    select: { productId: true, fullQty: true, emptyQty: true },
  }) : [];
  const handback = fieldSale && day ? await db.fieldStockReturn.findUnique({
    where: { dayId_workerId: { dayId: day.id, workerId: session.id } }, select: { referenceNo: true },
  }) : null;
  const assigned = new Map(fieldStock.map(row => [row.productId, row]));
  const catalogue = fieldSale ? products.map(product => ({
    ...product, fullQty: assigned.get(product.id)?.fullQty ?? 0, reservedQty: 0,
    emptyQty: assigned.get(product.id)?.emptyQty ?? 0,
  })) : products;
  let restored: RestoredDiscount | undefined;
  if (saved && await isCurrentDiscount(db, saved)) {
    const items = discountLinesSchema.parse(saved.lines);
    if (items.every(item => products.some(product => product.id === item.productId))) {
      restored = {
        client: saved.client, items,
        quote: {
          id: saved.id, status: saved.status, version: saved.version, rateMinor: saved.rateMinor,
          discountMinor: saved.discountMinor, subtotalMinor: saved.subtotalMinor, weightKg: saved.weightKg,
        },
      };
    }
  }
  return <main className="shell pos-shell">
    {session.role === "BOSS" ? <BossHeader name={session.name} active="pos" /> : session.role === "MANAGER" ? <WorkspaceHeader name={session.name} active="/pos" manager /> : <WorkerHeader name={session.name} active="/pos" />}
    <DayStatus key={day?.id ?? "closed"} initialReference={day?.referenceNo ?? null} previousDay={!!day && !currentDay} />
    <PosWorkspace
      key={session.id}
      accountId={session.id}
      offlineDayId={session.role === "BOSS" || !currentDay ? undefined : day?.id}
      checkoutLocked={!currentDay || !!handback}
      handbackReference={handback?.referenceNo}
      products={catalogue}
      fieldSale={fieldSale}
      paybill={{ number: settings.paybillNumber, account: settings.paybillAccount }}
      canApprove={session.role === "BOSS"}
      discountMinimumKg={settings.discountMinimumKg}
      restored={restored}
      restoreFailed={typeof discount === "string" && !restored}
    />
  </main>;
}
