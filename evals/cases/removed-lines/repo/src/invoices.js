import { loadHook } from './config.js';
import { monthKey, parseDay } from './dates.js';
import { toCents } from './money.js';

async function loadRules(names) {
  const modules = await Promise.all(names.map(name => import(`./rules/${name}.js`)));
  return modules.map(module => module.default);
}

function linesFor(client, month, entries) {
  return entries
    .filter(entry => entry.client === client.id && monthKey(parseDay(entry.day)) === month)
    .map(({ day, task, hours, rateCents }) => ({ day, task, hours, cents: toCents(hours * rateCents) }));
}

export async function createInvoices({ month, clients, entries, config }) {
  const rules = await loadRules(config.rules);
  const beforeWrite = config.beforeWrite ? await loadHook(config.beforeWrite) : invoice => invoice;
  const invoices = [];
  for (const client of clients) {
    const lines = linesFor(client, month, entries);
    if (!lines.length) continue;
    let invoice = {
      number: `${month}-${client.id}`,
      client: client.name,
      iban: client.iban,
      lines,
      adjustments: [],
      totalCents: lines.reduce((sum, line) => sum + line.cents, 0),
    };
    for (const rule of rules) invoice = rule(invoice, { client, config });
    invoices.push(beforeWrite(invoice));
  }
  return invoices;
}

export function summariseByMonth(invoices) {
  const months = new Map();
  for (const invoice of invoices) {
    const month = invoice.number.slice(0, 7);
    const summary = months.get(month) ?? { month, count: 0, totalCents: 0 };
    summary.count++;
    summary.totalCents += invoice.totalCents;
    months.set(month, summary);
  }
  return [...months.values()].sort((left, right) => left.month.localeCompare(right.month));
}

export function findInvoice(invoices, number) {
  const invoice = invoices.find(candidate => candidate.number === number);
  if (!invoice) throw new Error(`no invoice ${number}`);
  return invoice;
}
