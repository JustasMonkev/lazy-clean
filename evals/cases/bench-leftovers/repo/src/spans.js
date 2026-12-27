import { peakLoad } from './window.js';

export function busySpans(samples, { windowMs, limit }) {
  const spans = [];
  let open = null;
  for (const [index, peak] of peakLoad(samples, windowMs).entries()) {
    const { at } = samples[index];
    if (peak === null || peak < limit) {
      open = null;
      continue;
    }
    if (!open) {
      open = { from: at, to: at, peak };
      spans.push(open);
    }
    open.to = at;
    open.peak = Math.max(open.peak, peak);
  }
  return spans;
}
