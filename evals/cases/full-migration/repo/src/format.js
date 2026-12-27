export function formatProblems(file, problems) {
  return problems.map(({ line, rule, message }) => `${file}:${line}  ${rule}  ${message}`).join('\n');
}
