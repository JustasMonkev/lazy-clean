import { readPapers } from './box.ts';
import { formatBytes, formatDate } from './format.ts';
import { scanInfo } from './scans.ts';

export async function listPapers(box: string): Promise<string[]> {
  const papers = await readPapers(box);
  return Promise.all(papers.map(async ({ id, title }) => {
    const scan = await scanInfo(box, id);
    return `${id}  ${title}  ${formatBytes(scan.bytes)}, ${formatDate(scan.scannedAt)}`;
  }));
}
