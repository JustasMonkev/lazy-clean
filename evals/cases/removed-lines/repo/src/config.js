import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);

export const RETRY_LIMITS = {
  read: 3,
  write: 5,
  upload: 8,
};

const defaults = {
  currency: 'EUR',
  defaultFormat: 'table',
  rules: [],
  beforeWrite: null,
};

const readJson = async file => JSON.parse(await readFile(file, 'utf8'));

export async function loadConfig(file = new URL('tally.config.json', root)) {
  return { ...defaults, ...await readJson(file) };
}

export async function loadData() {
  const [clients, entries] = await Promise.all([
    readJson(new URL('data/clients.json', root)),
    readJson(new URL('data/entries.json', root)),
  ]);
  return { clients, entries };
}

export function mergeConfig(base, override) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      merged[key] = mergeConfig(base[key] ?? {}, value);
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

export async function loadHook(reference) {
  const [file, name] = reference.split('#');
  const module = await import(new URL(`src/${file}`, root));
  return module[name];
}
