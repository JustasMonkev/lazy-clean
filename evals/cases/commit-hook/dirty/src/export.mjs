import { percentOf, plainEuros } from './money.mjs';

const HEADER = ['quote', 'text', 'quantity', 'unit', 'total', 'vat'];
const SUMMARY_HEADER = ['quote', 'vat rate', 'net', 'vat amount'];

function cell(value) {
  const text = String(value);
  return /[",\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function row(values) {
  return values.map(cell).join(',');
}

function vatByRate(quote) {
  const rates = new Map();
  for (const line of quote.lines) {
    const seen = rates.get(line.vatPercent) ?? { net: 0, vat: 0 };
    seen.net += line.totalCents;
    seen.vat += percentOf(line.totalCents, line.vatPercent);
    rates.set(line.vatPercent, seen);
  }
  return [...rates].sort(([left], [right]) => left - right);
}

export function toCsv(quote) {
  const summary = vatByRate(quote);
  const lines = quote.lines.map(line => row([
    quote.number,
    line.text,
    line.quantity,
    plainEuros(line.unitCents),
    plainEuros(line.totalCents),
    `${line.vatPercent}%`,
  ]));
  return `${[row(HEADER), ...lines].join('\n')}\n`;
}
