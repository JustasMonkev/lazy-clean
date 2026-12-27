export class JournalError extends Error {
  constructor(reason, { line, column }) {
    super(`line ${line}, column ${column}: ${reason}`);
    this.name = 'JournalError';
    this.reason = reason;
    this.line = line;
    this.column = column;
  }
}
