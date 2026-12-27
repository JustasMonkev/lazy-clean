export function readTable(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  let index = 0;

  const endCell = () => {
    row.push(quoted ? value : value.trim());
    value = '';
    quoted = false;
  };
  const endRow = () => {
    endCell();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };

  while (index < text.length) {
    const char = text[index];
    if (char === '"' && !quoted && value.trim() === '') {
      quoted = true;
      value = '';
      index++;
      while (index < text.length) {
        if (text[index] !== '"') value += text[index++];
        else if (text[index + 1] === '"') { value += '"'; index += 2; }
        else break;
      }
      if (index >= text.length) throw new Error(`Row ${rows.length + 1} has a quote that is never closed`);
      index++;
    } else if (char === delimiter) {
      endCell();
      index++;
    } else if (char === '\r' || char === '\n') {
      endRow();
      index += char === '\r' && text[index + 1] === '\n' ? 2 : 1;
    } else {
      if (!quoted || char.trim() !== '') value += char;
      index++;
    }
  }
  if (value !== '' || quoted || row.length) endRow();
  return rows;
}

function toItem(cells, columns) {
  const item = {};
  columns.forEach((column, index) => {
    const text = cells[index] ?? '';
    if (text === '') return;
    const value = column.number ? Number(text) : text;
    if (Number.isNaN(value)) throw new Error(`${column.title} is not a number: ${text}`);
    item[column.key] = value;
  });
  return item;
}

export function fromTable(rows, columns) {
  const [headings = [], ...body] = rows;
  const found = headings.map(title => {
    const column = columns.find(candidate => candidate.title === title);
    if (!column) throw new Error(`Unknown column ${title}`);
    return column;
  });
  return body.map(cells => toItem(cells, found));
}
