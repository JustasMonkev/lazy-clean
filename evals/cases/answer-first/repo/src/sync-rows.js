import { isDeepStrictEqual } from 'node:util';
import { batches } from './batches.js';

export const emptyReport = () => ({ written: 0, unchanged: 0, held: [], rejected: [] });

export async function findChanged(client, table, rows, report) {
  const changed = [];
  for (const batch of batches(rows)) {
    const current = await client.getMany(table, batch.map(row => row.id));
    batch.forEach((row, index) => {
      if (isDeepStrictEqual(row, current[index])) report.unchanged++;
      else changed.push(row);
    });
  }
  return changed;
}

export async function writeRows(client, table, rows, report) {
  for (const batch of batches(rows)) {
    const results = await client.putMany(table, batch);
    results.forEach((result, index) => {
      if (result.ok) report.written++;
      else report.rejected.push({ id: batch[index].id, reason: result.reason });
    });
  }
}
