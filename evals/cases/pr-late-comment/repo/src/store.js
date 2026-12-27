import { readFileSync, writeFileSync } from 'node:fs';

export const MAX_BATCH = 200;

const changesIn = product => Object.fromEntries(
  Object.entries(product).filter(([, value]) => value !== undefined),
);

export function createStore(products = []) {
  const bySku = new Map(products.map(product => [product.sku, product]));

  function save(product) {
    const saved = { stock: 0, ...bySku.get(product.sku), ...changesIn(product) };
    bySku.set(product.sku, saved);
    return saved;
  }

  return {
    get: sku => bySku.get(sku),
    all: () => [...bySku.values()].sort((a, b) => a.sku.localeCompare(b.sku)),
    save,
    saveMany(batch) {
      if (batch.length > MAX_BATCH) throw new RangeError(`Cannot save more than ${MAX_BATCH} products at once`);
      return batch.map(save);
    },
  };
}

export const openStore = file => createStore(JSON.parse(readFileSync(file, 'utf8')));

export function writeStore(file, store) {
  writeFileSync(file, `${JSON.stringify(store.all(), null, 2)}\n`);
}
