import { formatMoney } from '../money.js';

function pad(text, width) {
  return text.length >= width ? text : text + ' '.repeat(width - text.length);
}

function compactRow(invoice, currency) {
  return `${invoice.number}: ${formatMoney(invoice.totalCents, currency)}`;
}

export default function table(invoices, { currency, compact = false }) {
  if (compact) {
    return `${invoices.map(invoice => compactRow(invoice, currency)).join('\n')}\n`;
  }
  const rows = invoices.map(invoice => [invoice.number, invoice.client, formatMoney(invoice.totalCents, currency)]);
  const widths = [0, 1, 2].map(column => Math.max(0, ...rows.map(row => row[column].length)));
  return rows.map(row => `${row.map((cell, column) => pad(cell, widths[column])).join('  ').trimEnd()}\n`).join('');
}
