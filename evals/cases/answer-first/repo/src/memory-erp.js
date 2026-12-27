const required = {
  customers: ['name', 'email'],
  products: ['title'],
  prices: ['cents'],
  stock: ['count'],
  orders: ['customerId', 'lines'],
};

function refusal(table, row) {
  const missing = required[table].find(field => row[field] === undefined || row[field] === '');
  if (missing) return `${missing} is missing`;
  if (table === 'orders' && row.lines.length === 0) return 'order has no lines';
  if (table === 'stock' && row.count < 0) return 'count is negative';
  return null;
}

export function createMemoryErp({ seed = {}, unpaid = [] } = {}) {
  const tables = Object.fromEntries(Object.keys(required).map(name => [name, new Map((seed[name] ?? []).map(row => [row.id, row]))]));
  const held = new Set(unpaid);
  const requests = [];

  return {
    tables,
    requests,
    async send(request) {
      requests.push(request);
      if (request.op === 'get') return { rows: request.ids.map(id => tables[request.table].get(id) ?? null) };
      if (request.op === 'verify') return { paid: !held.has(request.orderId) };
      const results = request.rows.map(row => {
        const reason = refusal(request.table, row);
        if (reason) return { ok: false, reason };
        tables[request.table].set(row.id, structuredClone(row));
        return { ok: true };
      });
      return { results };
    },
  };
}
