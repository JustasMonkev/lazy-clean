export const BATCH_SIZE = 100;

export function batches(rows, size = BATCH_SIZE) {
  const result = [];
  for (let start = 0; start < rows.length; start += size) result.push(rows.slice(start, start + size));
  return result;
}
