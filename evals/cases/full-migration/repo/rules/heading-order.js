export default {
  check(lines) {
    const problems = [];
    let previous = 0;
    for (const { number, level } of lines) {
      if (!level) continue;
      if (previous && level > previous + 1) problems.push({ line: number, message: `jumps from h${previous} to h${level}` });
      previous = level;
    }
    return problems;
  },
};
