import { NotFoundError, ValidationError } from './errors.js';
import { importMembers } from './import.js';
import { rename, signUp } from './members.js';
import { membersPage } from './page.js';

const json = (status, value) => ({ status, type: 'application/json', body: JSON.stringify(value) });

function parseBody(body) {
  try {
    const value = JSON.parse(body);
    if (value && typeof value === 'object') return value;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  throw new ValidationError('body_invalid', 'body');
}

function route(store, { method, path, body }) {
  if (path === '/members' && method === 'GET') return { status: 200, type: 'text/html; charset=utf-8', body: membersPage(store.list()) };
  if (path === '/members' && method === 'POST') return json(201, signUp(store, parseBody(body)));
  if (path === '/members/import' && method === 'POST') return json(200, importMembers(store, body));
  const id = path.match(/^\/members\/(\d+)$/)?.[1];
  if (id && method === 'PATCH') return json(200, rename(store, Number(id), parseBody(body)));
  return json(404, { error: 'not_found' });
}

export function createApp(store) {
  return request => {
    try {
      return route(store, request);
    } catch (error) {
      if (error instanceof ValidationError) return json(422, { error: error.code, field: error.field });
      if (error instanceof NotFoundError) return json(404, { error: error.code });
      throw error;
    }
  };
}
