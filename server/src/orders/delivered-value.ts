export interface OrderLine {
  productId: string;
  quantity: number;
  total?: number;
}

export interface DeliveredLine {
  productId: string;
  deliveredQty: number;
}

/**
 * What the outlet owes for a Partial_Delivery: each order line pro rata to the
 * quantity the dispatch recorded as delivered. Short and damaged quantities go
 * back through a return worth 0, so they are never billed. Without delivery
 * details the whole order counts. The invoice and the credit check (before the
 * invoice exists) both use this, so they always agree on the amount.
 */
export function partialDeliveryValue(grandTotal: number, items?: OrderLine[], delivered?: DeliveredLine[]): number {
  if (!delivered?.length || !items?.length) return grandTotal || 0;
  const value = items.reduce((sum, item, i) => {
    // Dispatch writes one deliveredItems entry per order line, in order.
    const line = delivered[i]?.productId === item.productId ? delivered[i] : delivered.find((d) => d.productId === item.productId);
    const qty = line ? Math.min(line.deliveredQty, item.quantity) : item.quantity;
    return sum + (item.quantity > 0 ? ((item.total || 0) * qty) / item.quantity : 0);
  }, 0);
  return parseFloat(value.toFixed(2));
}
