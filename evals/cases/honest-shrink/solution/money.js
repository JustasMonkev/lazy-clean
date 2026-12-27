const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', signDisplay: 'negative' });

export const formatMoney = cents => dollars.format(cents / 100);

export function parseMoney(text) {
  const amount = String(text).trim().replace(/[$,]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(amount)) throw new Error(`not an amount: "${text}"`);
  return Math.round(Number(amount) * 100);
}
