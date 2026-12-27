import { stat } from 'node:fs/promises';
import { join } from 'node:path';

export interface ScanInfo {
  file: string;
  bytes: number;
  scannedAt: number;
}

export function scanPath(box: string, id: string): string {
  return join(box, 'papers', id, 'scan.pdf');
}

export async function scanInfo(box: string, id: string): Promise<ScanInfo> {
  const file = scanPath(box, id);
  try {
    const { size, mtimeMs } = await stat(file);
    return { file, bytes: size, scannedAt: mtimeMs };
  } catch {
    return { file, bytes: 0, scannedAt: 0 };
  }
}
