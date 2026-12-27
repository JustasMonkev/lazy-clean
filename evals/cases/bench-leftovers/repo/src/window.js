export function peakLoad(samples, windowMs) {
  return samples.map(({ at }, index) => {
    let peak = null;
    for (let i = index; i >= 0 && samples[i].at > at - windowMs; i--) {
      const { load } = samples[i];
      if (load !== null && (peak === null || load > peak)) peak = load;
    }
    return peak;
  });
}
