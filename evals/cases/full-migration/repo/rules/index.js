import { readdir } from 'node:fs/promises';

const folder = new URL('./', import.meta.url);

export async function loadRuleset() {
  const files = (await readdir(folder)).filter(file => file.endsWith('.js') && !file.endsWith('.brisk.js') && file !== 'index.js');
  return Promise.all(files.sort().map(async file => {
    const { default: rule } = await import(new URL(file, folder));
    return { name: file.slice(0, -3), defaults: {}, ...rule };
  }));
}
