function checkBound(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Expected a non-negative integer bound');
}

export function* generateCases(next, {depth, limit}) {
  checkBound(depth);
  checkBound(limit);
  if (!limit) return;
  let frontier = [[]];
  for (let step = 0; step < depth && frontier.length; step++) {
    const following = [];
    for (const prefix of frontier) {
      for (const event of next(prefix)) {
        const input = [...prefix, event];
        if (step + 1 < depth) following.push(input);
        yield input;
        if (--limit === 0) return;
      }
    }
    frontier = following;
  }
}

export function selectCases(candidates, features, count) {
  checkBound(count);
  if (!count) return [];
  const pool = Array.from(candidates, input => ({input, remaining: new Set(features(input))}));
  const selected = [];
  while (selected.length < count) {
    let best;
    for (const candidate of pool) {
      if (candidate.remaining.size > (best?.remaining.size ?? 0)) best = candidate;
    }
    if (!best) break;
    selected.push(best.input);
    for (const feature of best.remaining) {
      for (const candidate of pool) candidate.remaining.delete(feature);
    }
  }
  return selected;
}
