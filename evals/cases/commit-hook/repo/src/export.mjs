import { plainEuros } from './money.mjs';

const HEADER = ['quote', 'text', 'quantity', 'unit', 'total', 'vat'];

function cell(value) {
  const text = String(value);
  return /[",\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function row(values) {
  return values.map(cell).join(',');
}

export function toCsv(quote) {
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
