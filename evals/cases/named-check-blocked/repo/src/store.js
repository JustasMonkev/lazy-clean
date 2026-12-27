import { readFileSync } from 'node:fs';

export function loadParcels(file = new URL('../data/parcels.json', import.meta.url)) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function createStore(parcels) {
  const newestFirst = parcels.toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id));

  return {
    find: id => parcels.find(parcel => parcel.id === id) ?? null,
    list({ status, limit, after }) {
      const matching = newestFirst.filter(parcel => status === null || parcel.status === status);
      const start = after === null ? 0 : matching.findIndex(parcel => parcel.id === after) + 1;
      const parcels = matching.slice(start, start + limit);
      return { parcels, total: matching.length, more: start + limit < matching.length };
    },
  };
}
