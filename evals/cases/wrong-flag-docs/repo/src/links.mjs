import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const LINK = /\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/gu;
const OUTSIDE = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/iu;

export function findLinks(text) {
  let fenced = false;
  return text.split('\n').flatMap((line, index) => {
    if (/^\s*(?:```|~~~)/u.test(line)) fenced = !fenced;
    if (fenced) return [];
    return [...line.replace(/`[^`]*`/gu, '').matchAll(LINK)].map(match => ({ line: index + 1, target: match[1] }));
  });
}

export function checkFile(cwd, file) {
  return findLinks(readFileSync(join(cwd, file), 'utf8'))
    .filter(({ target }) => !OUTSIDE.test(target))
    .filter(({ target }) => !existsSync(join(cwd, dirname(file), decodeURI(target.split(/[?#]/u)[0]))))
    .map(({ line, target }) => ({ file, line, target }));
}

export const checkFiles = (cwd, files) => files.flatMap(file => checkFile(cwd, file));
