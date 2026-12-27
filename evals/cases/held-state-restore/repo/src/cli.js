#!/usr/bin/env node
import { describeTab } from './describe.js';
import { loadDesk } from './storage.js';

const [file] = process.argv.slice(2);
if (!file) {
  console.error('Usage: logdesk-tabs <desk.json>');
  process.exitCode = 2;
} else {
  const desk = await loadDesk(file);
  const front = desk.active()?.id;
  for (const tab of desk.tabs()) console.log(`${tab.id === front ? '>' : ' '} ${describeTab(tab)}`);
}
