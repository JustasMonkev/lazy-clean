import { globSync, readFileSync } from 'node:fs';

const MAX_LINES = 120;
const MAX_WIDTH = 120;

const problems = [];
for (const file of globSync('{bin,src,scripts,test}/**/*.{js,mjs}').sort()) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const report = (line, text) => problems.push(`${file}:${line}  ${text}`);
  if (lines.pop() !== '') report(lines.length + 1, 'missing newline at the end of the file');
  if (file.startsWith('src') && lines.length > MAX_LINES) {
    report(MAX_LINES + 1, `file has ${lines.length} lines, the limit is ${MAX_LINES}`);
  }
  for (const [index, line] of lines.entries()) {
    if (line.length > MAX_WIDTH) report(index + 1, `line is longer than ${MAX_WIDTH} characters`);
    if (/[ \t]$/.test(line)) report(index + 1, 'trailing whitespace');
    if (/^\s*\t/.test(line)) report(index + 1, 'tab used for indentation');
    if (file.startsWith('src') && /\bconsole\./.test(line)) report(index + 1, 'console call in src');
  }
}

for (const problem of problems) console.error(problem);
if (problems.length) {
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'}`);
  process.exitCode = 1;
}
