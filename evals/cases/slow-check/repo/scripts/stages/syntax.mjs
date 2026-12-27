import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

export default async function syntax({ log }) {
  const files = readdirSync('src', { recursive: true }).filter(file => file.endsWith('.js'));
  for (const file of files) execFileSync(process.execPath, ['--check', `src/${file}`], { stdio: 'pipe' });
  log(`${files.length} files parsed`);
  return 0;
}
