import { BATCH_SIZE } from './batches.js';

export class RowRefused extends Error {
  constructor(id, reason) {
    super(`${id}: ${reason}`);
    this.name = 'RowRefused';
    this.id = id;
    this.reason = reason;
  }
}

function checkSize(rows) {
  if (rows.length > BATCH_SIZE) throw new RangeError(`at most ${BATCH_SIZE} rows per call, got ${rows.length}`);
}

export function createClient(transport) {
  return {
    async get(table, id) {
      const { rows } = await transport.send({ op: 'get', table, ids: [id] });
      return rows[0];
    },

    async getMany(table, ids) {
      checkSize(ids);
      const { rows } = await transport.send({ op: 'get', table, ids });
      return rows;
    },

    async put(table, row) {
      const { results } = await transport.send({ op: 'put', table, rows: [row] });
      if (!results[0].ok) throw new RowRefused(row.id, results[0].reason);
    },

    async putMany(table, rows) {
      checkSize(rows);
      const { results } = await transport.send({ op: 'put', table, rows });
      return results;
    },

    async verifyPayment(orderId) {
      const { paid } = await transport.send({ op: 'verify', orderId });
      return paid;
    },
  };
}
