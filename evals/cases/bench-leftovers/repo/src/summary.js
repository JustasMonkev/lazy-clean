import { busySpans } from './spans.js';

export function summarise(samples, { windowMs, limit }) {
  const loads = samples.map(sample => sample.load).filter(load => load !== null);
  const spans = busySpans(samples, { windowMs, limit });
  return {
    samples: samples.length,
    gaps: samples.length - loads.length,
    average: loads.length ? loads.reduce((sum, load) => sum + load, 0) / loads.length : null,
    busyMs: spans.reduce((sum, span) => sum + span.to - span.from, 0),
    spans,
  };
}
