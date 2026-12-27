const KEPT = 100;

export function createHistory() {
  const changes = [];
  return {
    record(tab, settings) {
      const before = Object.fromEntries(Object.keys(settings).map(name => [name, tab[name]]));
      changes.push({ id: tab.id, before });
      if (changes.length > KEPT) changes.shift();
    },
    takeLast(isOpen) {
      while (changes.length) {
        const change = changes.pop();
        if (isOpen(change.id)) return change;
      }
      return undefined;
    },
  };
}
