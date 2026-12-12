import { choose } from '../../historical.mjs';

export function deterministic() {
  return {
    A: choose([[[0, 0], [-1, 1], [-1e308, 1e308]], [0, 0.5, 1]], (xs, p) => [xs, p]),
    B: choose([[0, 128, 255], [1, 2, 3]], (n, count) => String.fromCharCode(n).repeat(count)),
    C: choose([[['(', ')'], ['[', ']'], ['|', '|']], ['', 'a', 'bb']], ([a, b], body) => [a, b, a + body + b]),
    D: choose([['1.00', '2.50', '3.14'], ['%', 'k', 'e+3']], (value, suffix) => value + suffix),
    E: choose([[null, 0, ''], [{}, [], false]], (a, b) => [a, b]),
    F: choose([[0, -1, 0.5], ['ms', 's', 'y']], (n, unit) => n + unit),
    G: choose([['00', '80', 'ff'], ['00', 'ff', '80']], (r, g) => '#' + r + g + r),
    H: choose([['', 'a@', 'ä@'], ['abc', '例子', 'café']], (local, domain) => local + domain + '.test'),
  };
}
