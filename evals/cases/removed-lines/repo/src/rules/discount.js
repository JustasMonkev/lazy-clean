import { toCents } from '../money.js';

export default function discount(invoice, { client }) {
  if (!client.discount) return invoice;
  const cents = -toCents(invoice.totalCents * client.discount);
  return {
    ...invoice,
    adjustments: [...invoice.adjustments, { label: `Discount ${Math.round(client.discount * 100)}%`, cents }],
    totalCents: invoice.totalCents + cents,
  };
}
