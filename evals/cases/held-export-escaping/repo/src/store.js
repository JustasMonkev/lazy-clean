import { readFile, rename, writeFile } from 'node:fs/promises';

export async function loadStock(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { fields: [], items: [] };
    throw error;
  }
  const { fields = [], items = [] } = JSON.parse(text);
  return { fields, items };
}

export async function saveStock(file, stock) {
  const next = `${file}.next`;
  await writeFile(next, `${JSON.stringify(stock, null, 2)}\n`);
  await rename(next, file);
}
