export function toCents(text) {
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new RangeError(`"${text}" is not a price`);
  return Math.round(Number(text) * 100);
}

export const formatCents = cents => (cents / 100).toFixed(2);
