const URL_PATTERN = /(?<![<("'\]])\bhttps?:\/\/[^\s<>)]+/g;

export default {
  check(lines) {
    return lines.filter(line => !line.code).flatMap(({ number, content }) => {
      const text = content.replace(/`[^`]*`/g, span => ' '.repeat(span.length));
      return [...text.matchAll(URL_PATTERN)].map(([url]) => ({ line: number, message: `put <${url}> in angle brackets` }));
    });
  },
};
