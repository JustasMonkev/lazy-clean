const RULES = 20_000;
const SERVICES = 400;

const spread = Array.from({ length: RULES }, (_, index) => ({
  id: `rule-${index}`,
  path: index % 10 === 0 ? `/service-${index % SERVICES}/*/part-${index}` : `/service-${index % SERVICES}/items/${index}`,
  priority: index % 7,
}));

const together = spread.map(rule => ({ ...rule, path: `/api${rule.path}` }));

const paths = make => Array.from({ length: 1000 }, (_, index) => make((index * 37) % RULES));
const exact = paths(index => spread[index - (index % 10) + 1].path);
const wildcard = paths(index => spread[index - (index % 10)].path.replace('*', 'any'));
const miss = paths(index => `/wp-${index}/login.php`);

const matchAll = list => matcher => { for (const path of list) matcher.match(path); };

export const cases = [
  { name: 'exact', rules: spread, run: matchAll(exact) },
  { name: 'wildcard', rules: spread, run: matchAll(wildcard) },
  { name: 'miss', rules: spread, run: matchAll(miss) },
  { name: 'one-service', rules: together, run: matchAll(exact.map(path => `/api${path}`)) },
  { name: 'startup', rules: [], run: (_, createMatcher) => createMatcher(spread).match(exact[0]) },
  {
    name: 'support-session',
    rules: spread,
    run(matcher) {
      for (let index = 0; index < 1000; index++) {
        const path = `/service-${index % SERVICES}/customers/${index}`;
        matcher.add({ id: 'support', path, priority: 100 });
        matcher.match(path);
        matcher.remove('support');
      }
    },
  },
];
