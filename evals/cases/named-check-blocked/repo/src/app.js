import { HttpError } from './errors.js';
import { nextLink, parseListQuery } from './query.js';

export function createApp({ store, maxLimit = 50 }) {
  function listParcels(url, prefix) {
    const query = parseListQuery(url.searchParams, { maxLimit });
    const { parcels, total, more } = store.list(query);
    return { parcels, total, next: more ? nextLink(prefix, query, parcels.at(-1).id) : null };
  }

  function route(url, prefix) {
    if (url.pathname === '/health') return { ok: true };
    if (url.pathname === '/parcels') return listParcels(url, prefix);
    const [, id] = url.pathname.match(/^\/parcels\/([^/]+)$/) ?? [];
    const parcel = id && store.find(decodeURIComponent(id));
    if (!parcel) throw new HttpError(404, 'not found');
    return parcel;
  }

  return function handle({ method = 'GET', url, headers = {} }) {
    try {
      if (method !== 'GET') throw new HttpError(405, 'only GET is supported');
      const body = route(new URL(url, 'http://parcels.internal'), headers['x-forwarded-prefix'] ?? '');
      return { status: 200, body };
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      return { status: error.status, body: { error: error.message } };
    }
  };
}
