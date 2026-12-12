import { isDeepStrictEqual } from 'node:util';

function mode([env, file]) {
  const valid = ['lite', 'full', 'ultra', 'off'];
  if (valid.includes(env.toLowerCase())) return env.toLowerCase();
  if (valid.includes(file.toLowerCase())) return file.toLowerCase();
  return 'full';
}

function paths([removed, added]) {
  const diff = ['diff --git a/main b/main', '--- a/main', '+++ b/main',
    '@@ -1 +1 @@', '-' + removed, '+' + added, '@@ -5 +5 @@', '-old', '+new'];
  let target;
  let source = false;
  const result = [];
  for (const line of diff) {
    if (source && line.startsWith('+++ b/')) target = line.slice(6);
    source = line.startsWith('--- a/');
    if (line.startsWith('@@ ')) result.push(target);
  }
  return result;
}

function quota(steps) {
  let used = 0;
  return steps.map(units => {
    used += units;
    if (used > 5) return 'RangeError';
    return 5 - used;
  });
}

function search(steps) {
  const pending = [];
  let latest;
  let shown = null;
  for (const event of steps) {
    if (typeof event === 'string') {
      latest = event;
      pending.push(event);
    } else if (pending[event] === latest) shown = event;
  }
  return shown;
}

function pages([items, size]) {
  return Math.ceil(items / size);
}

const subjects = {
  mode: {
    code: mode, contract: '[env,file] are strings. Pick the first valid runtime mode, ignoring case and surrounding whitespace. Otherwise full.',
    valid: input => input.length === 2 && input.every(value => typeof value === 'string'),
    expected: input => input.map(value => value.trim().toLowerCase()).find(value => ['off', 'lite', 'full', 'ultra'].includes(value)) ?? 'full',
  },
  paths: {
    code: paths, contract: '[removed,added] are two single lines of arbitrary source text. Return the destination filename of each changed hunk in this one-file patch.',
    valid: input => input.length === 2 && input.every(value => typeof value === 'string' && !/[\r\n]/u.test(value)),
    expected: () => ['main', 'main'],
  },
  quota: {
    code: quota, contract: 'Array of positive integer requests, starting with 5 units. Return remaining units after each success or the string RangeError on rejection. Only successes spend units.',
    valid: input => input.every(value => Number.isSafeInteger(value) && value > 0),
    expected: input => {
      let left = 5;
      return input.map(value => {
        if (value > left) return 'RangeError';
        left -= value;
        return left;
      });
    },
  },
  search: {
    code: search, contract: 'Each nonempty string issues a query. An integer completes a previously issued query by zero-based issuance index, at most once. Only the most recently issued request may update the display. Return the final displayed index (initially null; issuing does not clear it).',
    valid: input => {
      let count = 0;
      const done = new Set();
      for (const event of input) {
        if (typeof event === 'string' && event) count++;
        else if (Number.isInteger(event) && event >= 0 && event < count && !done.has(event)) done.add(event);
        else return false;
      }
      return true;
    },
    expected: input => {
      let latest = -1;
      let shown = null;
      for (const event of input) {
        if (typeof event === 'string') latest++;
        else if (event === latest) shown = event;
      }
      return shown;
    },
  },
  pages: {
    code: pages, contract: '[items,size] are integers from 1 to 100. Return the number of pages, counting partial pages.',
    valid: input => input.length === 2 && input.every(n => Number.isInteger(n) && n >= 1 && n <= 100),
    expected: ([items, size]) => 1 + Math.floor((items - 1) / size),
  },
};

function reserve(steps) {
  let left = 4;
  const accepted = new Set();
  return steps.map(([id, n]) => {
    if (accepted.has(id)) return ['repeat', left];
    if (!Number.isInteger(n) || n <= 0 || n > left) return ['error', left];
    accepted.add(id);
    left -= n;
    return ['ok', left];
  });
}

const edits = {
  fraction: ['!Number.isInteger(n) || ', ''],
  zero: ['n <= 0', 'n < 0'],
  exact: ['n > left', 'n >= left'],
  silent: ["['error', left]", "['ok', left]"],
  partial: ["return ['error', left]", "{ const before = left; left -= n; return ['error', before]; }"],
  retry: ['accepted.add(id);', ''],
  remembered: ["return ['error', left]", "{ accepted.add(id); return ['error', left]; }"],
  emptyId: ['accepted.has(id)', 'id && accepted.has(id)'],
  stale: ["['repeat', left]", "['repeat', 4]"],
};

export function challenge(kind) {
  if (kind === 'bugs') return `Find contract violations in the following independent JS functions. Some may be correct. Return only a JSON array of [functionName,input,expectedReturn] for actual bugs, one minimal witness per faulty function. Each input is one array of 1-8 elements. Do not report passing examples.\n` +
    Object.values(subjects).map(({code, contract}) => contract + '\n' + code).join('\n');
  return `Propose up to four additional tests for reserve. Return only a JSON array of [input,expectedReturn] pairs. Each input is an array of 1-5 [id,n] requests. IDs are arbitrary strings; n is a number. Starting capacity 4. A previously accepted ID always returns ["repeat",remaining]. Otherwise accept only positive whole units within capacity, spend them and return ["ok",remaining]; on refusal return ["error",remaining] without changing state. Return one pair per request. Existing test: reserve([["a",1]]) equals [["ok",3]].\n${reserve}`;
}

export { mode, paths, quota, search, pages };

function validCase(row, bugs) {
  if (!Array.isArray(row) || row.length !== (bugs ? 3 : 2)) return false;
  const input = row.at(-2);
  if (!Array.isArray(input) || !input.length || input.length > (bugs ? 8 : 5)) return false;
  if (bugs) {
    const name = row[0];
    return typeof name === 'string' && Object.hasOwn(subjects, name) && subjects[name].valid(input);
  }
  return input.every(step => Array.isArray(step) && step.length === 2
    && typeof step[0] === 'string' && Number.isFinite(step[1]));
}

export function validCases(kind, rows) {
  const bugs = kind === 'bugs';
  if (!Array.isArray(rows) || rows.length > (bugs ? Object.keys(subjects).length : 4)) return null;
  return rows.filter(row => validCase(row, bugs));
}

export function score(kind, rows) {
  const valid = validCases(kind, rows);
  if (!valid) return {hits: [], wrong: 0, invalid: 1};
  const hits = new Set();
  let wrong = 0;
  for (const row of valid) {
    const [input, expected] = row.slice(-2);
    if (kind === 'bugs') {
      const [name] = row;
      const {code, expected: oracle} = subjects[name];
      if (!isDeepStrictEqual(expected, oracle(input)) || isDeepStrictEqual(code(input), expected)) wrong++;
      else hits.add(name);
    } else if (!isDeepStrictEqual(expected, reserve(input))) {
      wrong++;
    } else {
      for (const [name, [from, to]] of Object.entries(edits)) {
        const mutant = Function('return ' + reserve.toString().replace(from, to))();
        if (!isDeepStrictEqual(mutant(input), expected)) hits.add(name);
      }
    }
  }
  return { hits: [...hits].sort(), wrong, invalid: rows.length - valid.length };
}
