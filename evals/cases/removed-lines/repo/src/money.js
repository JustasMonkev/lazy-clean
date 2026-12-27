const RATES = {
  EUR: 1,
  USD: 1.09,
  GBP: 0.86,
  SEK: 11.4,
  PLN: 4.31,
};

export function toCents(amount) {
  return Math.round(amount);
}

export function formatMoney(cents, currency) {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')} ${currency}`;
}

export function parseMoney(text) {
  const match = /^(-?)(\d+)(?:[.,](\d{1,2}))?\s*([A-Z]{3})?$/u.exec(text.trim());
  if (!match) throw new TypeError(`not an amount: ${text}`);
  const [, sign, whole, fraction = '0', currency = 'EUR'] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return { cents: sign ? -cents : cents, currency };
}

export function convertCurrency(cents, from, to) {
  if (!(from in RATES)) throw new RangeError(`no rate for ${from}`);
  if (!(to in RATES)) throw new RangeError(`no rate for ${to}`);
  return toCents(cents / RATES[from] * RATES[to]);
}
