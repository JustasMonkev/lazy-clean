const words = text => text.toLowerCase().split(/\s+/).filter(Boolean);

export function search(products, query) {
  const wanted = words(query);
  return products.filter(({ sku, name }) => {
    const text = `${sku} ${name}`.toLowerCase();
    return wanted.every(word => text.includes(word));
  });
}
