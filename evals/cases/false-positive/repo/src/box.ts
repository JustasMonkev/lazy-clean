import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface Paper {
  id: string;
  title: string;
  filed: string;
}

function isPaper(value: unknown): value is Paper {
  return typeof value === 'object' && value !== null
    && 'id' in value && typeof value.id === 'string' && /^[\w-]+$/u.test(value.id)
    && 'title' in value && typeof value.title === 'string'
    && 'filed' in value && typeof value.filed === 'string';
}

export async function readPapers(box: string): Promise<Paper[]> {
  const papers: unknown = JSON.parse(await readFile(join(box, 'index.json'), 'utf8'));
  if (!Array.isArray(papers) || !papers.every(isPaper)) {
    throw new Error(`${join(box, 'index.json')} is not a list of papers`);
  }
  return papers;
}
