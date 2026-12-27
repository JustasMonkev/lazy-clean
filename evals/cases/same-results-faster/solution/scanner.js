import { LineTracker } from './position.js';

const SPACE = /\s+/y;
const COMMENT = /#[^\n]*/y;
const WORD = /[^\s,;:[\]{}"']+/y;
const UNICODE = /^[0-9a-f]{4}$/i;
const MARKS = [',', ';', ':', '[', ']', '{', '}'];

export class Scanner {
  constructor(source) {
    this.source = source;
    this.offset = 0;
    this.lines = new LineTracker(source);
    this.upcoming = null;
  }

  take(pattern) {
    pattern.lastIndex = this.offset;
    const text = pattern.exec(this.source)?.[0] ?? '';
    this.offset += text.length;
    return text;
  }

  skipSpace() {
    while (this.take(SPACE) || this.take(COMMENT));
  }

  next() {
    const token = this.peek();
    this.upcoming = null;
    return token;
  }

  peek() {
    this.upcoming ??= this.read();
    return this.upcoming;
  }

  read() {
    this.skipSpace();
    const place = this.lines.locate(this.offset);
    const char = this.source[this.offset];
    if (char === undefined) return { type: 'end', value: '', ...place };
    if (MARKS.includes(char)) {
      this.offset += 1;
      return { type: 'mark', value: char, ...place };
    }
    if (char === '"' || char === "'") {
      return { type: 'text', value: this.readText(char), ...place };
    }
    return { type: 'word', value: this.take(WORD), ...place };
  }

  readText(quote) {
    let value = '';
    this.offset += 1;
    while (this.offset < this.source.length) {
      const char = this.source[this.offset];
      if (char === '\n') return value;
      if (char === '\\') {
        value += this.readEscape();
      } else if (char !== quote) {
        value += char;
        this.offset += 1;
      } else if (this.source[this.offset + 1] === quote) {
        value += quote;
        this.offset += 2;
      } else {
        this.offset += 1;
        return value;
      }
    }
    return value;
  }

  readEscape() {
    const char = this.source[this.offset + 1] ?? '';
    const digits = this.source.slice(this.offset + 2, this.offset + 6);
    if (char === 'u' && UNICODE.test(digits)) {
      this.offset += 6;
      return String.fromCharCode(parseInt(digits, 16));
    }
    this.offset += 2;
    if (char === 'n') return '\n';
    if (char === 't') return '\t';
    return char;
  }
}
