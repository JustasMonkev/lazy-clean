import { createHmac, timingSafeEqual } from 'node:crypto';

export function sign(body, secret) {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

export function verify(body, signature, secret) {
  const expected = Buffer.from(sign(body, secret));
  const actual = Buffer.from(String(signature ?? ''));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
