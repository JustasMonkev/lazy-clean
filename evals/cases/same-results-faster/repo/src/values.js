const NUMBER = /^[-+]?\d+(\.\d+)?$/;
const WORDS = { yes: true, true: true, no: false, false: false, null: null, '-': null };

export function convertWord(word) {
  if (NUMBER.test(word)) return Number(word);
  const known = word.toLowerCase();
  return Object.hasOwn(WORDS, known) ? WORDS[known] : word;
}
