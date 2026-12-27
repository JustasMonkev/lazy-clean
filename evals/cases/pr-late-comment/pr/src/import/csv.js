function splitLine(line) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) {
      cells.push(cell);
      cell = '';
    } else cell += char;
  }
  cells.push(cell);
  return cells;
}

export function parseCsv(text) {
  const [first, ...lines] = text.split(/\r?\n/);
  const header = splitLine(first);
  const rows = [];
  for (const [index, line] of lines.entries()) {
    if (!line) continue;
    const cells = splitLine(line);
    rows.push({
      line: index + 2,
      values: Object.fromEntries(header.map((name, column) => [name, cells[column] ?? ''])),
    });
  }
  return { header, rows };
}
