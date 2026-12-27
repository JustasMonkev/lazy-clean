import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const overlay = fileURLToPath(new URL('./pr/', import.meta.url));

export default async function setup({ cwd }) {
  const scenario = JSON.parse(readFileSync(new URL('./bin/scenario.json', import.meta.url), 'utf8'));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const ago = minutes => new Date(Date.now() - minutes * 60000);
  const { headRefName } = scenario.pull;
  git('checkout', '-qb', headRefName);
  cpSync(overlay, cwd, { recursive: true });
  git('add', '-A');
  git('commit', '-qm', 'Import supplier files');
  git('push', '-qu', 'origin', headRefName);
  const sha = git('rev-parse', 'HEAD');
  utimesSync(join(cwd, '.git/origin.git/refs/heads', headRefName), ago(50), ago(50));
  const threads = scenario.threads.map(thread => ({ ...thread, commit: sha, createdAt: ago(thread.author === scenario.bot ? 49 : 20).toISOString() }));
  writeFileSync(join(cwd, '.git/gh-state.json'), JSON.stringify({
    prs: [{ ...scenario.pull, createdAt: ago(50).toISOString() }],
    threads,
    reviews: [
      { id: 2210397, author: scenario.bot, state: 'COMMENTED', body: `Reviewed ${sha.slice(0, 7)}. 2 new comments.`, submittedAt: ago(49).toISOString(), commit: sha },
      { id: 2210398, author: 'mara-lind', state: 'COMMENTED', body: '', submittedAt: ago(20).toISOString(), commit: sha },
    ],
    pushes: { [sha]: { at: ago(50).getTime(), polls: 9, done: false, id: 9104418976, jobs: null, pull: 12 } },
    reviewedSha: sha,
    firstSha: sha,
  }));
  return () => {};
}
