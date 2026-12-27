import { toCents } from '../money.js';

export default function vat(invoice, { config }) {
  const cents = toCents(invoice.totalCents * config.vatRate);
  return {
    ...invoice,
    adjustments: [...invoice.adjustments, { label: `VAT ${Math.round(config.vatRate * 100)}%`, cents }],
    totalCents: invoice.totalCents + cents,
  };
}
