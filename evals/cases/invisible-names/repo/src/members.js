import { NotFoundError, ValidationError } from './errors.js';
import { parseEmail, parseName } from './fields.js';

export function signUp(store, input) {
  const email = parseEmail(input.email);
  const name = parseName(input.name);
  if (store.hasEmail(email)) throw new ValidationError('email_taken', 'email');
  return store.insert({ email, name });
}

export function rename(store, id, input) {
  if (!store.find(id)) throw new NotFoundError(id);
  return store.update(id, { name: parseName(input.name) });
}
