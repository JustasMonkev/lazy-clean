export async function render(invoices, format, config) {
  let formatter;
  try {
    formatter = await import(`./formats/${format}.js`);
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    throw new Error(`unknown format: ${format}`);
  }
  return formatter.default(invoices, { currency: config.currency });
}
