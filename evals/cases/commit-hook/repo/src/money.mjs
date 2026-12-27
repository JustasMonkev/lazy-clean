export function percentOf(cents, percent) {
  return Math.round((cents * percent) / 100);
}

export function toCents(euros) {
  const cents = Math.round(Number(euros) * 100);
  if (!Number.isFinite(cents)) throw new TypeError(`not an amount: ${euros}`);
  return cents;
}

export function formatEuros(cents) {
  const sign = cents < 0 ? '-' : '';
  const whole = Math.floor(Math.abs(cents) / 100);
  const rest = String(Math.abs(cents) % 100).padStart(2, '0');
  return `${sign}${whole.toLocaleString('en-IE')}.${rest}`;
}

export function plainEuros(cents) {
  return (cents / 100).toFixed(2);
}
