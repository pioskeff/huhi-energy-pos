import { Prisma, PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

export async function writeTransaction<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { timeout: number },
): Promise<T> {
  // Retry only transactions PostgreSQL confirms it aborted for a write conflict.
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(operation, {
        ...options,
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (attempt >= 3 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") {
        throw error;
      }
    }
  }
}
