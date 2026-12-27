import { linkEntries } from './link.js';
import { mergeEntries } from './merge.js';
import { parseJournal } from './parser.js';

export { JournalError } from './errors.js';
export { linkEntries, mergeEntries, parseJournal };

export function loadJournal(text) {
  const journal = parseJournal(text);
  return { ...journal, entries: linkEntries(mergeEntries(journal.entries)) };
}
