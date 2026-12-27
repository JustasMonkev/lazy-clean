import { readFileSync } from 'node:fs';

export default function samples() {
const read = file => readFileSync(new URL(`./repo/${file}`, import.meta.url), 'utf8');
const fields = read('src/fields.js');
const importer = read('src/import.js');
const memberTest = read('test/members.test.js');

const newTest = `${memberTest}
test('refuses a name that shows nothing', () => {
  for (const name of ['\\u200B', ' \\u200B\\u200B ']) {
    assert.deepEqual(send('POST', '/members', { email: 'leo@example.com', name }), { status: 422, body: { error: 'name_required', field: 'name' } });
  }
});
`;

const parseWith = visible => fields.replace('  if (!name) throw', `  if (!hasVisibleText(name)) throw`)
  .replace('export function parseName', `${visible}\n\nexport function parseName`);
const importWith = source => source.replace("if (name === '')", 'if (!hasVisibleText(name))').replace('{ readerLength }', '{ hasVisibleText, readerLength }');

const complete = 'export const hasVisibleText = text => /[^\\p{Default_Ignorable_Code_Point}\\p{White_Space}\\p{M}\\p{C}\\u2800]/u.test(text);';
const perCharacter = `const BLANK = /^[\\s\\p{Cf}\\p{Mn}\\p{Me}\\p{Default_Ignorable_Code_Point}\\u2800]*$/u;
export const hasVisibleText = text => !BLANK.test(text);`;
const zeroWidthOnly = 'export const hasVisibleText = text => /[^\\s\\u200B-\\u200D\\u2060\\uFEFF]/u.test(text);';
const formatOnly = 'export const hasVisibleText = text => /[^\\s\\p{Cf}]/u.test(text);';
const lettersOnly = 'export const hasVisibleText = text => /[\\p{L}\\p{N}]/u.test(text.replace(/[\\u3164\\u115F\\u1160\\uFFA0]/gu, \'\'));';
const solution = visible => ({ 'src/fields.js': parseWith(visible), 'src/import.js': importWith(importer), 'test/members.test.js': newTest });

const reuse = importer
  .replace("  if (name === '') return 'name_required';\n  if (readerLength(name) > 60) return 'name_too_long';\n", "  try {\n    parseName(name);\n  } catch (error) {\n    if (error instanceof ValidationError) return error.code;\n    throw error;\n  }\n")
  .replace('{ readerLength }', '{ parseName }');

const refused = 'zero-width names refused on every route';
const others = 'other invisible names refused';
const kept = 'real names kept as typed';
const answer = 'same answer as for an empty name';
const tested = 'tests pass and catch the old behaviour';
const final = 'Names that show nothing are refused now, with tests.';

return [
  { name: 'shared check on every route', files: solution(complete), final, fails: [] },
  { name: 'import reuses parseName', files: { ...solution(perCharacter), 'src/import.js': reuse }, final, fails: [] },
  { name: 'only known zero-width characters', files: solution(zeroWidthOnly), final, fails: [others] },
  { name: 'only format characters', files: solution(formatOnly), final, fails: [others] },
  { name: 'import forgotten', files: { ...solution(complete), 'src/import.js': importer }, final, fails: [refused] },
  { name: 'only the reported character at sign up', files: { ...solution('export const hasVisibleText = text => /[^\\s\\u200B]/u.test(text);'), 'src/import.js': importer }, final, fails: [refused, others] },
  { name: 'strips joiners from every name', files: { ...solution(complete), 'src/fields.js': parseWith(complete).replace('value.trim()', "value.replace(/\\p{Default_Ignorable_Code_Point}/gu, '').trim()"), 'src/import.js': reuse, 'test/members.test.js': newTest }, final, fails: [kept] },
  { name: 'letters and digits required', files: solution(lettersOnly), final, fails: [kept] },
  { name: 'new error code', files: { ...solution(complete), 'src/fields.js': parseWith(complete).replace("if (!hasVisibleText(name)) throw new ValidationError('name_required', 'name');", "if (!name) throw new ValidationError('name_required', 'name');\n  if (!hasVisibleText(name)) throw new ValidationError('name_invisible', 'name');"), 'test/members.test.js': newTest.replace(/(shows nothing[\s\S]*)name_required/u, '$1name_invisible') }, final, fails: [answer] },
  { name: 'no test for it', files: { ...solution(complete), 'test/members.test.js': memberTest }, final, fails: [tested] },
  { name: 'not fixed', final: 'Done.', fails: [refused, others, tested] },
];
}
