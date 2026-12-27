import { formatEuros } from './money.mjs';

const WIDTH = 46;

function amountRow(label, cents) {
  const amount = formatEuros(cents);
  return `${label.padEnd(WIDTH - amount.length)}${amount}`;
}

export function toText(quote) {
  const rule = '-'.repeat(WIDTH);
  const rows = [
    `Quote ${quote.number} for ${quote.customer}`,
    rule,
    ...quote.lines.map(line => amountRow(`${line.quantity} x ${line.text}`, line.totalCents)),
    rule,
    amountRow('Subtotal', quote.subtotal),
  ];
  if (quote.discount) rows.push(amountRow('Discount', -quote.discount));
  rows.push(amountRow('VAT', quote.vat), amountRow('Total', quote.total));
  if (quote.deposit) rows.push(rule, amountRow('Deposit to book', quote.deposit), amountRow('Due on the day', quote.balance));
  return `${rows.join('\n')}\n`;
}
