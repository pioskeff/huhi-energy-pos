import { db } from "@/lib/db";

export function saleNetMinor(sale: { totalAmount: number; payment: { amountMinor: number } | null }) {
  return sale.payment?.amountMinor ?? sale.totalAmount * 100;
}

export async function completedSalesTotals() {
  const [row] = await db.$queryRaw<{ revenueMinor: bigint; completedSales: bigint }[]>`
    SELECT COALESCE(SUM(COALESCE(p.amountMinor, s.totalAmount * 100)), 0) AS revenueMinor,
           COUNT(*) AS completedSales
    FROM Sale s LEFT JOIN SalePayment p ON p.saleId = s.id
    WHERE s.status = 'COMPLETED'
  `;
  return { revenueMinor: Number(row.revenueMinor), completedSales: Number(row.completedSales) };
}
