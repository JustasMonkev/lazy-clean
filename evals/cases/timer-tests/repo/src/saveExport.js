import { rename, rm, writeFile } from 'node:fs/promises';

export async function saveExport(file, body) {
  const partial = `${file}.partial`;
  try {
    await writeFile(partial, body);
    await rename(partial, file);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}
