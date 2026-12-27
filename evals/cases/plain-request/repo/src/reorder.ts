import type { Order, StockClient } from './client.ts';
import type { Minimum } from './minimums.ts';

export interface Shortage {
  sku: string;
  name: string;
  amount: number;
  orderSize: number;
}

export async function findShortages(client: StockClient, minimums: Minimum[]): Promise<Shortage[]> {
  const shortages: Shortage[] = [];
  for (const { sku, keep, orderSize } of minimums) {
    const { name, amount } = await client.item(sku);
    if (amount < keep) shortages.push({ sku, name, amount, orderSize });
  }
  return shortages;
}

export async function reorder(client: StockClient, minimums: Minimum[]): Promise<Order[]> {
  const orders: Order[] = [];
  for (const { sku, orderSize } of await findShortages(client, minimums)) {
    orders.push(await client.order(sku, orderSize));
  }
  return orders;
}
