import { LedgerError } from './errors.js';

export function createClient({ baseUrl, token, fetch = globalThis.fetch }) {
  async function call(path, init = {}) {
    let response;
    try {
      response = await fetch(new URL(path, baseUrl), {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${token}` },
      });
    } catch (cause) {
      throw new LedgerError('The ledger is not reachable', { cause });
    }
    if (!response.ok) throw new LedgerError(`The ledger answered ${response.status}`, { status: response.status });
    return response;
  }

  return {
    async startExport(month) {
      const response = await call('/v1/exports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ month }),
      });
      const { id } = await response.json();
      return id;
    },

    async readExport(exportId) {
      const response = await call(`/v1/exports/${encodeURIComponent(exportId)}`);
      const { state, file_url: fileUrl, reason } = await response.json();
      return { state, fileUrl, reason };
    },

    async download(fileUrl) {
      const response = await call(fileUrl);
      return Buffer.from(await response.arrayBuffer());
    },
  };
}
