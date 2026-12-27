import { createMatcher } from './matcher.js';

const WORD = /[\w$\u0080-\uffff]/;
const SPACE = /\s/;
const BEFORE_REGEX = '(,=:[!&|?{};';

export function scanImports(source) {
  const found = [];
  const matcher = createMatcher(item => found.push(item));
  const templates = [];
  let depth = 0;
  let index = 0;
  let line = 1;
  let last = '';

  function skipLineComment() {
    while (index < source.length && source[index] !== '\n') index++;
  }

  function skipBlockComment() {
    index += 2;
    while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) {
      if (source[index] === '\n') line++;
      index++;
    }
    index += 2;
  }

  function skipRegex() {
    let inClass = false;
    index++;
    while (index < source.length && source[index] !== '\n') {
      const char = source[index];
      if (char === '\\') index++;
      else if (char === '[') inClass = true;
      else if (char === ']') inClass = false;
      else if (char === '/' && !inClass) break;
      index++;
    }
    if (source[index] === '/') index++;
    matcher.push('regex', '', line);
    last = '/';
  }

  function readString(quote) {
    const start = line;
    let value = '';
    index++;
    while (index < source.length && source[index] !== quote && source[index] !== '\n') {
      if (source[index] === '\\') {
        index++;
        if (source[index] === '\n') line++;
      }
      value += source[index] ?? '';
      index++;
    }
    if (source[index] === quote) index++;
    matcher.push('string', value, start);
    last = quote;
  }

  function skipTemplateText() {
    while (index < source.length) {
      const char = source[index];
      if (char === '\n') line++;
      if (char === '`') {
        index++;
        matcher.push('template', '', line);
        last = '`';
        return;
      }
      if (char === '$' && source[index + 1] === '{') {
        index += 2;
        templates.push(depth);
        depth = 0;
        matcher.push('punctuation', '{', line);
        last = '{';
        return;
      }
      if (char === '\\') {
        index++;
        if (source[index] === '\n') line++;
      }
      index++;
    }
  }

  function readWord() {
    const start = index;
    while (index < source.length && WORD.test(source[index])) index++;
    matcher.push('word', source.slice(start, index), line);
    last = source[index - 1];
  }

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];
    if (char === '\n') {
      line++;
      index++;
    } else if (SPACE.test(char)) {
      index++;
    } else if (char === '/' && next === '/') {
      skipLineComment();
    } else if (char === '/' && next === '*') {
      skipBlockComment();
    } else if (char === '/' && (last === '' || BEFORE_REGEX.includes(last))) {
      skipRegex();
    } else if (char === '"' || char === "'") {
      readString(char);
    } else if (char === '`') {
      index++;
      skipTemplateText();
    } else if (WORD.test(char)) {
      readWord();
    } else if (char === '}' && depth === 0 && templates.length) {
      depth = templates.pop();
      index++;
      skipTemplateText();
    } else {
      if (char === '{') depth++;
      if (char === '}' && depth > 0) depth--;
      matcher.push('punctuation', char, line);
      last = char;
      index++;
    }
  }
  return found;
}
