import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PrintButton } from "@/components/print-button";
import { getActiveSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatMinor } from "@/lib/money";
import { saleVisibility } from "@/lib/sale-history";
import { saleNetMinor } from "@/lib/sale-totals";

const snapshotSchema = z.object({
  businessName: z.string(),
  receiptContact: z.string(),
  receiptAddress: z.string(),
  clientName: z.string(),
  items: z.array(z.object({
    brandName: z.string(),
    sizeKg: z.number(),
    itemType: z.string(),
    quantity: z.number(),
    unitPrice: z.number(),
    subtotal: z.number(),
    discountMinor: z.number().int().nonnegative().default(0),
  })),
});

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getActiveSession();
  if (!session) redirect("/login");
  const { id } = await params;
  const sale = await db.sale.findFirst({
    where: { id, status: "COMPLETED", ...saleVisibility(session) },
    include: { payment: true, client: true, items: { include: { product: { include: { brand: true } } } }, mpesaLog: { select: { mpesaReceiptNo: true } } },
  });
  if (!sale) notFound();
  const snapshot = snapshotSchema.safeParse(sale.payment?.receiptSnapshot);
  const details = snapshot.success ? snapshot.data : {
    businessName: "HUHI Energy", receiptContact: "", receiptAddress: "", clientName: sale.client.name,
    items: sale.items.map(item => ({
      brandName: item.product.brand.name, sizeKg: item.product.sizeKg,
      itemType: item.itemType, quantity: item.quantity, unitPrice: item.unitPrice, subtotal: item.subtotal,
      discountMinor: item.discountMinor,
    })),
  };
  const paymentLabel = {
    CASH: "Cash", MPESA_PAYBILL: "M-Pesa Paybill", MPESA_STK: "M-Pesa (legacy STK)", CREDIT: "Credit",
  }[sale.paymentMethod];
  const reference = sale.payment?.referenceCode ?? sale.mpesaLog?.mpesaReceiptNo;
  const payableMinor = saleNetMinor(sale);
  const discountMinor = details.items.reduce((sum, item) => sum + item.discountMinor, 0);
  return (
    <main className="receipt-page">
      <div className="receipt-tools">
        <Link className="secondary" href={session.role === "BOSS" ? "/dashboard/payments" : session.role === "MANAGER" ? "/sales" : "/pos"}>Back to workspace</Link>
        <PrintButton />
      </div>
      <article className="card receipt-paper">
        <header className="receipt-paper-header">
          <Image src="/brand/huhi-emblem.png" width={62} height={62} alt="" priority />
          <div><strong>{details.businessName}</strong>{details.receiptAddress && <p>{details.receiptAddress}</p>}{details.receiptContact && <p>{details.receiptContact}</p>}</div>
        </header>
        <div className="receipt-paper-meta">
          <div><h1>Sales receipt</h1><p>{sale.receiptNo}</p></div>
          <div>
            <strong>{details.clientName}</strong>
            <p>{(sale.completedAt ?? sale.createdAt).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}</p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Product</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead>
            <tbody>{details.items.map((item, index) => (
              <tr key={index}>
                <td>{item.brandName} {item.sizeKg} kg<small>{item.itemType === "REFILL_SWAP" ? "Refill swap" : "Outright purchase"}</small></td>
                <td>{item.quantity}</td><td>{formatMinor(item.unitPrice * 100)}</td><td>{formatMinor(item.subtotal * 100 - item.discountMinor)}
                  {item.discountMinor > 0 && <small>Discount {formatMinor(item.discountMinor)}</small>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {discountMinor > 0 && <div className="receipt-discount-summary">
          <p>Subtotal <strong>{formatMinor(payableMinor + discountMinor)}</strong></p>
          <p>Owner discount <strong>−{formatMinor(discountMinor)}</strong></p>
        </div>}
        <div className="receipt-paper-total"><span>Total</span><strong>{formatMinor(payableMinor)}</strong></div>
        <footer>
          <p>{paymentLabel}{reference ? ` · ${reference}` : ""}</p>
          {sale.payment?.source === "CUSTOMER" && !sale.payment.reconciledAt && <p>Pending business reconciliation</p>}
          {sale.payment && sale.paymentMethod === "CASH" && <p>Received {formatMinor(sale.payment.receivedMinor)} · Change {formatMinor(sale.payment.changeMinor)}</p>}
        </footer>
      </article>
    </main>
  );
}
