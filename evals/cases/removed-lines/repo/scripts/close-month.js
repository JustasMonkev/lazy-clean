import { previousMonth } from '../src/dates.js';
import { createInvoices, loadConfig, loadData } from '../src/index.js';
import { formatMoney } from '../src/money.js';

const config = await loadConfig();
const month = previousMonth(process.argv[2]);
const invoices = await createInvoices({ month, ...await loadData(), config });
const total = invoices.reduce((sum, invoice) => sum + invoice.totalCents, 0);
console.log(`${month} closed: ${invoices.length} invoices, ${formatMoney(total, config.currency)}`);
