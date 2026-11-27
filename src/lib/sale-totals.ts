export function saleNetMinor(sale: { totalAmount: number; payment: { amountMinor: number } | null }) {
  return sale.payment?.amountMinor ?? sale.totalAmount * 100;
}
