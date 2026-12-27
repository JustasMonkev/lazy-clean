import { padZero } from './util.js';

export function formatMoney(cents) {
  const absolute = Math.abs(cents);
  const digits = String(Math.floor(absolute / 100));
  let grouped = '';
  for (let index = 0; index < digits.length; index += 1) {
    if (index > 0 && (digits.length - index) % 3 === 0) grouped += ',';
    grouped += digits[index];
  }
  return `${cents < 0 ? '-' : ''}$${grouped}.${padZero(absolute % 100)}`;
}

export function parseMoney(text) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(text).trim().replace(/[$,]/g, ''));
  if (!match) throw new Error(`not an amount: "${text}"`);
  const [, sign, units, decimals = ''] = match;
  const cents = Number(units) * 100 + Number(decimals.padEnd(2, '0'));
  return sign ? -cents : cents;
}
