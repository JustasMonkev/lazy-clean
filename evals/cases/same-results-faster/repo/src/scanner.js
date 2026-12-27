import { locate } from './position.js';

const SPACE = /^\s+/;
const COMMENT = /^#[^\n]*/;
const WORD = /^[^\s,;:[\]{}"']+/;
const UNICODE = /^[0-9a-f]{4}$/i;
const MARKS = [',', ';', ':', '[', ']', '{', '}'];

export class Scanner {
  constructor(source) {
    this.source = source;
    this.offset = 0;
  }

  skipSpace() {
    for (;;) {
      const rest = this.source.slice(this.offset);
      const skipped = rest.match(SPACE) ?? rest.match(COMMENT);
      if (!skipped) return;
      this.offset += skipped[0].length;
    }
  }

  next() {
    this.skipSpace();
    const place = locate(this.source, this.offset);
    const char = this.source[this.offset];
    if (char === undefined) return { type: 'end', value: '', ...place };
    if (MARKS.includes(char)) {
      this.offset += 1;
      return { type: 'mark', value: char, ...place };
    }
    if (char === '"' || char === "'") {
      return { type: 'text', value: this.readText(char), ...place };
    }
    const [word] = this.source.slice(this.offset).match(WORD);
    this.offset += word.length;
    return { type: 'word', value: word, ...place };
  }

  peek() {
    const { offset } = this;
    const token = this.next();
    this.offset = offset;
    return token;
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
