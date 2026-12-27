export function pickItems(items, skus) {
  const bySku = new Map(items.map(item => [item.sku, item]));
  return skus.map(sku => {
    const item = bySku.get(sku);
    if (!item) throw new Error(`Unknown SKU ${sku}`);
    return item;
  });
}

export function mergeItems(items, incoming) {
  const merged = new Map(items.map(item => [item.sku, item]));
  for (const item of incoming) {
    if (!item.sku) throw new Error('A row has no SKU');
    merged.set(item.sku, { ...merged.get(item.sku), ...item });
  }
  return [...merged.values()];
}

export function lowStock(items) {
  return items
    .filter(item => item.minimum !== undefined && item.count < item.minimum)
    .sort((left, right) => (left.count - left.minimum) - (right.count - right.minimum));
}
