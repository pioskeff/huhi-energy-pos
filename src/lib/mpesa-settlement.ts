import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export async function applyStkResult(input: {
  checkoutRequestId: string;
  resultCode: number;
  resultDesc: string;
  receiptNo?: string;
  raw?: unknown;
}) {
  try {
    return await db.$transaction(async tx => {
      const log = await tx.mpesaLog.findUnique({
        where: { checkoutRequestId: input.checkoutRequestId },
        include: { sale: { include: { items: true } } },
      });
      if (!log) return { found: false, status: "UNKNOWN" as const };
      if (log.sale.status === "COMPLETED") {
        if (!log.mpesaReceiptNo && input.resultCode === 0 && input.receiptNo) {
          await tx.mpesaLog.update({ where: { id: log.id }, data: { mpesaReceiptNo: input.receiptNo, resultCode: 0, resultDesc: input.resultDesc, ...(input.raw ? { rawCallback: input.raw as Prisma.InputJsonValue } : {}) } });
        }
        return { found: true, status: "COMPLETED" as const };
      }

      if (input.resultCode !== 0) {
        if (log.sale.status === "PENDING_STK") {
          await tx.sale.update({ where: { id: log.sale.id }, data: { status: "FAILED" } });
          const pending = new Map<string, number>();
          for (const item of log.sale.items) pending.set(item.productId, (pending.get(item.productId) ?? 0) + item.quantity);
          for (const [productId, quantity] of pending) await tx.gasProduct.updateMany({ where: { id: productId, reservedQty: { gte: quantity } }, data: { reservedQty: { decrement: quantity } } });
        }
        await tx.mpesaLog.update({ where: { id: log.id }, data: { resultCode: input.resultCode, resultDesc: input.resultDesc, ...(input.raw ? { rawCallback: input.raw as Prisma.InputJsonValue } : {}) } });
        return { found: true, status: log.sale.status === "CANCELLED" ? "CANCELLED" as const : "FAILED" as const };
      }

      // A successful Safaricom result wins a race with a local cancel: the funds have already moved.
      const byProduct = new Map<string, { quantity: number; refillQuantity: number }>();
      for (const item of log.sale.items) {
        const current = byProduct.get(item.productId) ?? { quantity: 0, refillQuantity: 0 };
        current.quantity += item.quantity;
        if (item.itemType === "REFILL_SWAP") current.refillQuantity += item.quantity;
        byProduct.set(item.productId, current);
      }
      if (log.sale.status === "FAILED" || log.sale.status === "CANCELLED") {
        // A previous timeout/cancel released this order's reservation. Reclaim it if stock is still available.
        for (const [productId, totals] of byProduct) {
          const product = await tx.gasProduct.findUnique({ where: { id: productId }, select: { fullQty: true, reservedQty: true } });
          if (!product || product.fullQty - product.reservedQty < totals.quantity) throw new Error("INSUFFICIENT_STOCK_AFTER_PAYMENT");
          const reclaimed = await tx.gasProduct.updateMany({
            where: { id: productId, fullQty: product.fullQty, reservedQty: product.reservedQty },
            data: { reservedQty: { increment: totals.quantity } },
          });
          if (reclaimed.count !== 1) throw new Error("INSUFFICIENT_STOCK_AFTER_PAYMENT");
        }
      }
      const claimed = await tx.sale.updateMany({
        where: { id: log.sale.id, status: { in: ["PENDING_STK", "FAILED", "CANCELLED"] } },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
      if (claimed.count !== 1) {
        const current = await tx.sale.findUnique({ where: { id: log.sale.id }, select: { status: true } });
        if (current?.status === "COMPLETED") return { found: true, status: "COMPLETED" as const };
        return { found: true, status: current?.status ?? "UNKNOWN" as const };
      }
      for (const [productId, totals] of byProduct) {
        const updated = await tx.gasProduct.updateMany({ where: { id: productId, fullQty: { gte: totals.quantity }, reservedQty: { gte: totals.quantity } }, data: { fullQty: { decrement: totals.quantity }, reservedQty: { decrement: totals.quantity } } });
        if (updated.count !== 1) throw new Error("INSUFFICIENT_STOCK_AFTER_PAYMENT");
        if (totals.refillQuantity) await tx.gasProduct.update({ where: { id: productId }, data: { emptyQty: { increment: totals.refillQuantity } } });
        const itemType = totals.refillQuantity === totals.quantity ? "SALE_REFILL" : totals.refillQuantity === 0 ? "SALE_OUTRIGHT" : "SALE_REFILL";
        await tx.stockMovement.create({ data: { productId, userId: log.sale.workerId, type: itemType, fullDelta: -totals.quantity, emptyDelta: totals.refillQuantity, referenceNo: log.sale.receiptNo } });
      }
      await tx.mpesaLog.update({ where: { id: log.id }, data: { resultCode: 0, resultDesc: input.resultDesc, ...(input.receiptNo ? { mpesaReceiptNo: input.receiptNo } : {}), ...(input.raw ? { rawCallback: input.raw as Prisma.InputJsonValue } : {}) } });
      return { found: true, status: "COMPLETED" as const };
    });
  } catch (error) {
    if (error instanceof Error && error.message === "INSUFFICIENT_STOCK_AFTER_PAYMENT") {
      await db.$transaction(async tx => {
        const log = await tx.mpesaLog.findUnique({ where: { checkoutRequestId: input.checkoutRequestId } });
        if (!log) return;
        const sale = await tx.sale.findUnique({ where: { id: log.saleId }, include: { items: true } });
        if (sale && sale.status !== "COMPLETED") {
          if (sale.status === "PENDING_STK") {
            const reserved = new Map<string, number>();
            for (const item of sale.items) reserved.set(item.productId, (reserved.get(item.productId) ?? 0) + item.quantity);
            for (const [productId, quantity] of reserved) await tx.gasProduct.updateMany({ where: { id: productId, reservedQty: { gte: quantity } }, data: { reservedQty: { decrement: quantity } } });
          }
          await tx.sale.update({ where: { id: sale.id }, data: { status: "FAILED", cancelReason: "Payment was confirmed but stock needs owner reconciliation." } });
        }
        await tx.mpesaLog.update({ where: { id: log.id }, data: { resultCode: input.resultCode, resultDesc: "Payment confirmed; inventory reconciliation required.", ...(input.receiptNo ? { mpesaReceiptNo: input.receiptNo } : {}), ...(input.raw ? { rawCallback: input.raw as Prisma.InputJsonValue } : {}) } });
      });
      return { found: true, status: "FAILED" as const, reconciliationRequired: true };
    }
    throw error;
  }
}
