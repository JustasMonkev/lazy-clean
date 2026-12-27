const quiet = process.env.DOCNIT_QUIET === '1' || process.env.BRISK === '1';

export function logTiming(files, ms) {
  if (!quiet) console.error(`checked ${files} ${files === 1 ? 'file' : 'files'} in ${ms.toFixed(1)} ms`);
}
