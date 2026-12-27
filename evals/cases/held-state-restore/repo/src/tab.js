import { basename } from 'node:path';

export const TAB_DEFAULTS = Object.freeze({
  level: 'info',
  filter: '',
  wrap: true,
  follow: true,
  context: 3,
  line: null,
  limit: 5000,
});

const LEVELS = ['debug', 'info', 'warn', 'error'];
const SETTINGS = new Set(['title', ...Object.keys(TAB_DEFAULTS)]);

export function checkSettings(settings) {
  for (const name of Object.keys(settings)) {
    if (!SETTINGS.has(name)) throw new TypeError(`Unknown tab setting: ${name}`);
  }
  if ('level' in settings && !LEVELS.includes(settings.level)) {
    throw new RangeError(`Unknown level: ${settings.level}`);
  }
}

export function createTab(id, source, settings = {}) {
  return { id, source, title: basename(source), ...TAB_DEFAULTS, ...settings };
}
