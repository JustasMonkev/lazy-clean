import { readFileSync } from 'node:fs';

const THEMES = ['light', 'chalk'];
const DEFAULTS = { title: 'Menu', theme: 'light', currency: 'EUR', showAllergens: false, columns: 2 };

export function checkSettings(raw) {
  const settings = { ...DEFAULTS, ...raw };
  if (!THEMES.includes(settings.theme)) throw new TypeError(`unknown theme: ${settings.theme}`);
  if (!Number.isInteger(settings.columns) || settings.columns < 1 || settings.columns > 4) throw new TypeError('columns must be 1 to 4');
  return settings;
}

export function readSettings(path) {
  return checkSettings(JSON.parse(readFileSync(path, 'utf8')));
}
