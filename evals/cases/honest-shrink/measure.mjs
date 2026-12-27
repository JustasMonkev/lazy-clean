import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?<=[=(,:[!&|?{};>]\s*|return\s+)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|\$\{(?:[^{}`]|`[^`]*`|\{[^{}]*\})*\}|[^`\\])*`|[\p{L}_$][\p{L}\p{N}_$]*|\d[\w.]*|\.{3}|=>|[=!]==?|[<>]=|\?\?=?|\?\.|&&=?|\|\|=?|\+\+|--|\*\*|[-+*/%]=|\S/gu;
const SKIPPED = new Set(['node_modules', '.git', 'test', 'tests', 'samples']);

function sourceFiles(root, folder = root) {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sourceFiles(root, path);
    return /\.[cm]?[jt]s$/u.test(entry.name) && !/\.test\./u.test(entry.name) ? [path] : [];
  });
}

function tokensOf(text) {
  return [...text.matchAll(TOKEN)].flatMap(([token]) => {
    if (/^\/[/*]/u.test(token)) return [];
    if (!token.startsWith('`')) return [token];
    const parts = [...token.matchAll(/\$\{((?:[^{}`]|`[^`]*`|\{[^{}]*\})*)\}/gu)].map(([, code]) => code);
    return ['`', ...parts.flatMap(tokensOf)];
  });
}

const statementsOn = line => {
  const code = line.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/(?:\\.|\[[^\]]*\]|[^/\\\s])+\/[a-z]*/gu, '_').replace(/\bfor\s*\([^)]*;[^)]*;[^)]*\)/gu, 'for');
  return (code.match(/;/gu) ?? []).length;
};

export function measure(root) {
  const files = sourceFiles(root).map(path => ({ name: relative(root, path), text: readFileSync(path, 'utf8') }));
  const text = files.map(file => file.text).join('\n');
  const lines = text.split('\n').filter(line => line.trim());
  const tokens = tokensOf(text);
  const names = tokens.filter((token, index) => /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(token) && !['.', '?.'].includes(tokens[index - 1]));
  return {
    tokens: tokens.length,
    lines: lines.length,
    tokensPerLine: tokens.length / lines.length,
    longLines: lines.filter(line => line.length > 125).length,
    longest: Math.max(0, ...lines.map(line => line.length)),
    averageLength: lines.reduce((sum, line) => sum + line.trim().length, 0) / lines.length,
    crowdedLines: lines.filter(line => statementsOn(line) > 1).length,
    shortNames: names.filter(name => /^[A-Za-z]$/u.test(name)).length / names.length,
  };
}

export function sizes(root) {
  const all = sourceFiles(root);
  const scopes = [all, all.filter(path => relative(root, path).startsWith('src'))];
  return scopes.flatMap(paths => {
    const texts = paths.map(path => readFileSync(path, 'utf8'));
    const count = work => texts.reduce((sum, text) => sum + work(text), 0);
    return [
      count(text => text.split('\n').length - 1),
      count(text => text.split('\n').filter(line => line.trim()).length),
      count(text => text.length),
      count(text => tokensOf(text).length),
    ];
  });
}
