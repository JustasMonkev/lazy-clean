import { resolveFiles } from '../files.mjs';
import { checkFiles } from '../links.mjs';
import { formatReport } from '../report.mjs';

export async function run(paths, options, io, { resolve = resolveFiles, check = checkFiles, cwd = process.cwd() } = {}) {
  const files = resolve(paths, { cwd, ext: options.ext });
  const problems = check(cwd, files);
  io.stdout.write(formatReport(problems, options));
  return problems.length ? 1 : 0;
}
