export default function minimum(invoice, { config }) {
  const cents = config.minimumCents - invoice.totalCents;
  if (cents <= 0) return invoice;
  return {
    ...invoice,
    adjustments: [...invoice.adjustments, { label: 'Minimum fee', cents }],
    totalCents: config.minimumCents,
  };
}
