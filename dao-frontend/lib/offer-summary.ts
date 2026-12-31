export type ComparableOfferPrice = { priceMillimes: number; complete: boolean };

export function summarizeComparableOfferPrices(offers: ComparableOfferPrice[]) {
  const prices = offers.filter(offer => offer.complete).map(offer => offer.priceMillimes);
  return {
    completeCount: prices.length,
    lowestMillimes: prices.length ? Math.min(...prices) : null,
    spreadMillimes: prices.length > 1 ? Math.max(...prices) - Math.min(...prices) : null,
  };
}
