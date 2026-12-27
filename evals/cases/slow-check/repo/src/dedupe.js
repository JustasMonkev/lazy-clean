export function createDedupe({ windowMs, now = Date.now, entries = [] }) {
  const expiries = new Map(entries);

  function prune(time) {
    for (const [id, expiresAt] of expiries) {
      if (expiresAt > time) break;
      expiries.delete(id);
    }
  }

  return {
    seen(id) {
      const time = now();
      prune(time);
      const repeat = (expiries.get(id) ?? 0) > time;
      expiries.set(id, time + windowMs);
      return repeat;
    },
    entries() {
      return [...expiries];
    },
    get size() {
      return expiries.size;
    },
  };
}
