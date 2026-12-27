#!/usr/bin/env node
import { createStockClient } from './client.ts';
import { MINIMUMS } from './minimums.ts';
import { findShortages, reorder } from './reorder.ts';

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

try {
  const client = createStockClient({ baseUrl: setting('STOCK_URL'), token: setting('STOCK_TOKEN') });
  if (process.argv.includes('--dry-run')) {
    for (const { sku, name, amount, orderSize } of await findShortages(client, MINIMUMS)) {
      console.log(`${sku}  ${name}: ${amount} left, would order ${orderSize}`);
    }
  } else {
    for (const { id, sku, amount } of await reorder(client, MINIMUMS)) console.log(`${id}  ${sku} x ${amount}`);
  }
} catch (error) {
  console.error(`stockroom: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}
