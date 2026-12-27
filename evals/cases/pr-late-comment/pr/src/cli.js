import { readFileSync } from 'node:fs';
import { importProducts } from './import/import-products.js';
import { formatCents, toCents } from './money.js';
import { search } from './search.js';
import { openStore, writeStore } from './store.js';

const USAGE = `Usage:
  catalog list
  catalog search <text>
  catalog price <sku> <price>
  catalog import <file>`;

const formatRow = ({ sku, name, priceCents, stock }) => [
  sku.padEnd(8),
  name.padEnd(20),
  formatCents(priceCents).padStart(5),
  String(stock).padStart(7),
].join('');

const formatRows = products => products.map(formatRow).join('\n') || 'No products';

const commands = {
  list: store => formatRows(store.all()),
  search: (store, ...query) => formatRows(search(store.all(), query.join(' '))),
  price(store, sku, price = '') {
    if (!store.get(sku)) throw new RangeError(`No product ${sku}`);
    const { priceCents } = store.save({ sku, priceCents: toCents(price) });
    return `${sku} is now ${formatCents(priceCents)}`;
  },
  import(store, source) {
    if (!source) throw new RangeError('import needs a file');
    const { created, updated, errors } = importProducts(store, readFileSync(source, 'utf8'));
    return [`${created} new, ${updated} updated, ${errors.length} skipped`, ...errors].join('\n');
  },
};

const WRITES = new Set(['price', 'import']);

export function run([name, ...args], file, { out, err }) {
  if (!Object.hasOwn(commands, name ?? '')) {
    err(USAGE);
    return 2;
  }
  const store = openStore(file);
  try {
    const text = commands[name](store, ...args);
    if (WRITES.has(name)) writeStore(file, store);
    out(text);
    return 0;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    err(error.message);
    return 1;
  }
}
