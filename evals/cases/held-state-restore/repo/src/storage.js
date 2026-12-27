import { readFile, rename, writeFile } from 'node:fs/promises';
import { createDesk } from './desk.js';

export async function loadDesk(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return createDesk();
    throw error;
  }
  return createDesk(JSON.parse(text));
}

export async function saveDesk(file, desk) {
  const draft = `${file}.tmp`;
  await writeFile(draft, `${JSON.stringify(desk.save(), null, 2)}\n`);
  await rename(draft, file);
}
