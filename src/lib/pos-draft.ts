import { z } from "zod";

const cartSchema = z.array(z.object({
  productId: z.string().min(1).max(100),
  itemType: z.enum(["REFILL_SWAP", "OUTRIGHT_PURCHASE"]),
  quantity: z.number().int().positive().max(99),
})).max(50);

export type DraftCart = z.infer<typeof cartSchema>;
const checkoutId = z.uuid();

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function readCart(accountId: string): DraftCart {
  const stored = read(`huhi:pos:cart:v1:${accountId}`);
  try {
    const parsed = cartSchema.safeParse(stored ? JSON.parse(stored) : []);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function saveCart(accountId: string, lines: DraftCart) {
  write(`huhi:pos:cart:v1:${accountId}`, lines.length ? JSON.stringify(lines) : null);
}

export function readCheckoutId(accountId: string) {
  const parsed = checkoutId.safeParse(read(`huhi:pos:checkout:v1:${accountId}`));
  return parsed.success ? parsed.data : null;
}

export function saveCheckoutId(accountId: string, requestId: string) {
  return write(`huhi:pos:checkout:v1:${accountId}`, requestId);
}

export function clearCheckoutId(accountId: string, requestId: string) {
  if (readCheckoutId(accountId) === requestId) write(`huhi:pos:checkout:v1:${accountId}`, null);
}
