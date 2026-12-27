import { formatMoney } from '../money.js';

function quoteCell(value) {
  const text = String(value);
  return /[",\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function fill(text, width) {
  return text.length >= width ? text : text + ' '.repeat(width - text.length);
}

export default function ledger(invoices, { currency }) {
  const blocks = invoices.map(invoice => {
    const parts = [
      ...invoice.lines.map(line => [`${line.day} ${quoteCell(line.task)}`, line.cents]),
      ...invoice.adjustments.map(({ label, cents }) => [label, cents]),
      ['Total', invoice.totalCents],
    ];
    const width = Math.max(...parts.map(([label]) => label.length));
    return [
      `${invoice.number} ${quoteCell(invoice.client)} ${invoice.iban}`,
      ...parts.map(([label, cents]) => `  ${fill(label, width)}  ${formatMoney(cents, currency)}`),
    ].join('\n');
  });
  return `${blocks.join('\n\n')}\n`;
}
