import { readPapers } from './box.ts';
import { formatBytes } from './format.ts';
import { scanInfo } from './scans.ts';

export interface Stats {
  papers: number;
  scanned: number;
  bytes: number;
}

export async function boxStats(box: string): Promise<Stats> {
  const papers = await readPapers(box);
  const scans = await Promise.all(papers.map(({ id }) => scanInfo(box, id)));
  return {
    papers: papers.length,
    scanned: scans.filter(scan => scan.scannedAt > 0).length,
    bytes: scans.reduce((sum, scan) => sum + scan.bytes, 0),
  };
}

export function renderStats({ papers, scanned, bytes }: Stats): string {
  return `${scanned} of ${papers} papers scanned, ${formatBytes(bytes)}`;
}
