import { choose } from '../../historical.mjs';

export function deterministic() {
  const letters = ['a', 'Ab', 'XML'];
  return {
    A: choose([[0, 1, 255], [255, 0, 1]], (x, y) => [[x, x, y], [x, y]]),
    B: choose([['\n', '\r\n', '\r'], ['', 'a', ' ']], (eol, text) => [text, '', text].join(eol)),
    C: choose([['&', '<', '"'], ['lt;', '&', '>']], (x, y) => x + y),
    D: choose([[1000, 1e6, 1e9], [-1, 0, 1]], (unit, delta) => unit + delta),
    E: choose([[1, 1e14, -1e14], [0.5, 0.75, 0.25], [0, 1, 2]], (n, fraction, precision) => [n + fraction, precision]),
    F: choose([['a', 'long', 'xy'], ['z', 'b', 'abc']], (x, y) => ({[x]: {child: 1}, [y]: 2})),
    G: choose([letters, ['-', '.', '@'], ['URL', 'Test', 'B']], (left, glue, right) => left + glue + right),
    H: choose([[0.1, 0.01, 1.1], [1, 2, 5], [10, 100, 10000]], (low, range, ticks) => [low, low + range, ticks]),
    I: choose([['é', 'ü', 'å'], ['NFC', 'NFD'], ['Bar', 'Name', 'URL']], (letter, form, tail) => 'x' + letter.normalize(form) + tail),
    J: choose([['http://', 'https://', ''], ['example.com', 'localhost', 'sub.example.com'], [80, 443, 8080]], (scheme, host, port) => scheme + host + ':' + port + '/a'),
  };
}
