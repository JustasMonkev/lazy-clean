import { parseCsv } from './csv.js';
import { ValidationError } from './errors.js';
import { readerLength } from './fields.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function rowProblem(store, { email, name }) {
  if (!EMAIL.test(email)) return 'email_invalid';
  if (name === '') return 'name_required';
  if (readerLength(name) > 60) return 'name_too_long';
  if (store.hasEmail(email)) return 'email_taken';
  return null;
}

export function importMembers(store, text) {
  const [header, ...rows] = parseCsv(text);
  const columns = (header?.cells ?? []).map(cell => cell.trim().toLowerCase());
  const emailAt = columns.indexOf('email');
  const nameAt = columns.indexOf('name');
  if (emailAt < 0 || nameAt < 0) throw new ValidationError('header_invalid', 'file');

  const failed = [];
  let added = 0;
  for (const { line, cells } of rows) {
    const row = { email: (cells[emailAt] ?? '').trim().toLowerCase(), name: (cells[nameAt] ?? '').trim() };
    const error = rowProblem(store, row);
    if (error) {
      failed.push({ line, error });
    } else {
      store.insert(row);
      added++;
    }
  }
  return { added, failed };
}
