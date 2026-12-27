#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { copyRows, pasteRows } from './clipboard.js';
import { columnsFor } from './columns.js';
import { toCsv } from './files/csv.js';
import { fromTable, readTable } from './files/read.js';
import { lowStock, mergeItems, pickItems } from './stock.js';
import { loadStock, saveStock } from './store.js';

const { values, positionals: [command, ...rest] } = parseArgs({
  allowPositionals: true,
  options: {
    file: { type: 'string', default: 'stock.json' },
    delimiter: { type: 'string', default: ',' },
    headings: { type: 'boolean', default: false },
  },
});

const print = items => items.forEach(item => console.log(`${item.sku}  ${item.count ?? '-'}  ${item.name}`));

const commands = {
  list: stock => print(stock.items),
  low: stock => print(lowStock(stock.items)),
  export: (stock, columns) => process.stdout.write(toCsv(stock.items, columns, values)),
  copy: (stock, columns) => process.stdout.write(copyRows(pickItems(stock.items, rest), columns, values)),
  async import(stock, columns) {
    const rows = readTable(await readFile(rest[0], 'utf8'), values.delimiter);
    await saveStock(values.file, { ...stock, items: mergeItems(stock.items, fromTable(rows, columns)) });
  },
  async paste(stock, columns) {
    const items = pasteRows(await text(process.stdin), columns);
    await saveStock(values.file, { ...stock, items: mergeItems(stock.items, items) });
  },
};

if (!Object.hasOwn(commands, command ?? '')) {
  console.error('usage: stockroom list | low | export | import <file> | copy <sku...> | paste');
  process.exitCode = 2;
} else {
  try {
    const stock = await loadStock(values.file);
    await commands[command](stock, columnsFor(stock.fields));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
