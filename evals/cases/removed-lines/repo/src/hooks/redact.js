export function maskIban(invoice) {
  const { iban } = invoice;
  return { ...invoice, iban: `${iban.slice(0, 4)}${'*'.repeat(iban.length - 8)}${iban.slice(-4)}` };
}
