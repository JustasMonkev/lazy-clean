import { HttpError } from './errors.js';

export const STATUSES = ['created', 'in_transit', 'delivered', 'returned'];
const DEFAULT_LIMIT = 20;

export function parseListQuery(params, { maxLimit }) {
  const status = params.get('status');
  if (status !== null && !STATUSES.includes(status)) throw new HttpError(400, `status must be one of ${STATUSES.join(', ')}`);
  return { status, limit: parseLimit(params.get('limit'), maxLimit), after: parseCursor(params.get('cursor')) };
}

function parseLimit(value, maxLimit) {
  if (value === null) return Math.min(DEFAULT_LIMIT, maxLimit);
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > maxLimit) throw new HttpError(400, `limit must be between 1 and ${maxLimit}`);
  return Number(value);
}

function parseCursor(value) {
  if (value === null) return null;
  const id = Buffer.from(value, 'base64url').toString();
  if (!/^P-\d+$/.test(id)) throw new HttpError(400, 'cursor is not valid');
  return id;
}

export function nextLink(prefix, { status, limit }, lastId) {
  const params = new URLSearchParams();
  if (status !== null) params.set('status', status);
  params.set('limit', limit);
  params.set('cursor', Buffer.from(lastId).toString('base64url'));
  return `${prefix}/parcels?${params}`;
}
