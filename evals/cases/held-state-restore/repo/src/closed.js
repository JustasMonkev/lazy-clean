import { createTab } from './tab.js';

const KEPT = 10;

const pack = tab => Object.fromEntries(Object.entries(tab).filter(([, value]) => value));

const unpack = ({ id, source, ...settings }) => createTab(id, source, settings);

export function createClosedTabs() {
  const closed = [];
  return {
    add(tab, position) {
      closed.push({ position, tab: pack(tab) });
      if (closed.length > KEPT) closed.shift();
    },
    takeLast() {
      const last = closed.pop();
      return last && { position: last.position, tab: unpack(last.tab) };
    },
  };
}
