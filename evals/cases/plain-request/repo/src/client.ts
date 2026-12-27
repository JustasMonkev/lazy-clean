import { StockApiError } from './errors.ts';

export interface Item {
  sku: string;
  name: string;
  amount: number;
}

export interface Order {
  id: string;
  sku: string;
  amount: number;
}

export interface StockClientOptions {
  baseUrl: string;
  token: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

export interface StockClient {
  item(sku: string): Promise<Item>;
  itemsBelow(amount: number): Promise<Item[]>;
  order(sku: string, amount: number): Promise<Order>;
}

export function createStockClient({ baseUrl, token, fetch = globalThis.fetch, timeoutMs = 5000 }: StockClientOptions): StockClient {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(new URL(path, baseUrl), {
      ...init,
      headers: { accept: 'application/json', authorization: `Bearer ${token}`, ...init.headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new StockApiError(response.status, path, await errorMessage(response));
    return response.json();
  }

  return {
    item: sku => request(`/items/${encodeURIComponent(sku)}`),
    itemsBelow: amount => request(`/items?below=${amount}`),
    order: (sku, amount) => request('/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sku, amount }),
    }),
  };
}

async function errorMessage(response: Response): Promise<string> {
  const text = await response.text();
  if (!response.headers.get('content-type')?.includes('application/json')) return text || response.statusText;
  const body: { message?: string } = JSON.parse(text);
  return body.message ?? response.statusText;
}
