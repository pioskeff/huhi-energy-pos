import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The demo seed is available only outside production. Use staff:provision for live accounts.");
  }
  const bossEmail = process.env.DEMO_BOSS_EMAIL ?? "boss@huhi.local";
  const workerEmail = process.env.DEMO_WORKER_EMAIL ?? "worker@huhi.local";
  const bossPass = await hash(process.env.DEMO_BOSS_PASSWORD ?? "BossDemo2026!", 12);
  const workerPass = await hash(process.env.DEMO_WORKER_PASSWORD ?? "WorkerDemo2026!", 12);
  const boss = await prisma.user.upsert({
    where: { phone: "254700000001" },
    update: { email: bossEmail, passwordHash: bossPass, isActive: true },
    create: { name: "HUHI Owner", email: bossEmail, phone: "254700000001", passwordHash: bossPass, role: "BOSS" },
  });
  const worker = await prisma.user.upsert({
    where: { phone: "254700000002" },
    update: { email: workerEmail, passwordHash: workerPass, isActive: true },
    create: { name: "Demo Attendant", email: workerEmail, phone: "254700000002", passwordHash: workerPass, role: "WORKER" },
  });

  const catalog = [
    { name: "SEA Gas", colorHex: "#1296C8", sizes: [{ sizeKg: 6, refillPrice: 950, outrightPrice: 3200, fullQty: 24, emptyQty: 11 }, { sizeKg: 13, refillPrice: 2100, outrightPrice: 6500, fullQty: 18, emptyQty: 8 }] },
    { name: "PRO Gas", colorHex: "#F28C28", sizes: [{ sizeKg: 6, refillPrice: 900, outrightPrice: 3100, fullQty: 21, emptyQty: 9 }, { sizeKg: 13, refillPrice: 2050, outrightPrice: 6400, fullQty: 16, emptyQty: 7 }] },
  ];
  for (const item of catalog) {
    const brand = await prisma.gasBrand.upsert({ where: { name: item.name }, update: { colorHex: item.colorHex, isActive: true }, create: { name: item.name, colorHex: item.colorHex } });
    for (const sku of item.sizes) {
      await prisma.gasProduct.upsert({
        where: { brandId_sizeKg: { brandId: brand.id, sizeKg: sku.sizeKg } },
        update: {},
        create: {
          brandId: brand.id, ...sku, refillCostMinor: sku.refillPrice * 70,
          outrightCostMinor: sku.outrightPrice * 70,
        },
      });
    }
    await prisma.gasProduct.upsert({
      where: { brandId_sizeKg: { brandId: brand.id, sizeKg: 50 } },
      update: {},
      create: { brandId: brand.id, sizeKg: 50, refillPrice: 0, outrightPrice: 0 },
    });
  }

  const clients = [
    { name: "Mama Njeri Retail", phone: "254712345678", location: "Kilimani", clientType: "RETAIL" },
    { name: "James Mwangi", phone: "254723456789", location: "Lavington", clientType: "HOUSEHOLD" },
    { name: "Amina Hassan", phone: "254734567890", location: "Westlands", clientType: "HOUSEHOLD" },
  ];
  const clientRecords = [];
  for (const client of clients) clientRecords.push(await prisma.client.upsert({ where: { phone: client.phone }, update: {}, create: client }));

  // A small deterministic, repeat-safe history makes the dashboard and reports useful on first launch.
  const products = await prisma.gasProduct.findMany({ where: { sizeKg: { in: [6, 13] } }, include: { brand: true }, orderBy: [{ brand: { name: "asc" } }, { sizeKg: "asc" }] });
  const now = new Date();
  let createdSales = 0;
  for (let monthOffset = 12; monthOffset >= 1; monthOffset -= 1) {
    const month = new Date(now.getFullYear(), now.getMonth() - monthOffset, 1);
    for (let saleOffset = 0; saleOffset < 2; saleOffset += 1) {
      const day = saleOffset === 0 ? 8 : 21;
      const date = new Date(month.getFullYear(), month.getMonth(), day, 10 + saleOffset * 3);
      const dateKey = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(day).padStart(2, "0")}`;
      const receiptNo = `HUHI-${dateKey}-${String(1 + saleOffset).padStart(4, "0")}`;
      if (await prisma.sale.findUnique({ where: { receiptNo } })) continue;
      const product = products[(month.getMonth() + saleOffset) % products.length];
      const quantity = 1 + ((month.getMonth() + saleOffset) % 2);
      const itemType = saleOffset === 0 ? "REFILL_SWAP" : "OUTRIGHT_PURCHASE";
      const unitPrice = itemType === "REFILL_SWAP" ? product.refillPrice : product.outrightPrice;
      const client = clientRecords[(month.getMonth() + saleOffset) % clientRecords.length];
      await prisma.sale.create({
        data: {
          receiptNo, clientId: client.id, workerId: worker.id, totalAmount: unitPrice * quantity,
          paymentMethod: saleOffset === 0 ? "MPESA_STK" : "CASH", status: "COMPLETED",
          createdAt: date, completedAt: date,
          items: { create: { productId: product.id, itemType, quantity, unitPrice, subtotal: unitPrice * quantity } },
        },
      });
      await prisma.stockMovement.create({
        data: {
          productId: product.id, userId: worker.id,
          type: itemType === "REFILL_SWAP" ? "SALE_REFILL" : "SALE_OUTRIGHT",
          fullDelta: -quantity, emptyDelta: itemType === "REFILL_SWAP" ? quantity : 0,
          referenceNo: receiptNo, notes: "Seeded historical sample", createdAt: date,
        },
      });
      createdSales += 1;
    }
  }

  console.info(`Seeded ${boss.email}, ${worker.email}, 2 brands, 6 SKUs, 3 clients and ${createdSales} historical sales.`);
  console.info("Demo passwords: BossDemo2026! and WorkerDemo2026! (change before sharing this environment).");
}

main().finally(async () => prisma.$disconnect());
