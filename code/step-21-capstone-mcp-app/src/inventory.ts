export type StockStatus = "out_of_stock" | "low_stock" | "healthy";

export function computeStockStatus(stockQty: number, reorderPoint: number): StockStatus {
  if (stockQty <= 0) return "out_of_stock";
  if (stockQty <= reorderPoint) return "low_stock";
  return "healthy";
}

export function calculateReorderQty(
  stockQty: number,
  reorderPoint: number,
  leadTimeDays = 7,
  avgDailyUsage = 2,
): number {
  const target = reorderPoint + leadTimeDays * avgDailyUsage;
  return Math.max(0, target - stockQty);
}

export const PO_CONFIRMATION_THRESHOLD_CENTS = 50_000;
