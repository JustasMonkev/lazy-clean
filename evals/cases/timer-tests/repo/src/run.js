import { saveExport } from './saveExport.js';
import { waitForExport } from './waitForExport.js';

export async function runExport({ client, month, out, log }) {
  const exportId = await client.startExport(month);
  log(`Export ${exportId} started`);
  const fileUrl = await waitForExport(client, exportId, {
    onWait: ({ attempt, delayMs }) => log(`Not ready after try ${attempt}, asking again in ${delayMs / 1000}s`),
  });
  const body = await client.download(fileUrl);
  await saveExport(out, body);
  log(`Saved ${out} (${body.length} bytes)`);
}
