const TEST = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[cm]?js$/;

function walk({ importers }, changed) {
  const cameFrom = new Map(changed.filter(file => importers.has(file)).map(file => [file, null]));
  const queue = [...cameFrom.keys()];
  while (queue.length) {
    const file = queue.shift();
    for (const importer of importers.get(file)) {
      if (cameFrom.has(importer)) continue;
      cameFrom.set(importer, file);
      queue.push(importer);
    }
  }
  return cameFrom;
}

export function selectTests(graph, changed) {
  return [...walk(graph, changed).keys()].filter(file => TEST.test(file)).sort();
}

export function explain(graph, changed) {
  const cameFrom = walk(graph, changed);
  return selectTests(graph, changed).map(test => {
    const chain = [test];
    while (cameFrom.get(chain.at(-1))) chain.push(cameFrom.get(chain.at(-1)));
    return chain;
  });
}
