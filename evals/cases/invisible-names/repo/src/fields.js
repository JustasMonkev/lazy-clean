import { ValidationError } from './errors.js';

const MAX_NAME = 60;
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

export const readerLength = text => [...graphemes.segment(text)].length;

export function parseName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new ValidationError('name_required', 'name');
  if (readerLength(name) > MAX_NAME) throw new ValidationError('name_too_long', 'name');
  return name;
}

export function parseEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError('email_invalid', 'email');
  return email;
}
