import { minutesBetween } from './time.ts';

export interface Entry {
  date: string;
  client: string;
  project: string;
  minutes: number;
  note: string;
}

const COLUMNS = ['date', 'client', 'project', 'start', 'end', 'note'];

function splitRow(row: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < row.length; index += 1) {
    const char = row[index];
    if (char === '"') {
      if (quoted && row[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      cells.push(cell);
      cell = '';
    } else {
      cell += char;
    }
  }
  return [...cells, cell];
}

export function parseEntries(csv: string): Entry[] {
  const [header = '', ...rows] = csv.split(/\r?\n/u);
  if (header.trim() !== COLUMNS.join(',')) {
    throw new Error(`Expected the columns ${COLUMNS.join(', ')}`);
  }
  const spellings = new Map<string, string>();
  return rows.flatMap((row, index) => {
    if (!row.trim()) return [];
    const cells = splitRow(row).map(cell => cell.trim());
    if (cells.length !== COLUMNS.length) {
      throw new Error(`Line ${index + 2} has ${cells.length} columns, expected ${COLUMNS.length}`);
    }
    const [date, typedClient, project, start, end, note] = cells;
    const key = typedClient.toLowerCase();
    const client = spellings.get(key) ?? typedClient;
    spellings.set(key, client);
    return [{ date, client, project, minutes: minutesBetween(start, end), note }];
  });
}
