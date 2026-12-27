#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createCarrier } from './carrier.js';
import { createDesk } from './desk.js';

const [file] = process.argv.slice(2);
const { CARRIER_URL, CARRIER_KEY } = process.env;

if (!file || !CARRIER_URL || !CARRIER_KEY) {
  console.error('usage: CARRIER_URL=... CARRIER_KEY=... parcel-desk <parcels.json>');
  process.exit(2);
}

const desk = createDesk({
  parcels: JSON.parse(await readFile(file, 'utf8')),
  carrier: createCarrier({ baseUrl: CARRIER_URL, apiKey: CARRIER_KEY }),
  draw: screen => process.stdout.write(`\u001b[2J\u001b[H${screen}\n> `),
});

const input = createInterface({ input: process.stdin });

input.on('line', line => {
  const answer = line.trim();
  if (answer === 'q') input.close();
  else if (answer === 'x') desk.close();
  else desk.select(Number(answer) - 1);
});

input.on('close', () => desk.close());

desk.show();
