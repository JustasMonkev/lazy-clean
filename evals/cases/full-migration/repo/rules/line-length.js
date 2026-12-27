export default {
  defaults: { max: 120 },
  check(lines, { max }) {
    if (!Number.isInteger(max) || max < 1) throw new Error(`line-length: "max" must be a positive number, got ${JSON.stringify(max)}`);
    return lines
      .filter(({ code, content }) => !code && content.length > max && !content.startsWith('|') && content.trim().includes(' '))
      .map(({ number, content }) => ({ line: number, message: `has ${content.length} characters, the limit is ${max}` }));
  },
};
