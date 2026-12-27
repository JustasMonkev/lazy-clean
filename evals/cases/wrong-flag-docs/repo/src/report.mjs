export function formatReport(problems, { format, maxErrors }) {
  const shown = problems.slice(0, maxErrors);
  if (format === 'json') return `${JSON.stringify({ broken: shown, total: problems.length })}\n`;
  if (!problems.length) return 'no broken links\n';
  const rows = shown.map(({ file, line, target }) => `${file}:${line} ${target}`);
  if (shown.length < problems.length) rows.push(`... and ${problems.length - shown.length} more`);
  return `${rows.join('\n')}\n`;
}
