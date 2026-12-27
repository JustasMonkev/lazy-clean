export function parseCsv(text) {
  const rows = [];
  let cells = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;

  function endRow() {
    cells.push(cell);
    if (cells.length > 1 || cells[0].trim()) rows.push({ line: start, cells });
    cells = [];
    cell = '';
  }

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '\n') line++;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') cell += text[++index];
      else quoted = false;
    } else if (char === '"' && !cell) {
      quoted = true;
    } else if (char === ',') {
      cells.push(cell);
      cell = '';
    } else if (char === '\n') {
      endRow();
      start = line;
    } else if (char !== '\r') {
      cell += char;
    }
  }
  if (cell || cells.length) endRow();
  return rows;
}
