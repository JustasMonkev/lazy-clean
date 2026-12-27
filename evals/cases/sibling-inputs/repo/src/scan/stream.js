import { createMatcher } from './matcher.js';

const isWord = char => /[\w$\u0080-\uffff]/.test(char);
const isSpace = char => /\s/.test(char);

export function createImportStream(onImport) {
  const matcher = createMatcher(onImport);
  const templates = [];
  let state = 'code';
  let depth = 0;
  let line = 1;
  let text = '';
  let quote = '';
  let startLine = 1;
  let escaped = false;
  let inClass = false;
  let star = false;
  let dollar = false;
  let previous = '';

  function regexCanStart() {
    return previous === '' || '(,=:[!&|?{};'.includes(previous);
  }

  function punctuation(char) {
    matcher.push('punctuation', char, line);
    previous = char;
  }

  function endWord() {
    matcher.push('word', text, line);
    previous = text.at(-1);
    text = '';
    state = 'code';
  }

  function endString() {
    matcher.push('string', text, startLine);
    previous = quote;
    text = '';
    state = 'code';
  }

  function endRegex() {
    matcher.push('regex', '', line);
    previous = '/';
    state = 'code';
  }

  function code(char) {
    if (isSpace(char)) return;
    if (char === '/') {
      state = 'slash';
    } else if (char === '"' || char === "'") {
      state = 'string';
      quote = char;
      startLine = line;
    } else if (char === '`') {
      state = 'template';
    } else if (isWord(char)) {
      state = 'word';
      text = char;
    } else if (char === '}' && depth === 0 && templates.length) {
      depth = templates.pop();
      state = 'template';
    } else {
      if (char === '{') depth++;
      if (char === '}' && depth > 0) depth--;
      punctuation(char);
    }
  }

  function slash(char) {
    if (char === '/') {
      state = 'lineComment';
    } else if (char === '*') {
      state = 'blockComment';
      star = false;
    } else if (regexCanStart()) {
      state = 'regex';
      inClass = false;
      regex(char);
    } else {
      punctuation('/');
      state = 'code';
      code(char);
    }
  }

  function regex(char) {
    if (char === '\n') endRegex();
    else if (escaped) escaped = false;
    else if (char === '\\') escaped = true;
    else if (char === '[') inClass = true;
    else if (char === ']') inClass = false;
    else if (char === '/' && !inClass) endRegex();
  }

  function string(char) {
    if (escaped) {
      escaped = false;
      text += char;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === quote || char === '\n') {
      endString();
    } else {
      text += char;
    }
  }

  function template(char) {
    if (escaped) {
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
      dollar = false;
    } else if (char === '`') {
      dollar = false;
      matcher.push('template', '', line);
      previous = '`';
      state = 'code';
    } else if (char === '{' && dollar) {
      dollar = false;
      templates.push(depth);
      depth = 0;
      punctuation('{');
      state = 'code';
    } else {
      dollar = char === '$';
    }
  }

  function read(char) {
    if (state === 'word') {
      if (isWord(char)) {
        text += char;
        return;
      }
      endWord();
    }
    if (state === 'code') code(char);
    else if (state === 'slash') slash(char);
    else if (state === 'regex') regex(char);
    else if (state === 'string') string(char);
    else if (state === 'template') template(char);
    else if (state === 'lineComment') {
      if (char === '\n') state = 'code';
    } else if (state === 'blockComment') {
      if (star && char === '/') state = 'code';
      star = char === '*';
    }
  }

  return {
    write(chunk) {
      for (let index = 0; index < chunk.length; index++) {
        read(chunk[index]);
        if (chunk[index] === '\n') line++;
      }
    },
    end() {
      if (state === 'word') endWord();
      if (state === 'string') endString();
    },
  };
}
