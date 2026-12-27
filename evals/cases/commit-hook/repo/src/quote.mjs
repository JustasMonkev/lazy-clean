import { percentOf } from './money.mjs';

const DEPOSIT_PERCENT = 30;
const DEPOSIT_FREE_BELOW = 10000;

export function lineTotal(line) {
  return Math.round(line.quantity * line.unitCents);
}

function vatOf(lines, discountPercent) {
  return lines.reduce((sum, line) => {
    const net = lineTotal(line);
    return sum + percentOf(net - percentOf(net, discountPercent), line.vatPercent);
  }, 0);
}

export function depositFor(totalCents) {
  if (totalCents < DEPOSIT_FREE_BELOW) return 0;
  return percentOf(totalCents, DEPOSIT_PERCENT);
}

export function buildQuote(job) {
  const subtotal = job.lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const discount = percentOf(subtotal, job.discountPercent);
  const vat = vatOf(job.lines, job.discountPercent);
  const total = subtotal - discount + vat;
  const deposit = depositFor(total);
  return {
    number: job.number,
    customer: job.customer,
    lines: job.lines.map(line => ({ ...line, totalCents: lineTotal(line) })),
    subtotal,
    discount,
    vat,
    total,
    deposit,
    balance: total - deposit,
  };
}
