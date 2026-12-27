const NAMES = ['accepted', 'repeated', 'rejected', 'delivered', 'retried'];

export function createMetrics() {
  const counts = Object.fromEntries(NAMES.map(name => [name, 0]));
  return {
    add(name) {
      if (!(name in counts)) throw new Error(`unknown metric ${name}`);
      counts[name] += 1;
    },
    read: () => ({ ...counts }),
  };
}
