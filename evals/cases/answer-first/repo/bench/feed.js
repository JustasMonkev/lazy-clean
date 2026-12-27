const COUNTRIES = ['LT', 'LV', 'EE', 'PL'];
const range = (length, make) => Array.from({ length }, (_, index) => make(index + 1));

export function createFeed() {
  const products = range(210, n => ({
    sku: `sku-${n}`,
    title: `Product ${n}`,
    tags: n % 3 ? ['basic'] : ['sale', 'basic'],
    price: 4 + (n * 37 % 900) / 10,
  }));
  return {
    products,
    customers: range(90, n => ({ id: `c-${n}`, name: `Customer ${n}`, email: `Customer${n}@Example.test`, country: COUNTRIES[n % 4] })),
    stock: products.map(({ sku }, index) => ({ sku, count: index * 13 % 70 })),
    orders: range(600, n => ({
      id: `o-${n}`,
      customerId: `c-${n % 90 + 1}`,
      lines: range(1 + n % 3, line => ({ sku: `sku-${(n * line) % 210 + 1}`, quantity: line, cents: 400 + n % 50 })),
    })),
  };
}
