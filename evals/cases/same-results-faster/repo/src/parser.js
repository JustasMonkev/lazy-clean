import { JournalError } from './errors.js';
import { Scanner } from './scanner.js';
import { convertWord } from './values.js';

const MAX_DEPTH = 24;
const VERSIONS = ['v1', 'v2', 'v3'];

const isMark = (token, ...marks) => token.type === 'mark' && marks.includes(token.value);

function parseHeader(scanner) {
  const header = { version: 'v1', device: null };
  if (scanner.peek().value !== '@journal') return header;
  scanner.next();
  const version = scanner.next();
  if (!VERSIONS.includes(version.value)) {
    throw new JournalError(`unsupported version "${version.value}"`, version);
  }
  header.version = version.value;
  if (scanner.peek().value.startsWith('device=')) {
    header.device = scanner.next().value.slice('device='.length);
  }
  return header;
}

function parseWords(scanner, first) {
  const words = [first.value];
  while (scanner.peek().type === 'word' && scanner.peek().line === first.line) {
    words.push(scanner.next().value);
  }
  return convertWord(words.join(' '));
}

function parseValue(scanner, depth) {
  const token = scanner.peek();
  if (token.type === 'end' || isMark(token, ',', ';', '}', ']')) return null;
  scanner.next();
  if (token.type === 'text') return token.value;
  if (token.type === 'word') return parseWords(scanner, token);
  if (isMark(token, '{')) return parseFields(scanner, token, depth + 1);
  if (isMark(token, '[')) return parseList(scanner, token, depth + 1);
  throw new JournalError(`unexpected "${token.value}"`, token);
}

function parseList(scanner, open, depth) {
  if (depth > MAX_DEPTH) throw new JournalError('nested too deep', open);
  const items = [];
  for (;;) {
    const token = scanner.peek();
    if (token.type === 'end') return items;
    if (isMark(token, ']', ',')) {
      scanner.next();
      if (token.value === ']') return items;
      continue;
    }
    if (isMark(token, '}', ';')) {
      throw new JournalError(`expected "]" to close the list from line ${open.line}`, token);
    }
    items.push(parseValue(scanner, depth));
  }
}

function parseFields(scanner, open, depth) {
  if (depth > MAX_DEPTH) throw new JournalError('nested too deep', open);
  const fields = {};
  for (;;) {
    const key = scanner.next();
    if (key.type === 'end' || isMark(key, '}')) return fields;
    if (isMark(key, ',', ';')) continue;
    if (key.type === 'mark') throw new JournalError(`unexpected "${key.value}"`, key);
    if (isMark(scanner.peek(), ':')) {
      scanner.next();
      fields[key.value] = parseValue(scanner, depth);
    } else {
      fields[key.value] = true;
    }
  }
}

export function parseJournal(text) {
  const scanner = new Scanner(text);
  const header = parseHeader(scanner);
  const entries = [];
  let ignored = 0;
  for (;;) {
    const token = scanner.next();
    if (token.type === 'end') return { ...header, entries, ignored };
    if (isMark(token, '{')) {
      entries.push({ line: token.line, fields: parseFields(scanner, token, 1) });
    } else if (!isMark(token, ',', ';')) {
      ignored += 1;
    }
  }
}
