import { readFileSync } from 'node:fs';
import { toCents } from './money.mjs';

const VAT_RATES = [0, 9, 13.5, 23];

function readLine(line, index) {
  const where = `line ${index + 1}`;
  if (!line.text) throw new TypeError(`${where}: text is missing`);
  if (!(line.quantity > 0)) throw new TypeError(`${where}: quantity must be above zero`);
  const vatPercent = line.vat ?? 23;
  if (!VAT_RATES.includes(vatPercent)) throw new TypeError(`${where}: unknown VAT rate ${vatPercent}`);
  return { text: line.text, quantity: line.quantity, unitCents: toCents(line.unit), vatPercent };
}

export function parseJob(raw) {
  if (!raw.number) throw new TypeError('number is missing');
  if (!raw.lines?.length) throw new TypeError('a job needs at least one line');
  return {
    number: raw.number,
    customer: raw.customer ?? 'Walk-in',
    discountPercent: raw.discount ?? 0,
    lines: raw.lines.map(readLine),
  };
}

export function readJob(path) {
  return parseJob(JSON.parse(readFileSync(path, 'utf8')));
}
