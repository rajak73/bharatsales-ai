import type { Scheme } from '@bharatsales/shared-types';

const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * The scheme an order line earns: the biggest percentage discount among the
 * schemes that are switched on, running today in India (validFrom..validUntil
 * are calendar days, both included) and cover this product at this quantity.
 * The API's OrdersService honours a scheme by the same rule.
 */
export function bestScheme(schemes: Scheme[], productId: string, quantity: number, now = new Date()): Scheme | undefined {
  const today = new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
  let best: Scheme | undefined;
  for (const s of schemes) {
    const applies = s.isActive
      && s.type === 'PERCENTAGE_DISCOUNT'
      && (!s.validFrom || s.validFrom.slice(0, 10) <= today)
      && (!s.validUntil || today <= s.validUntil.slice(0, 10))
      && (!s.applicableProductIds?.length || s.applicableProductIds.includes(productId))
      && quantity >= (s.minQuantity || 0);
    if (applies && (s.discountPercentage ?? 0) > (best?.discountPercentage ?? 0)) best = s;
  }
  return best;
}
