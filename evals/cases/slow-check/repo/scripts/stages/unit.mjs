import { spawnSync } from 'node:child_process';

export default async function unit({ log }) {
  const result = spawnSync(process.execPath, ['--test'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`unit tests failed\n${result.stdout}${result.stderr}`);
  log('unit tests passed');
  return 0;
}
