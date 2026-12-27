import { readPapers } from './box.ts';
import { formatDate } from './format.ts';
import { scanInfo } from './scans.ts';

export async function oldestScans(box: string, count: number): Promise<string[]> {
  const papers = await readPapers(box);
  const scans = await Promise.all(papers.map(async paper => ({ ...paper, scan: await scanInfo(box, paper.id) })));
  return scans
    .filter(({ scan }) => scan.scannedAt > 0)
    .sort((left, right) => left.scan.scannedAt - right.scan.scannedAt)
    .slice(0, count)
    .map(({ id, title, scan }) => `${formatDate(scan.scannedAt)}  ${id}  ${title}`);
}
