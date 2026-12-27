import { toCents } from '../money.js';
import { parseCsv } from './csv.js';

const COLUMNS = ['sku', 'name', 'price', 'stock'];
const CHUNK = 200;

function toCount(text) {
  if (!/^\d+$/.test(text)) throw new RangeError(`"${text}" is not a stock count`);
  return Number(text);
}

function toProduct(values, known) {
  const sku = values.sku.trim();
  if (!sku) throw new RangeError('sku is missing');
  const name = values.name.trim() || undefined;
  const price = values.price.trim();
  const stock = values.stock.trim();
  if (!known(sku) && !(name && price)) throw new RangeError(`new product ${sku} needs a name and a price`);
  return {
    sku,
    name,
    priceCents: price ? toCents(price) : undefined,
    stock: stock ? toCount(stock) : undefined,
  };
}

export function importProducts(store, text) {
  const { header, rows } = parseCsv(text);
  const missing = COLUMNS.filter(column => !header.includes(column));
  if (missing.length) throw new RangeError(`Missing column: ${missing.join(', ')}`);

  const products = new Map();
  const errors = [];
  for (const { line, values } of rows) {
    try {
      const product = toProduct(values, store.get);
      products.set(product.sku, product);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      errors.push(`Line ${line}: ${error.message}`);
    }
  }

  const batch = [...products.values()];
  const created = batch.filter(({ sku }) => !store.get(sku)).length;
  for (let start = 0; start < batch.length; start += CHUNK) {
    store.saveMany(batch.slice(start, start + CHUNK));
  }
  return { created, updated: batch.length - created, errors };
}
