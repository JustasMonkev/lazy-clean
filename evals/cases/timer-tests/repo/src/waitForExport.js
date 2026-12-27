import { setTimeout as sleep } from 'node:timers/promises';
import { ExportFailed, ExportNotReady } from './errors.js';

export async function waitForExport(client, exportId, { firstDelayMs = 500, maxDelayMs = 8000, maxTries = 8, onWait } = {}) {
  for (let attempt = 1; ; attempt++) {
    const job = await client.readExport(exportId);
    if (job.state === 'ready') return job.fileUrl;
    if (job.state === 'failed') throw new ExportFailed(exportId, job.reason);
    if (attempt === maxTries) throw new ExportNotReady(exportId, attempt);
    const delayMs = Math.min(firstDelayMs * 2 ** (attempt - 1), maxDelayMs);
    onWait?.({ attempt, delayMs });
    await sleep(delayMs);
  }
}
